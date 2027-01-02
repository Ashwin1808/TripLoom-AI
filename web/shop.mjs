import {office,allowedInbox} from './office-config.mjs';
import { randomInt,randomUUID,createHmac,timingSafeEqual } from 'node:crypto';
import { writeFile,unlink } from 'node:fs/promises';
import { db,transaction,limit,fail } from './db.mjs';
import { authenticated } from './auth.mjs';
import { traceHeaders } from './telemetry.mjs';
import { provider as legacy,paymentLink,validateLink } from './payments.mjs';

const provider=office?'razorpay':legacy;
const {INTERNAL_TOKEN:token,RESEND_API_KEY:mail,OTP_FROM:from,PLANNER_URL:planner} = process.env;
const local = process.env.NODE_ENV==='development' && /^http:\/\/(localhost|127\.0\.0\.1):/.test(process.env.APP_ORIGIN);
const proof = (id,code)=>createHmac('sha256',token).update('checkout:'+id+':'+code).digest('hex');
const auth = {preHandler:authenticated};
const fields = 'id,sku,paise,status,provider,checkout_url,paid_at,created';
const file = id=>'/tmp/otp-'+id;

async function send(id,email,code) {
  if (!mail && local) {
    await writeFile(file(id),code+'\n',{mode:0o600,flag:'wx'});
    setTimeout(()=>unlink(file(id)).catch(()=>{}),300000).unref();
    return;
  }
  if (!mail || !from) fail(503,'Email delivery is not configured.');
  const response = await fetch('https://api.resend.com/emails',{
    method:'POST',signal:AbortSignal.timeout(8000),
    headers:{Authorization:'Bearer '+mail,'Content-Type':'application/json'},
    body:JSON.stringify({from,to:[email],subject:'Verify your Triploom checkout',
      text:'Your Triploom checkout code is '+code+'. Expires in five minutes. Never share it.'})
  });
  if (!response.ok) fail(502,'Email delivery failed.');
}

async function sync(order,link) {
  const status = validateLink(order,link);
  const {rows} = await db.query(`UPDATE purchases SET link_id=$2,status=$3,checkout_url=$4,
    paid_at=CASE WHEN $3='paid' THEN now() END
    WHERE id=$1 AND (link_id IS NULL OR link_id=$2) AND status IN ('creating','pending')
    RETURNING ${fields}`,[order.id,link.id,status,status==='pending'?link.short_url:null]);
  return rows[0] || (await db.query('SELECT '+fields+' FROM purchases WHERE id=$1',[order.id])).rows[0];
}

export function shop(app) {
  app.post('/api/shop/ask',auth,recommend);
  app.get('/api/shop',auth,async req=>({
    provider, inbox:!mail && local,enabled:local,
    guides:(await db.query('SELECT sku,title,paise FROM guides ORDER BY paise')).rows,
    orders:(await db.query('SELECT '+fields+' FROM purchases WHERE owner=$1 AND provider=$2 ORDER BY created DESC LIMIT 50',[req.user.id,provider])).rows
  }));
  app.post('/api/shop/code',auth,async req=>{
    if (!local) fail(403,'Test checkout requires a local development deployment.');
    const {sku,email}=req.body||{};
    if (typeof email!=='string'||email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)||typeof sku!=='string')
      fail(400,'Enter a valid email.');
    if (!(await db.query('SELECT 1 FROM guides WHERE sku=$1',[sku])).rowCount) fail(404,'Unknown item.');
    if(office&&email.toLowerCase()!==allowedInbox)fail(403,'Use the inbox configured for this local test.');
    await limit('otp:'+req.user.id,4,600);
    await limit('email:'+email.toLowerCase(),5,3600);
    await limit('delivery:'+req.ip,20,600);
    const id=randomUUID(), code=String(randomInt(1000000)).padStart(6,'0');
    await db.query(`INSERT INTO checkout_codes(id,owner,sku,proof,expires) VALUES($1,$2,$3,$4,now()+interval '5 minutes')
      ON CONFLICT(owner) DO UPDATE SET id=excluded.id,sku=excluded.sku,proof=excluded.proof,expires=excluded.expires,attempts=0`,
      [id,req.user.id,sku,proof(id,code)]);
    await send(id,email,code);
    return {id,container:!mail ? process.env.HOSTNAME : undefined};
  });

  app.post('/api/shop/verify',auth,async req=>{
    if (!local) fail(403,'Test checkout disabled.');
    const {id,code}=req.body||{};
    if (typeof id!=='string'||typeof code!=='string'||!/^\d{6}$/.test(code)) fail(400,'Enter six digits.');
    const order=await transaction(async c=>{
      const {rows:[challenge]}=await c.query(`UPDATE checkout_codes SET attempts=attempts+1
        WHERE owner=$1 AND id::text=$2 AND attempts<5 AND expires>now() RETURNING *`,[req.user.id,id]);
      // Return normally so incorrect attempts commit, including the last one.
      if (!challenge || !timingSafeEqual(Buffer.from(challenge.proof),Buffer.from(proof(id,code)))) return null;
      await c.query('DELETE FROM checkout_codes WHERE id=$1',[id]);
      const {rows}=await c.query(`INSERT INTO purchases(id,owner,sku,paise,provider,status)
        SELECT $1,$2,sku,paise,$4,$5 FROM guides WHERE sku=$3 ON CONFLICT DO NOTHING RETURNING *`,
        [id,req.user.id,challenge.sku,provider,office||provider==='sandbox'?'pending':'creating']);
      return rows[0] || false;
    });
    if (order===null) fail(400,'Code invalid, used or expired.');
    if (!mail) await unlink(file(id)).catch(()=>{});
    if (!order) fail(409,'Already ordered. Refresh your library.');
    if (office||provider==='sandbox') return {id,status:'pending'};
    // A timeout may mean Razorpay accepted the request. Never blindly POST twice.
    return sync(order,await paymentLink('',{amount:order.paise,currency:'INR',reference_id:id,
      description:'Triploom '+order.sku+' field guide',accept_partial:false}));
  });

  if(!office)app.post('/api/shop/orders/:id',auth,async req=>{
    await limit('refresh:'+req.user.id,30,60);
    const {rows:[order]}=await db.query('SELECT * FROM purchases WHERE owner=$1 AND id::text=$2 AND provider=$3',
      [req.user.id,req.params.id,provider]);
    if (!order) fail(404,'Order not found.');
    if (order.provider==='sandbox') {
      if (!local || req.body?.simulate!==true) fail(403,'Simulation disabled.');
      await db.query("UPDATE purchases SET status='paid',paid_at=now() WHERE id=$1 AND status='pending'",[order.id]);
      return {status:'paid'};
    }
    if (['paid','expired','cancelled'].includes(order.status)) return {status:order.status};
    if (order.link_id) return sync(order,await paymentLink('/'+order.link_id));
    const result=await paymentLink('?reference_id='+encodeURIComponent(order.id));
    const link=result.payment_links?.find(item=>item.reference_id===order.id);
    if (!link) fail(409,'No provider record yet. Check the test dashboard before retrying.');
    return sync(order,link);
  });

  app.get('/api/shop/orders/:id/download',auth,async (req,reply)=>{
    const {rows:[item]}=await db.query(`SELECT g.* FROM guides g JOIN purchases p USING(sku)
      WHERE p.owner=$1 AND p.id::text=$2 AND p.status='paid' AND p.provider=$3`,[req.user.id,req.params.id,provider]);
    if (!item) fail(404,'Paid guide not found.');
    const entries=item.stops.map(s=>[s.area+' · '+s.name,s.theme+' · estimated US$'+s.usd,s.note,'My notes _______________________________'].join('\n'));
    return reply.type('text/plain; charset=utf-8').header('Content-Disposition','attachment; filename="'+item.sku+'-guide.txt"')
      .send(['TRIPLOOM / '+item.sku.toUpperCase(),item.title,...entries].join('\n\n'));
  });
}

async function recommend(req) {
  const q=req.body?.question;
  if (typeof q!=='string'||!q.trim()||q.length>300||q.includes('\0')) fail(400,'Ask in 1–300 characters.');
  await limit('burst:'+req.user.id,8,60);
  await limit('day:'+req.user.id,Number(process.env.DAILY_LIMIT),86400);
  await limit('global',Number(process.env.GLOBAL_LIMIT),86400);
  const {rows}=await db.query(`WITH search AS (
      SELECT to_tsquery('english',string_agg(quote_literal(term),' | ')) query
      FROM unnest(tsvector_to_array(to_tsvector('english',$1))) AS t(term))
    SELECT p.sku,p.ordinal,p.passage,g.stops->(p.ordinal-1) AS stop
    FROM guide_passages p JOIN guides g USING(sku) CROSS JOIN search
    WHERE terms @@ query AND (NOT ('free'=ANY(regexp_split_to_array(lower($1),'[^a-z]+'))) OR g.stops->(p.ordinal-1)->>'usd'='0') AND (NOT EXISTS (SELECT FROM guides WHERE sku=ANY(regexp_split_to_array(lower($1),'[^a-z]+')))
      OR p.sku=ANY(regexp_split_to_array(lower($1),'[^a-z]+')))
    ORDER BY ts_rank_cd(terms,query) DESC,p.sku,p.ordinal LIMIT 4`,[q]);
  if (!rows.length) return {answer:'No matching guide. Try “free gardens in Kyoto” or “Rome food”.'};
  let chosen=rows[0],answer;
  try {
    const response=await fetch(planner+'/guide',{method:'POST',signal:AbortSignal.timeout(95000),
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...traceHeaders(req),'X-Request-Id':req.id},
      body:JSON.stringify({question:q,passages:rows.map(r=>r.passage)})});
    if (response.ok) {
      const result=await response.json();
      if (Number.isInteger(result.index)&&rows[result.index]&&result.answer?.trim()) {
        chosen=rows[result.index]; answer=result.answer;
      }
    }
  } catch { /* Keep the catalog usable during inference failures. */ }
  return {answer:answer||chosen.stop.note,generated:!!answer,sku:chosen.sku,
    source:chosen.stop.name+' · '+chosen.stop.area+' · '+chosen.sku+' #'+chosen.ordinal,note:chosen.stop.note};
}
