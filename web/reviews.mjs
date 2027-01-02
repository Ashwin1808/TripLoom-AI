import {db,fail,limit,digest} from './db.mjs';
import {authenticated,identify} from './auth.mjs';

export function reviews(app,resolve){
  const route='/api/reviews/:film';
  const valid=req=>{
    if(!/^MV\d{1,12}$/.test(req.params.film))fail(400,'Choose a listed movie.');
    return req.params.film;
  };
  app.get(route,async req=>{
    const film=valid(req),user=await identify(req),offset=Number(req.query.offset||0);
    if(!Number.isSafeInteger(offset)||offset<0||offset>100000)fail(400,'Invalid page.');
    const {rows:[stats]}=await db.query(`SELECT count(*)::int AS count,round(avg(score),1)::float AS average,
      count(*) FILTER(WHERE score>=8)::int AS fans FROM movie_reviews WHERE film_id=$1`,[film]);
    const {rows:distribution}=await db.query(`SELECT score,count(*)::int AS votes FROM movie_reviews
      WHERE film_id=$1 GROUP BY score ORDER BY score DESC`,[film]);
    const sort={highest:'score DESC,',lowest:'score ASC,'};
    const order=Object.hasOwn(sort,req.query.sort)?sort[req.query.sort]:'';
    const {rows}=await db.query(`SELECT author,score,headline,body,spoiler,updated,
      EXISTS(SELECT 1 FROM studio_seats s WHERE s.film_id=r.film_id AND s.owner=r.author AND confirmed) AS booked
      FROM movie_reviews r WHERE film_id=$1 ORDER BY (author=$2) DESC,${order}updated DESC,author LIMIT 10 OFFSET $3`,
      [film,user?.id||null,offset]);
    return {...stats,distribution,items:rows.map(({author,...r})=>({...r,mine:author===user?.id,
      alias:'Viewer '+digest(film+author).slice(0,6).toUpperCase()}))};
  });
  app.post(route,{preHandler:authenticated},async req=>{
    const film=valid(req),{city,headline,body,score,spoiler}=req.body||{};
    if(!Number.isInteger(score)||score<1||score>10||typeof spoiler!=='boolean'||
       typeof headline!=='string'||!headline.trim()||headline.length>90||typeof body!=='string'||
       body.trim().length<10||body.length>2400||/[\x00]/.test(body+headline))
      fail(400,'Add a rating, a headline and 10–2,400 characters of review.');
    await limit('review:'+req.user.id,12,600);
    if(!await resolve(city,film))fail(404,'Movie is no longer listed.');
    await db.query(`INSERT INTO movie_reviews(film_id,author,score,headline,body,spoiler)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(film_id,author) DO UPDATE SET score=excluded.score,
      headline=excluded.headline,body=excluded.body,spoiler=excluded.spoiler,updated=now()`,
      [film,req.user.id,score,headline.trim(),body.trim(),spoiler]);
    return {ok:true};
  });
  app.delete(route,{preHandler:authenticated},async req=>{
    const {rowCount}=await db.query('DELETE FROM movie_reviews WHERE film_id=$1 AND author=$2',[valid(req),req.user.id]);
    if(!rowCount)fail(404,'Review not found.');
    return {ok:true};
  });
}
