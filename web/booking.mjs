import {cinema,seedFilms} from './cinema.mjs';
import {provider} from './payments.mjs';
import {Counter} from 'prom-client';
import {db,transaction,fail,limit} from './db.mjs';
import {authenticated,identify} from './auth.mjs';

const metrics=new Counter({name:'triploom_booking_events_total',help:'Committed transitions and contention outcomes',labelNames:['event']});
const uuid=s=>typeof s==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(s);
const auth={preHandler:authenticated};
const columns='id,departure,seat,state,expires';
const valid="(state='confirmed' OR (state='held' AND expires>statement_timestamp()))";

// Only the local training profile creates fictional departures. UTC storage, IST display.
async function schedule(){
  await seedFilms();
  await db.query(`INSERT INTO departures(city,title,starts,capacity)
    SELECT city,title,(d::date+time '08:30') AT TIME ZONE 'Asia/Kolkata',8
    FROM (VALUES ('ooty','Nilgiri tea walk'),('jaipur','Pink City photo walk'),
                 ('goa','Fontainhas lanes'),('munnar','Morning in the hills')) t(city,title)
    CROSS JOIN generate_series((now() AT TIME ZONE 'Asia/Kolkata')::date+1,
        (now() AT TIME ZONE 'Asia/Kolkata')::date+14,interval '1 day') d
    WHERE extract(isodow FROM d)=6 ON CONFLICT(city,starts) DO NOTHING`);
}
export function bookingRoutes(app,charge){
  if(process.env.NODE_ENV==='development'){
    let timer;
    app.addHook('onReady',async()=>{
      await schedule();
      timer=setInterval(()=>schedule().catch(()=>console.error({event:'schedule-error'})),3600000);
      timer.unref();
    });
    app.addHook('onClose',async()=>clearInterval(timer));
  }
  // Anonymous reads can share one bounded snapshot. Holds always lock fresh DB inventory.
  let cache=null,version=0;
  const invalidate=()=>{version++;cache=null};
  cinema(app,charge,invalidate);
  async function inventory(user,id=null){
    const {rows}=await db.query(`SELECT d.id,d.city,d.title,d.starts,d.capacity,d.film,d.auditorium,d.paise,
      coalesce(array_agg(b.seat ORDER BY b.seat) FILTER(WHERE b.id IS NOT NULL),'{}') AS taken,
      (jsonb_agg(jsonb_build_object('id',b.id,'seat',b.seat,'state',b.state,'expires',b.expires))
         FILTER(WHERE b.owner=$1))->0 AS mine
      FROM (SELECT * FROM departures WHERE starts>statement_timestamp() AND (($2::uuid IS NULL AND film IS NULL) OR id=$2)
        ORDER BY starts,city LIMIT 24) d
      LEFT JOIN bookings b ON d.id=b.departure AND ${valid}
      GROUP BY d.id,d.city,d.title,d.starts,d.capacity,d.film,d.auditorium,d.paise ORDER BY d.starts,d.city`,[user?.id||null,id]);
    return rows;
  }
  app.get('/api/walks',async req=>{
    const user=await identify(req);
    let walks;
    if(req.query.show!==undefined){
      if(!uuid(req.query.show)) fail(400,"Invalid screening.");
      walks=await inventory(user,req.query.show);
    } else if(user){
      walks=await inventory(user);
    } else {
      if(!cache || cache.until<=performance.now()){
        const start=version;
        cache={until:performance.now()+750,promise:inventory(null).catch(error=>{
          if(start===version) invalidate();
          throw error;
        })};
      }
      walks=await cache.promise;
    }
    return {walks,provider,now:new Date(),training:process.env.NODE_ENV==='development'};
  });
  app.post('/api/walks/:id/hold',auth,async req=>{
    const {key,seat=null}=req.body||{}, owner=req.user.id, departure=req.params.id;
    if(!uuid(departure)||!uuid(key)||(seat!==null&&(!Number.isInteger(seat)||seat<1||seat>48)))
      fail(400,'Check your departure, seat and request key.');
    await limit('holds:'+owner,30,60);
    const result=await transaction(async c=>{
      // Lock just this departure. Database time is evaluated AFTER waiting for the lock.
      const {rows:[show]}=await c.query('SELECT capacity FROM departures WHERE id=$1 FOR UPDATE',[departure]);
      if(!show) fail(404,'Departure unavailable.');
      if(seat>show.capacity) fail(400,'Seat outside this departure.');
      await c.query("UPDATE bookings SET state='expired' WHERE departure=$1 AND state='held' AND expires<=clock_timestamp()",[departure]);
      const {rows:[prior]}=await c.query('SELECT '+columns+',requested FROM bookings WHERE owner=$1 AND departure=$2 AND request_key=$3',[owner,departure,key]);
      if(prior){
        if(prior.requested!==seat) fail(409,'Request key reused for another seat.');
        return {event:'replay',booking:prior};
      }
      const {rows:[row]}=await c.query(`INSERT INTO bookings(departure,owner,request_key,requested,seat,state,expires)
        SELECT d.id,$2,$3,$4,n,'held',least(d.starts,clock_timestamp()+interval '2 minutes')
        FROM departures d CROSS JOIN LATERAL generate_series(1,d.capacity) AS seats(n)
        WHERE d.id=$1 AND d.starts>clock_timestamp() AND ($4::smallint IS NULL OR n=$4)
        AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.departure=d.id AND b.seat=n AND b.state IN ('held','confirmed'))
        ORDER BY n LIMIT 1 ON CONFLICT DO NOTHING RETURNING ${columns}`,[departure,owner,key,seat]);
      return row?{event:'held',booking:row}:{event:'unavailable'};
    });
    if(result.event==='held') invalidate();
    metrics.labels(result.event).inc();
    if(!result.booking) fail(409,'Seat taken, departure closed or you already have a place. Refresh availability.');
    return result.booking;
  });
  for(const action of ['confirm','cancel']){
    app.post('/api/bookings/:id/'+action,auth,async req=>{
      const id=req.params.id,owner=req.user.id;
      if(!uuid(id)) fail(404,'Reservation unavailable.');
      await limit('booking:'+owner,60,60);
      const target=action==='confirm'?'confirmed':'cancelled';
      const {row,changed}=await transaction(async c=>{
        const {rows:[item]}=await c.query('SELECT '+columns+' FROM bookings WHERE id=$1 AND owner=$2 FOR UPDATE',[id,owner]);
        if(!item) fail(404,'Reservation unavailable.');
        const {rows:[d]}=await c.query('SELECT film FROM departures WHERE id=$1',[item.departure]);
        if(d.film && (action==='confirm'||item.state==='confirmed')) fail(409,'Cinema tickets require checkout. Paid tickets cannot be cancelled here.');
        if(d.film && (await c.query("SELECT 1 FROM ticket_payments WHERE id=$1 AND status IN ('creating','pending','review')",[id])).rowCount)
          fail(409,'A payment is in progress. Check its status in My tickets.');
        if(item.state===target) return {row:item,changed:false};
        const {rows:[row]}=await c.query(`UPDATE bookings SET state=$3 WHERE id=$1 AND owner=$2
          AND ((state='held' AND expires>clock_timestamp()) OR (state='confirmed' AND $3='cancelled'))
          AND EXISTS (SELECT FROM departures WHERE id=bookings.departure AND starts>clock_timestamp())
          RETURNING ${columns}`,[id,owner,target]);
        if(!row) fail(409,'This hold expired or was cancelled. Refresh availability.');
        return {row,changed:true};
      });
      if(changed){invalidate();metrics.labels(target).inc()}
      return row;
    });
  }
}
