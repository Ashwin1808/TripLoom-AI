import {reviews} from './reviews.mjs';
import {createHmac} from 'node:crypto';
import {office} from './office-config.mjs';
import {studio,screeningKey} from './studio.mjs';
import {intent,answerFacts} from './filmguide.mjs';
import {Counter} from 'prom-client';
import {locations,makeFeed} from './district.mjs';
import {authenticated} from './auth.mjs';
import {db,limit,fail,transaction} from './db.mjs';
import {traceHeaders} from './telemetry.mjs';

const requests=new Counter({name:'triploom_listing_requests_total',help:'Public cinema feed lookups',labelNames:['kind','outcome']});
const feed=makeFeed(undefined,undefined,(kind,outcome)=>requests.labels(kind,outcome).inc());
const local=process.env.NODE_ENV==='development' && /^http:\/\/(localhost|127\.0\.0\.1):/.test(process.env.APP_ORIGIN);
function cityName(value) {
  if(!local)fail(403,'Public listing lookup is available in the local edition only.');
  if(typeof value!=='string'||!Object.hasOwn(locations,value))fail(400,'Select a supported cinema city.');
  return value;
}
async function lookup(fn) {
  try{return await fn()}
  catch {fail(503,'District listings are unavailable. Please retry in a minute.')}
}

export function liveCinema(app,charge) {
  studio(app,(city,id)=>lookup(()=>feed.schedule(cityName(city),id)));
  reviews(app,async(city,id)=>(await lookup(()=>feed.listings(cityName(city)))).films.find(f=>f.id===id));
  const token=process.env.INTERNAL_TOKEN;
  async function planner(req,path,body,ms){
    const r=await fetch(process.env.PLANNER_URL+path,{method:'POST',redirect:'error',
      signal:AbortSignal.timeout(ms),headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,...traceHeaders(req)},
      body:JSON.stringify(body)});
    if(!r.ok)throw Error('Planner unavailable');
    return r.json();
  }
  async function details(city,id){
    if(typeof id!=='string'||!/^MV\d{1,12}$/.test(id))fail(400,'Choose a listed movie.');
    const data=await lookup(()=>feed.schedule(city,id));
    if(!data)fail(404,'Movie no longer listed.');
    return data;
  }
  app.get('/api/live/details',async req=>{
    const city=cityName(req.query.city);
    await limit('movie-details:'+req.ip,60,60);
    const {sessions,...movie}=await details(city,req.query.id);
    if(!office)return movie;
    try{return {...movie,...await planner(req,'/film',movie,12500)}}
    catch{return {...movie,sources:['District'],partial:true}}
  });
  // The graph can only read this snapshot. It never receives a session cookie.
  app.get('/internal/screenings/:city/:id',async req=>{
    if(!office||req.headers.authorization!=='Bearer '+token)fail(403,'Internal route.');
    const city=cityName(req.params.city),id=req.params.id;
    const data=await details(city,id);
    const sessions=data.sessions.filter(s=>s.price&&['Limited','Listed'].includes(s.status))
      .slice(0,350).map(s=>({...s,key:screeningKey(city,id,s),taken:[]}));
    const byKey=new Map(sessions.map(s=>[s.key,s]));
    const {rows}=await db.query(`SELECT screening,generate_series(seat,seat+seat_count-1) AS n
      FROM studio_seats WHERE screening=ANY($1) AND (confirmed OR expires>now())`,[[...byKey.keys()]]);
    for(const r of rows)byKey.get(r.screening).taken.push(r.n);
    const {rows:[audience]}=await db.query('SELECT round(avg(score),1)::float AS average,count(*)::int AS count FROM movie_reviews WHERE film_id=$1',[id]);
    return {...data,sessions,audience};
  });
  app.get('/api/live/cities',async()=>({cities:locations}));
  app.get('/api/live/films',async req=>{
    const city=cityName(req.query.city);
    return lookup(()=>feed.listings(city));
  });
  app.get('/api/live/shows',async req=>{
    const city=cityName(req.query.city),id=req.query.id;
    if(typeof id!=='string'||!/^MV\d{1,12}$/.test(id))fail(400,'Choose a movie from this city.');
    const data=await lookup(()=>feed.schedule(city,id));
    if(!data)fail(404,'This title is no longer listed in the selected city.');
    return {...data,sessions:data.sessions.map(s=>({...s,key:screeningKey(city,id,s)}))};
  });
  app.post('/api/live/ask',{preHandler:authenticated},async req=>{
    const {city:requested,question}=req.body||{},city=cityName(requested);
    if(typeof question!=='string'||!question.trim()||question.length>300)fail(400,'Enter a question up to 300 characters.');
    const q=question.toLowerCase();
    if(/\b(how (can|do) i (book|pay|cancel)|my tickets|my bookings|real tickets)\b/.test(q))
      return {answer:office?'Choose Showtimes, hold a simulated seat and use Razorpay test checkout. Open the ticket icon to check your order. No real charge or admission.':'Open Showtimes, choose a time and a seat, then confirm the test payment. Use the ticket icon to find holds and receipts. No real seats or money are involved.'};
    const {films}=await lookup(()=>feed.listings(city));
    const {film:selected,matching,fields,screening,fresh}=intent(films,question,req.body.previous);

    if(office&&/\b(reviews?|audience|audience rating|user rating|triploom rating)\b/.test(q))fields.push('audience');
    if(office&&matching.length<2&&!/\b(now showing|list movies|what movies are playing)\b/i.test(q)){
      await transaction(c=>charge(req.user.id,c));
      const {location,thread}=req.body;
      const session=createHmac('sha256',token).update(JSON.stringify([req.user.id,city,
        typeof thread==='string'?thread.slice(0,48):'default'])).digest('hex');
      try{
        const out=await planner(req,'/concierge',{city,question,session,location,
          films:films.slice(0,120).map(({id,title,language,more})=>({id,title,language,more})),
          selected:matching[0]?.id||null,fields},85000);
        if(out.answer)return {...out,agent:true,film:films.find(f=>f.id===out.id)};
      }catch{/* Keep V5 listing facts available when the graph is offline. */}
      if(selected){
        const d=await lookup(()=>feed.schedule(city,selected.id));
        if(d&&fields.length)return answerFacts(req,selected,d,fields);
      }
      return {answer:'The cinema assistant is unavailable. Open a movie to see its details, reviews and showtimes.'};
    }
    const languages=new Set(['english','hindi','tamil','telugu','malayalam','kannada','bengali','marathi','punjabi','gujarati',...films.map(f=>f.language.toLowerCase()).filter(Boolean)]);
    const asked=[...languages].filter(lang=>q.includes(lang));
    const candidates=selected?[selected]:films.filter(f=>!asked.length||asked.includes(f.language.toLowerCase()));
    if(!candidates.length)return {answer:'No matching primary language is listed in this city.'};
    if(!matching.length&&/\b(list|which movies|what movies|what films|now showing|playing now|how many movies)\b/.test(q)){
      const list=films.filter(f=>!asked.length||asked.includes(f.language.toLowerCase()));
      return {answer:list.length+' listed in '+locations[city]+' · '+list.map(f=>f.title).join(', ')};
    }
    if(matching.length>1&&/\b(compare|versus|vs|difference|between)\b/.test(q)){
      await transaction(c=>charge(req.user.id,c));
      const rows=await Promise.all(matching.slice(0,2).map(async f=>{
        const d=await lookup(()=>feed.schedule(city,f.id));
        return [f.title,d?.genres.join(', '),d?.minutes&&d.minutes+' min',d?.languages.join(', '),f.rating,d?.synopsis].filter(Boolean).join(' · ');
      }));
      return {answer:rows.join('\n\n')};
    }
    if(!selected&&!fresh && (fields.length||!screening))
      return {answer:'Which movie? Try a listed title like “'+films[0].title+'”. I can look up the story, cast, runtime, languages and shows, or recommend a film.'};
    if(selected&&(fields.length||(!screening&&!fresh&&q.trim()!==selected.title.toLowerCase()))){
      await transaction(c=>charge(req.user.id,c));
      const d=await lookup(()=>feed.schedule(city,selected.id));
      if(!d)return {answer:'This film is no longer listed.'};
      return answerFacts(req,selected,d,fields);
    }
    const price=q.match(/(under|below|up to|within|max|less than)\s*(?:₹|rs\.?|inr)?\s*(\d+)/);
    const after=q.match(/(?:after|before)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
    const date=/\btomorrow\b/.test(q)?1:/\b(today|tonight)\b/.test(q)?0:null;
    const istDay=ms=>new Date(ms+19800000).toISOString().slice(0,10);
    if((price||after||q.includes('cheapest'))&&!selected)
      return {answer:'Include a movie title to filter its actual showtimes by price or time, for example “'+films[0].title+' after 6 pm”.'};
    if(after&&(+after[1]>12||+after[1]<1||+(after[2]||0)>59))return {answer:'Use a time like 6 pm or 7:30 pm.'};
    await transaction(c=>charge(req.user.id,c));
    let film=candidates[0],mode='catalog';
    const options=candidates.slice(0,24);
    try{
      const response=await fetch(process.env.PLANNER_URL+'/cinema',{method:'POST',signal:AbortSignal.timeout(46000),
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.INTERNAL_TOKEN,...traceHeaders(req)},
        body:JSON.stringify({question,discovery:true,options:options.map(f=>[f.title,f.language||'unknown',f.rating||'unrated'].join(' | '))})});
      if(response.ok){
        const {index}=await response.json();
        if(Number.isInteger(index)&&options[index]){film=options[index];mode='model'}
      }
    }catch{/* The UI identifies catalog fallback explicitly. */}
    const details=await lookup(()=>feed.schedule(city,film.id));
    if(!details)return {answer:'That title is no longer listed. Refresh the film list.'};
    const clock=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Kolkata'});
    const minutes=s=>{const [h,m]=clock.format(new Date(s.starts)).split(':');return Number(h)*60+Number(m)};
    const threshold=after?((+after[1]%12)+(after[3]==='pm'?12:0))*60+Number(after[2]||0):null;
    if(asked.length&&!asked.some(l=>[film.language,...details.languages].some(t=>t.toLowerCase()===l)))
      return {film,answer:'This language is not listed for '+film.title+'.'};
    let results=details.sessions.filter(s=>
      (date===null||istDay(Date.parse(s.starts))===istDay(Date.now()+date*86400000))&&
      (!/\b(evening|tonight)\b/.test(q)||minutes(s)>=1080)&&
      (!/\bmorning\b/.test(q)||minutes(s)<720)&&['Listed','Limited'].includes(s.status)&&
      (!price||(s.price!=null&&(s.price<+price[2]||(['up to','within','max'].includes(price[1])&&s.price===+price[2]))))&&
      (!after||(after[0].startsWith('before')?minutes(s)<threshold:minutes(s)>threshold)));
    if(q.includes('cheapest')) results=results.filter(s=>s.price!=null).sort((a,b)=>a.price-b.price);
    if(!results.length)return {film,answer:'No matching upcoming screening found. Try a different time or budget.'};
    const {venue,starts,price:cost}=results[0];
    return {film,mode,match:{venue,starts,price:cost},fetchedAt:details.fetchedAt,expiresAt:details.expiresAt};
  });
}
