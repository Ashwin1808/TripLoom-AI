import {readFileSync} from 'node:fs';
import {db,transaction,limit,fail} from './db.mjs';
import {authenticated} from './auth.mjs';
import {provider,validateLink,paymentLink} from './payments.mjs';
import {traceHeaders} from './telemetry.mjs';
import {Counter} from 'prom-client';

const auth={preHandler:authenticated};
const local=process.env.NODE_ENV==='development' && /^http:\/\/(localhost|127\.0\.0\.1):/.test(process.env.APP_ORIGIN);
const ai=new Counter({name:'triploom_cinema_search_total',help:'Cinema search paths',labelNames:['mode']});
const cities=Object.fromEntries('ooty munnar goa jaipur bengaluru chennai mumbai delhi hyderabad kochi kolkata pune coimbatore mysuru madurai ahmedabad'.split(' ').map(c=>[c,'Asia/Kolkata']));
Object.assign(cities,{paris:'Europe/Paris',rome:'Europe/Rome',london:'Europe/London',barcelona:'Europe/Madrid',kyoto:'Asia/Tokyo',tokyo:'Asia/Tokyo'});
const programs=JSON.parse(readFileSync(new URL('films.json',import.meta.url),'utf8'));
const inPlay="(b.state='confirmed' OR (b.state='held' AND b.expires>statement_timestamp()))";

export async function seedFilms(){
  if(!local) return;
  await transaction(async c=>{
    await c.query('SELECT pg_advisory_xact_lock(300983)');
    await c.query(`INSERT INTO films SELECT * FROM jsonb_populate_recordset(NULL::films,$1)
      ON CONFLICT(qid) DO UPDATE SET title=excluded.title,year=excluded.year,minutes=excluded.minutes,
      genre=excluded.genre,language=excluded.language`,[JSON.stringify(programs)]);
    // Four screens, four staggered slots per screen. Skip today's slots once they have started.
    await c.query(`INSERT INTO departures(city,title,starts,capacity,film,paise,auditorium)
      SELECT city,f.title,t,24,f.qid,(149+50*(i%4))*100,1+i%4
      FROM jsonb_each_text($1) z(city,tz)
      CROSS JOIN generate_series(0,7) g(day)
      CROSS JOIN unnest($2::text[]) WITH ORDINALITY p(qid,n)
      JOIN films f USING(qid)
      CROSS JOIN LATERAL (SELECT (n-1)::int i) slot
      CROSS JOIN LATERAL (SELECT (((now() AT TIME ZONE tz)::date+day)+time '09:00'
        +make_interval(mins=>255*(i/4)+10*(i%4))) AT TIME ZONE tz t) moment
      WHERE t>now() ON CONFLICT(city,starts) DO NOTHING`,[cities,programs.map(p=>p.qid)]);
  });
}

function validate({city,day}){
  if((typeof day!=="string" && !Number.isInteger(day))||typeof city!=='string'||!Object.hasOwn(cities,city)||!/^[0-7]$/.test(String(day??''))) fail(400,'Choose a listed city and date.');
}
async function listings({city,day}){
  validate({city,day});
  const tz=cities[city];
  const {rows}=await db.query(`WITH selected AS (SELECT (now() AT TIME ZONE $2)::date+$3::int AS dt)
    SELECT d.id,d.city,d.starts,d.capacity,d.auditorium,d.paise,f.*,
    d.capacity-count(b.id)::int AS available
    FROM departures d JOIN films f ON f.qid=d.film CROSS JOIN selected
    LEFT JOIN bookings b ON b.departure=d.id AND ${inPlay}
    WHERE d.city=$1 AND d.starts>now() AND d.starts>=dt::timestamp AT TIME ZONE $2
      AND d.starts<(dt+1)::timestamp AT TIME ZONE $2
    GROUP BY d.id,f.qid ORDER BY d.starts`,[city,tz,day]);
  return rows;
}
function shortlist(question,rows){
  const q=question.toLowerCase().replace(/sci[ -]?fi|science fiction/g,'sci-fi');
  const under=q.match(/(?:under|below|less than|up to|max(?:imum)?|within|budget(?: of)?)\s*(?:₹|rs\.?|inr)?\s*(\d+)/);
  const ceiling=under?(Number(under[1])-(/under|below|less/.test(under[0])?.01:0))*100:Infinity;
  const filters=['language','genre','title'].map(field=>{
    const values=programs.filter(r=>q.includes(r[field].toLowerCase())).map(r=>r[field]);
    return row=>!values.length||values.includes(row[field]);
  });
  const matches=rows.filter(r=>r.available>0 && r.paise<=ceiling && filters.every(test=>test(r)));
  if(/cheapest|lowest price|least expensive/.test(q)) return matches.sort((a,b)=>a.paise-b.paise).slice(0,1);
  if(/shortest/.test(q)) return matches.sort((a,b)=>a.minutes-b.minutes).slice(0,1);
  return matches;
}
export function cinema(app,charge,invalidate){
  // Only the 22 x 8 public schedules are cached. The agent and the seat map read fresh SQL.
  const listingsCache=new Map();
  app.get('/api/cinema',async req=>{
    const {city='ooty',day='1'}=req.query;
    validate({city,day});
    const key=city+'-'+day;
    const cached=listingsCache.get(key);
    if(!cached||cached.until<=performance.now()){
      const snapshot={until:performance.now()+750,promise:listings({city,day})};
      listingsCache.set(key,snapshot);
      snapshot.promise.catch(()=>{if(listingsCache.get(key)===snapshot)listingsCache.delete(key)});
    }
    return {cities,city,day,shows:await listingsCache.get(key).promise,training:local,provider,now:new Date()};
  });
  app.get('/api/tickets',auth,async req=>(await db.query(`SELECT b.id,b.departure,b.seat,b.state,b.expires,d.city,d.title,d.starts,d.auditorium,d.paise,p.status
    FROM bookings b JOIN departures d ON d.id=b.departure LEFT JOIN ticket_payments p ON p.id=b.id
    WHERE b.owner=$1 AND d.film IS NOT NULL AND (${inPlay} OR p.status IN ('creating','pending','review'))
    ORDER BY d.starts DESC LIMIT 100`,[req.user.id])).rows);
  app.post('/api/cinema/ask',auth,async req=>{
    const {question,city,day}=req.body||{};
    if(typeof question!=='string'||!question.trim()||question.length>300||question.includes('\0')) fail(400,'Ask in 1–300 characters.');
    const rows=shortlist(question,await listings({city,day}));
    if(!rows.length) return {answer:'No seats match on this date. Try another date or price.',mode:'empty'};
    await transaction(c=>charge(req.user.id,c));
    let pick=rows[0],mode='catalog';
    try{
      const r=await fetch(process.env.PLANNER_URL+'/cinema',{method:'POST',signal:AbortSignal.timeout(46000),
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.INTERNAL_TOKEN,...traceHeaders(req)},
        body:JSON.stringify({question,options:rows.map(({title,genre,language,year,minutes,available,paise,starts})=>
          [title,genre,language,year,minutes,available,paise/100,new Date(starts).toLocaleTimeString('en-GB',{timeZone:cities[city]})].join(' | '))})});
      if(r.ok){
        const choice=await r.json();
        if(Number.isInteger(choice.index)&&rows[choice.index]){
          pick=rows[choice.index];mode='model';
        }
      }
    }catch{ /* The independent booking path survives model outages. */ }
    ai.labels(mode).inc();
    // Re-read after inference. Only SQL can supply amounts and open seats.
    const show=(await listings({city,day})).find(x=>x.id===pick.id && x.available>0);
    if(!show) return {answer:'That showing just sold out or started. Please refresh.',mode:'empty'};
    return {show,mode,answer:show.title+' ('+show.year+') · '+show.language+' '+show.genre+' · '+show.minutes+' min · ₹'+show.paise/100+' · '+show.available+' seats left'};
  });

  // Never keep a row lock across a payment provider call.
  app.post('/api/bookings/:id/pay',auth,async req=>{
    if(!local) fail(403,'Test payments are disabled.');
    const owner=req.user.id,id=req.params.id;
    await limit('ticket:'+owner,40,60);
    const result=await transaction(async c=>{
      const {rows:[b]}=await c.query(`SELECT b.*,d.paise,d.starts>now()+interval '21 minutes' AS enough_time,
        b.expires>clock_timestamp() AS active FROM bookings b JOIN departures d ON d.id=b.departure
        WHERE b.id::text=$1 AND b.owner=$2 AND d.film IS NOT NULL FOR UPDATE OF b`,[id,owner]);
      if(!b) fail(404,'Ticket not found.');
      const {rows:[order]}=await c.query('SELECT * FROM ticket_payments WHERE id=$1',[id]);
      if(order){
        if(order.provider!==provider) fail(409,'Restore the original test provider to reconcile.');
        return {order};
      }
      if(!b.active||b.state!=='held') fail(409,'This hold expired. Select a seat again.');
      if(provider==='razorpay'){
        if(!b.enough_time) fail(409,'Choose a screening more than 21 minutes away.');
        await c.query("UPDATE bookings SET expires=now()+interval '20 minutes' WHERE id=$1",[id]);
      }
      const {rows:[fresh]}=await c.query(`INSERT INTO ticket_payments(id,provider,paise,status)
        VALUES($1,$2,$3,$4) RETURNING *`,[id,provider,b.paise,provider==='sandbox'?'pending':'creating']);
      return {order:fresh,fresh:true};
    });
    const {order,fresh}=result;
    if(!['pending','creating'].includes(order.status)) return order;
    let link,status;
    if(provider==='sandbox'){
      if(req.body?.simulate!==true) return order;
      status='paid';
    }else{
      if(fresh) link=await paymentLink('',{amount:order.paise,currency:'INR',reference_id:id,
        description:'Triploom cinema test ticket',accept_partial:false,expire_by:Math.floor(Date.now()/1000)+17*60});
      else if(order.link_id) link=await paymentLink('/'+order.link_id);
      else link=(await paymentLink('?reference_id='+id)).payment_links?.find(x=>x.reference_id===id);
      if(!link) fail(409,'Check Razorpay again shortly. The payment request has not been repeated.');
      status=validateLink(order,link);
    }
    const saved=await transaction(async c=>{
      const {rows:[b]}=await c.query('SELECT * FROM bookings WHERE owner=$1 AND id=$2 FOR UPDATE',[owner,id]);
      if(!b) fail(404,'Ticket not found.');
      const {rows:[current]}=await c.query('SELECT * FROM ticket_payments WHERE id=$1 FOR UPDATE',[id]);
      if(!['pending','creating'].includes(current.status)) return current;
      if(current.link_id && current.link_id!==link?.id) fail(409,'Payment link changed.');
      if(status==='paid'){
        const confirmed=await c.query("UPDATE bookings SET state='confirmed' WHERE id=$1 AND state='held' AND expires>clock_timestamp()",[id]);
        if(!confirmed.rowCount){
          if(provider==='sandbox') fail(409,'This hold expired. Please choose again.');
          status='review'; // Late provider settlement must never reclaim a released seat.
        }
      }
      return (await c.query(`UPDATE ticket_payments SET status=$2,link_id=$3,checkout_url=$4,updated=now()
        WHERE id=$1 RETURNING *`,[id,status,link?.id||null,status==='pending'?link?.short_url:null])).rows[0];
    });
    invalidate();
    return saved;
  });
}
