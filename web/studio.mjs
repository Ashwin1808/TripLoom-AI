import {office,wa} from './office-config.mjs';
import {db,digest,fail,limit} from './db.mjs';
import {authenticated} from './auth.mjs';

const fields='id,title,venue,starts,seat,paise,confirmed,expires';
export function screeningKey(city,id,s){
  return digest(JSON.stringify([city,id,s.venue,s.starts,s.format]));
}
export function studio(app,resolve){
  const auth={preHandler:authenticated};
  app.get('/api/studio/tickets',auth,async req=>{
    const {rows}=await db.query(`SELECT ${fields} FROM studio_seats WHERE owner=$1
      AND (confirmed OR expires>now()) ORDER BY starts DESC LIMIT 80`,[req.user.id]);
    return {tickets:rows.map(t=>({...t,whatsapp:wa?.masked}))};
  });
  app.post('/api/studio/seats',auth,async req=>{
    const {city,id,key,seat}=req.body||{};
    if(seat!==undefined&&(!Number.isInteger(seat)||seat<1||seat>36))fail(400,'Choose a valid seat.');
    await limit('studio:'+req.user.id,90,60);
    const data=await resolve(city,id);
    const show=data?.sessions.find(s=>screeningKey(city,id,s)===key);
    if(!show||show.status==='Sold out'||!show.price||show.price>1000000)fail(409,'Refresh showtimes and select an upcoming priced show.');
    if(seat===undefined){
      const {rows}=await db.query('SELECT seat FROM studio_seats WHERE screening=$1 AND (confirmed OR expires>now())',[key]);
      return {taken:rows.map(r=>r.seat)};
    }
    // A single atomic write arbitrates competing clicks and reclaims expired holds.
    const {rows:[ticket]}=await db.query(`INSERT INTO studio_seats AS old
      (screening,seat,owner,title,venue,starts,paise,poster,show_format,expires)
      SELECT $1,$2,$3,$4,$5,$6::timestamptz,$7,$8,$9,least(now()+interval '5 minutes',$6::timestamptz)
      WHERE $6::timestamptz>now()
      ON CONFLICT(screening,seat) DO UPDATE SET id=excluded.id,owner=excluded.owner,
        expires=excluded.expires,paise=excluded.paise,title=excluded.title,
        poster=excluded.poster,show_format=excluded.show_format
      WHERE NOT old.confirmed AND old.expires<=now() RETURNING ${fields}`,
      [key,seat,req.user.id,data.film.title,show.venue,show.starts,Math.round(show.price*100),data.film.poster||null,show.format||null]);
    if(!ticket)fail(409,'Seat unavailable. Refresh the seat map.');
    return {...ticket,whatsapp:wa?.masked};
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
