import {Counter} from 'prom-client';
import {locations,makeFeed} from './district.mjs';
import {authenticated} from './auth.mjs';
import {fail,transaction} from './db.mjs';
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
  catch {fail(503,'District listings are unavailable. Retry shortly or check the source directly.')}
}

export function liveCinema(app,charge) {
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
    return data;
  });
  app.post('/api/live/ask',{preHandler:authenticated},async req=>{
    const {city:requested,question}=req.body||{},city=cityName(requested);
    if(typeof question!=='string'||!question.trim()||question.length>300)fail(400,'Enter a question up to 300 characters.');
    const {films}=await lookup(()=>feed.listings(city));
    const q=question.toLowerCase();
    const titleMatches=films.filter(f=>q.includes(f.title.toLowerCase())&&
      (f.title.length>=3||q.split(/\s+/).includes(f.title.toLowerCase())))
      .sort((a,b)=>b.title.length-a.title.length);
    const languages=new Set(['english','hindi','tamil','telugu','malayalam','kannada','bengali','marathi','punjabi','gujarati',...films.map(f=>f.language.toLowerCase()).filter(Boolean)]);
    const asked=[...languages].filter(lang=>q.includes(lang));
    const candidates=(titleMatches.length?titleMatches.slice(0,1):films).filter(f=>!asked.length||asked.includes(f.language.toLowerCase()));
    if(!candidates.length)return {answer:'No matching primary language is listed. Check District for other dubbed versions.'};
    if(/\b(seats?|sold out|availability|tickets? left|reserve|cancel|pay)\b/.test(q))
      return {answer:'Only District can confirm seat availability or handle a booking. Open a film to choose a show.'};
    const price=q.match(/(under|below|up to|within|max|less than)\s*(?:₹|rs\.?|inr)?\s*(\d+)/);
    const after=q.match(/after\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
    if(/\b(?:tomorrow|next week|yesterday)\b/.test(q))return {answer:'Follow the District link for other dates. I can only verify the currently published sessions.'};
    if((price||after||q.includes('cheapest'))&&!titleMatches.length)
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
    let results=details.sessions.filter(s=>['Listed','Limited'].includes(s.status)&&
      (!price||(s.price!=null&&(s.price<+price[2]||(['up to','within','max'].includes(price[1])&&s.price===+price[2]))))&&
      (!after||minutes(s)>threshold));
    if(q.includes('cheapest')) results=results.filter(s=>s.price!=null).sort((a,b)=>a.price-b.price);
    if(!results.length)return {answer:'No matching upcoming screening found for '+film.title+'. Check all formats on District.'};
    const {venue,starts,price:cost}=results[0];
    return {film,mode,match:{venue,starts,price:cost},fetchedAt:details.fetchedAt,expiresAt:details.expiresAt};
  });
}
