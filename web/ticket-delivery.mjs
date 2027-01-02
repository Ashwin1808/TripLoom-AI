import {readFileSync} from 'node:fs';
import {authenticated} from './auth.mjs';
import {db,digest,fail,limit,transaction} from './db.mjs';
import {allowedInbox,wa,inboxes,phoneFor} from './office-config.mjs';
import {ticketData,ticketPdf,ticketEmail,matrix} from './ticket-file.mjs';

// The order, its seat and its delivery jobs commit together. Network I/O happens
// outside this transaction, even if checkout and the webhook arrive together.
export async function enqueueTickets(client,order){
  const {rows:[user]}=await client.query('SELECT verified_email FROM users WHERE id=$1',[order.owner]);
  const jobs=[['email',digest(user.verified_email)]];
  if(phoneFor(user)&&order.whatsapp_target===digest(wa.to))jobs.push(['whatsapp',order.whatsapp_target]);
  for(const [channel,target] of jobs)await client.query(`INSERT INTO ticket_dispatch(order_id,channel,target_hash)
    VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,[order.id,channel,target]);
}

async function confirmed(client,id,owner,lock=false){
  const {rows:[row]}=await client.query(`SELECT o.id,o.created,s.title,s.venue,s.starts,u.verified_email,s.seat,s.seat_count,s.paise,s.poster,s.show_format
    FROM checkout_orders o JOIN studio_seats s ON s.id=o.id AND s.owner=o.owner AND s.paise=o.paise
    JOIN users u ON u.id=o.owner
    WHERE o.id=$1 AND o.owner=$2 AND o.kind='cinema' AND o.state='paid' AND s.confirmed
      AND u.verified_email=ANY($3::text[])`+(lock?' FOR UPDATE OF o':''),[id,owner,inboxes]);
  return row?{...ticketData(row),inbox:row.verified_email}:null;
}
async function owned(req,client=db,lock=false){
  const {id}=req.params;
  const t=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)&&await confirmed(client,id,req.user.id,lock);
  if(!t)fail(404,'No confirmed ticket for this account. Check your bookings for payment updates.');
  return t;
}
const filename=t=>'Triploom-'+t.ref+'.pdf';
const target=(channel,email)=>channel==='email'?email:email===allowedInbox?wa?.to:undefined;
async function post(url,token,body,extra={}){
  const json=!(body instanceof FormData);
  const r=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(9000),
    headers:{Authorization:'Bearer '+token,...(json?{'Content-Type':'application/json'}:{}),...extra},
    body:json?JSON.stringify(body):body});
  if(!r.ok){
    await r.body?.cancel();
    throw Object.assign(Error('Delivery rejected'),{permanent:r.status<500&&![408,429].includes(r.status)});
  }
  return r.json();
}
async function deliver(job,t){
  const pdf=await ticketPdf(t);
  if(job.channel==='email'){
    const result=await post('https://api.resend.com/emails',process.env.RESEND_API_KEY,{
      from:process.env.OTP_FROM,to:[t.inbox],...ticketEmail(t),
      attachments:[{filename:filename(t),content:pdf.toString('base64'),content_type:'application/pdf'}]
    },{'Idempotency-Key':job.dispatch_id});
    if(!result.id)throw Error('Unconfirmed email');
    return;
  }
  const base='https://graph.facebook.com/v23.0/'+wa.phone;
  const form=new FormData();
  form.append('messaging_product','whatsapp');
  form.append('type','application/pdf');
  form.append('file',new Blob([pdf],{type:'application/pdf'}),filename(t));
  const media=await post(base+'/media',wa.token,form);
  if(!media.id)throw Error('Unconfirmed upload');
  // A refund could arrive during the upload.
  const current=await db.query("SELECT 1 FROM ticket_dispatch WHERE dispatch_id=$1 AND state='sending'",[job.dispatch_id]);
  if(!current.rowCount)return;
  const result=await post(base+'/messages',wa.token,{
    messaging_product:'whatsapp',to:wa.to,type:'template',
    template:{name:wa.template,language:{code:wa.language},components:[
      {type:'header',parameters:[{type:'document',document:{id:media.id,filename:filename(t)}}]},
      {type:'body',parameters:[{type:'text',text:t.ref}]}
    ]}
  });
  if(!result.messages?.[0]?.id)throw Error('Unconfirmed message');
}

export async function runDispatch(){
  const {rows:[job]}=await db.query(`WITH due AS (
    SELECT order_id,channel,state AS previous FROM ticket_dispatch
    WHERE state IN ('queued','sending') AND available<=now()
    ORDER BY available,channel LIMIT 1 FOR UPDATE SKIP LOCKED)
    UPDATE ticket_dispatch d SET state='sending',attempts=attempts+1,available=now()+interval '1 minute'
    FROM due,checkout_orders o WHERE d.order_id=due.order_id AND d.channel=due.channel AND o.id=d.order_id
    RETURNING d.*,due.previous,o.owner,now()-d.requested<interval '23 hours' AS recent`);
  if(!job)return;
  const t=await confirmed(db,job.order_id,job.owner);
  const destination=target(job.channel,t?.inbox);
  let state='failed';
  if(!t)state='cancelled';
  // A crashed WhatsApp sender may already have reached Meta. Require an
  // explicit resend in that case. Resend deduplicates email for 24 hours.
  else if(destination&&digest(destination)===job.target_hash&&job.recent&&job.attempts<=3&&
          (job.channel==='email'||job.previous==='queued')){
    try{await deliver(job,t);state='accepted'}
    catch(err){
      if(job.channel==='email'&&!err.permanent&&job.attempts<3)state='queued';
    }
  }
  await db.query(`UPDATE ticket_dispatch SET state=$2,available=now()+attempts*interval '10 seconds'
    WHERE dispatch_id=$1 AND state='sending' AND attempts=$3`,[job.dispatch_id,state,job.attempts]);
}

export function ticketRoutes(app){
  for(const [name,path,type] of [['ticket.html','/tickets/:id','text/html; charset=utf-8'],
    ['ticket.css','/ticket.css','text/css'],['ticket.mjs','/ticket.mjs','text/javascript']]){
    const file=readFileSync(new URL(name,import.meta.url));
    app.get(path,async(req,reply)=>reply.type(type).send(file));
  }
  const auth={preHandler:authenticated};
  app.get('/api/tickets/:id',auth,async req=>{
    const t=await owned(req);
    const {rows}=await db.query('SELECT channel,state,target_hash FROM ticket_dispatch WHERE order_id=$1',[t.id]);
    const delivery={};
    for(const row of rows){
      if(target(row.channel,t.inbox)&&row.target_hash===digest(target(row.channel,t.inbox)))delivery[row.channel]=row.state;
    }
    const {inbox,...visible}=t;
    return {...visible,qr:matrix(t),email:inbox[0]+'•••@'+inbox.split('@')[1],whatsapp:phoneFor(req.user),delivery};
  });
  app.get('/api/tickets/:id/pdf',auth,async(req,reply)=>{
    await limit('ticket-pdf:'+req.user.id,30,60);
    const t=await owned(req);
    return reply.type('application/pdf').header('Content-Disposition','attachment; filename="'+filename(t)+'"').send(await ticketPdf(t));
  });
  app.post('/api/tickets/:id/send',auth,async req=>{
    const channel=req.body?.channel;
    if(!['email','whatsapp'].includes(channel)||!target(channel,req.user.verified_email)||Object.keys(req.body).length!==1)
      fail(400,'Choose an available delivery method.');
    await limit('ticket-send:'+req.user.id,8,600);
    return transaction(async client=>{
      const t=await owned(req,client,true);
      const job=await client.query(`INSERT INTO ticket_dispatch AS d(order_id,channel,target_hash)
        VALUES($1,$2,$3) ON CONFLICT(order_id,channel) DO UPDATE SET
          dispatch_id=gen_random_uuid(),attempts=0,requested=now(),available=now(),state='queued',target_hash=excluded.target_hash
        WHERE d.state IN ('failed','cancelled') OR (d.state='accepted' AND d.requested<now()-interval '60 seconds')`,
        [t.id,channel,digest(target(channel,req.user.verified_email))]);
      if(!job.rowCount)fail(409,'Already requested. Wait a minute before sending again.');
      return {state:'queued'};
    });
  });
  let timer,active;
  app.addHook('onListen',async()=>{
    timer=setInterval(()=>{
      if(!active)active=runDispatch().catch(()=>console.error({event:'ticket-worker-unavailable'}))
        .finally(()=>{active=null});
    },1200).unref();
  });
  app.addHook('onClose',async()=>{clearInterval(timer);await active});
}
