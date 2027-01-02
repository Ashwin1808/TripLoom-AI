import {office,phoneFor} from './office-config.mjs';
import {db,digest,fail,limit,transaction} from './db.mjs';
import {authenticated} from './auth.mjs';

const fields='id,title,venue,starts,seat,seat_count,paise,confirmed,expires';
export function screeningKey(city,id,s){
  return digest(JSON.stringify([city,id,s.venue,s.starts,s.format]));
}
export function studio(app,resolve){
  const auth={preHandler:authenticated};
  app.get('/api/studio/tickets',auth,async req=>{
    const {rows}=await db.query(`SELECT ${fields} FROM studio_seats WHERE owner=$1
      AND (confirmed OR expires>now()) ORDER BY starts DESC LIMIT 80`,[req.user.id]);
    return {tickets:rows.map(t=>({...t,whatsapp:phoneFor(req.user)}))};
  });
  app.post('/api/studio/seats',auth,async req=>{
    const {city,id,key,seat,count=1}=req.body||{};
    if(seat!==undefined&&(!Number.isInteger(seat)||seat<1||seat>36))fail(400,'Choose a valid seat.');
    if(!Number.isInteger(count)||count<1||count>6||(seat!==undefined&&(seat-1)%6+count>6))
      fail(400,'Choose up to six adjoining seats in the same row.');
    await limit('studio:'+req.user.id,90,60);
    const data=await resolve(city,id);
    const show=data?.sessions.find(s=>screeningKey(city,id,s)===key);
    if(!show||show.status==='Sold out'||!show.price||show.price>1000000)fail(409,'Refresh showtimes and select an upcoming priced show.');
    if(req.body.quotedPaise!==undefined&&req.body.quotedPaise!==Math.round(show.price*100))fail(409,'Price changed. Refresh showtimes before choosing seats.');
    if(seat===undefined){
      const {rows}=await db.query('SELECT generate_series(seat,seat+seat_count-1) AS seat FROM studio_seats WHERE screening=$1 AND (confirmed OR expires>now())',[key]);
      return {taken:rows.map(r=>r.seat)};
    }
    // Serialize competing ranges for one screening, not all bookings.
    const ticket=await transaction(async c=>{
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
      await c.query('DELETE FROM studio_seats WHERE screening=$1 AND NOT confirmed AND expires<=clock_timestamp()',[key]);
      const result=await c.query(`INSERT INTO studio_seats
        (screening,seat,owner,title,venue,starts,paise,poster,show_format,expires,seat_count,film_id)
        SELECT $1::text,$2::int,$3,$4,$5,$6::timestamptz,$7,$8,$9,
          least(clock_timestamp()+interval '5 minutes',$6::timestamptz),$10::int,$11
        WHERE $6::timestamptz>clock_timestamp() AND NOT EXISTS (
          SELECT 1 FROM studio_seats WHERE screening=$1 AND seat<$2::int+$10::int AND seat+seat_count>$2::int
        ) RETURNING ${fields}`,
        [key,seat,req.user.id,data.film.title,show.venue,show.starts,Math.round(show.price*100)*count,
          data.film.poster||null,show.format||null,count,id]);
      return result.rows[0];
    });
    if(!ticket)fail(409,'Seat unavailable. Refresh the seat map.');
    return {...ticket,whatsapp:phoneFor(req.user)};
  });
  if(!office)app.post('/api/studio/confirm',auth,async req=>{
    const {rows:[ticket]}=await db.query(`UPDATE studio_seats SET confirmed=true
      WHERE owner=$1 AND id::text=$2 AND (confirmed OR expires>now()) RETURNING ${fields}`,
      [req.user.id,req.body?.id]);
    if(!ticket)fail(409,'Hold expired or missing. Choose another seat.');
    return ticket;
  });
  app.post('/api/studio/release',auth,async req=>{
    const result=await db.query('DELETE FROM studio_seats WHERE owner=$1 AND id::text=$2 AND NOT confirmed',[req.user.id,req.body?.id]);
    if(!result.rowCount)fail(409,'Hold no longer active.');
    return {released:true};
  });
}
