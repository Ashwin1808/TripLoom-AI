// Public, city-specific Schema.org records for interactive local use.
// No login, private booking endpoints, seat map requests, or customer data.
export const locations = {
  ahmedabad:'Ahmedabad', bengaluru:'Bengaluru', chennai:'Chennai', coimbatore:'Coimbatore',
  'delhi-ncr':'Delhi NCR', goa:'Goa', hyderabad:'Hyderabad', jaipur:'Jaipur',
  kochi:'Kochi', kolkata:'Kolkata', madurai:'Madurai', mumbai:'Mumbai', mysuru:'Mysuru', pune:'Pune'
};
const host='https://www.district.in';
export function cityPage(city) {
  if(typeof city!=='string'||!Object.hasOwn(locations,city)) throw Error('Unknown city');
  return host+'/movies/'+city+'-movie-tickets';
}
const clean=(v,n=120)=>typeof v==='string'? v.replace(/[\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim().slice(0,n):'';
const validMovie=/^https:\/\/www\.district\.in\/movies\/[a-z0-9.-]+-movie-tickets-in-([a-z0-9-]+)-(MV[0-9]+)$/i;
const poster=/^https:\/\/(?:cdn\.district\.in|b\.zmtcdn\.com)\/(?:[a-z0-9._()/-]|%20)+\.(?:jpe?g|webp|png)(?:\?im=Resize,width=\d+)?$/i;

function* structured(html) {
  for(const doc of html.matchAll(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
    let data;
    try { data=JSON.parse(doc[1]); } catch { continue; }
    for(const entry of [].concat(data?.['@graph']??data)) if(entry?.['@type']) yield entry;
  }
}

function labels(html){
  const result=new Map();
  // The optional visible caption gives the lead language and certification only.
  for(const card of html.matchAll(/<a\b[^>]*href="[^"]+-(MV\d+)"[^>]*>([\s\S]*?)<\/a>/gi)){
    const caption=card[2].match(/<\/h[1-6]>\s*<span[^>]*>([^<]{1,95})<\/span>/i)?.[1];
    if(!caption)continue;
    const parts=caption.split('|').map(x=>clean(x,50));
    const audio=parts.at(-1).match(/^([a-zA-Z -]+?)(?: and (\d+) more)?$/);
    if(audio)result.set(card[1],{rating:parts.length>1?parts[0]:'',language:audio[1],more:Number(audio[2]||0)});
  }
  return result;
}
export function parseListings(html,city){
  const films=new Map(),meta=labels(html);
  for(const doc of structured(html)){
    if(doc['@type']!=='ItemList'||!Array.isArray(doc.itemListElement))continue;
    for(const entry of doc.itemListElement){
      const item=entry?.item;
      if(item?.['@type']!=='Movie'||typeof item.url!=='string')continue;
      const match=item.url.match(validMovie),title=clean(item.name);
      if(!match||match[1]!==city||!title||films.has(match[2]))continue;
      const id=match[2];
      films.set(id,{id,title,url:item.url,poster:typeof item.image==='string'&&poster.test(item.image)?item.image:'',
        rating:'',language:'',more:0,...meta.get(id)});
    }
  }
  if(!films.size)throw Error('No verified movie list for this city');
  return [...films.values()];
}

const strings=v=>[].concat(v||[]).map(t=>clean(t,48)).filter(Boolean).slice(0,10);
const availability=new Map([['InStock','Listed'],['LimitedAvailability','Limited'],['SoldOut','Sold out'],['OutOfStock','Sold out']]);
export function parseSchedule(html,film,now=Date.now()){
  const docs=[...structured(html)];
  const info=docs.find(x=>x['@type']==='Movie'&&x.url===film.url);
  const sessions=new Map();
  for (const event of docs){
    if(event['@type']!=='ScreeningEvent'||event.workPresented?.url!==film.url||
        event.location?.['@type']!=='MovieTheater'||event.eventStatus!=='https://schema.org/EventScheduled')continue;
    const time=Date.parse(event.startDate), venue=clean(event.location.name,180);
    if(!venue||!Number.isFinite(time)||!/(?:Z|[+-]\d\d:\d\d)$/.test(event.startDate)||time<=now)continue;
    const offer=event.offers||{},status=availability.get(clean(offer.availability).split('/').at(-1))||'Check availability';
    const price=offer.priceCurrency==='INR'&&Number.isFinite(offer.price)&&offer.price>0?offer.price:null;
    const format=clean(event.videoFormat,30);
    const key=[venue,time,format].join('|');
    const lat=Number(event.location.geo?.latitude),lon=Number(event.location.geo?.longitude);
    const point=lat>=6&&lat<=38&&lon>=68&&lon<=98?{geo:{lat,lon}}:{};
    if(!sessions.has(key))sessions.set(key,{venue,starts:new Date(time).toISOString(),format,price,status,...point});
  }
  if(!info&&!sessions.size)throw Error('Movie identity could not be verified');
  const duration=clean(info?.duration).match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/);
  const people=v=>strings([].concat(v||[]).map(p=>p?.name||p));
  const synopsis=clean(info?.description,1500).split(/Accessibility through Audio Description/i)[0].trim();
  const clips=[].concat(info?.trailer||[],info?.video||[]);
  const trailer=clips.map(v=>String(v?.embedUrl||v?.url||v).match(/^https:\/\/(?:www\.)?(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=)|youtu\.be\/)([\w-]{11})(?:[?&]|$)/)?.[1]).find(Boolean);
  return {synopsis,trailer,cast:people(info?.actor||info?.actors),directors:people(info?.director),
    released:clean(info?.datePublished,30),languages:strings(info?.inLanguage),genres:strings(info?.genre),
    minutes:duration?Number(duration[1]||0)*60+Number(duration[2]||0):null,
    sessions:[...sessions.values()].sort((a,b)=>a.starts.localeCompare(b.starts))};
}

export async function fetchPage(url){
  if(!validMovie.test(url)&&!Object.keys(locations).some(c=>url===cityPage(c)))throw Error('Unexpected address');
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{
    'User-Agent':'TriploomLocal/4.0 (+https://github.com/Ashwin1808/TripLoom-AI)','Accept':'text/html'}});
  if(!response.ok||!response.headers.get('content-type')?.includes('text/html')){
    await response.body?.cancel();throw Error('Listing source unavailable');
  }
  let size=0;
  const chunks=[];
  for await(const chunk of response.body){
    size+=chunk.length;
    if(size>6000000)throw Error('Unexpected page size');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// Coalesce concurrent lookups, back off after errors, never serve expired results.
export function makeFeed(get=fetchPage,clock=Date.now,observe=()=>{}){
  const cache=new Map(),pending=new Map();
  async function load(url,kind,ttl,parse) {
    const existing=cache.get(url);
    if(existing?.until>clock()){
      if(existing.failed)throw Error('Cooling down');
      observe(kind,'hit');
      return existing.value;
    }
    if(pending.has(url))return pending.get(url);
    if(pending.size>=6)throw Error('Busy');
    const job=Promise.resolve().then(()=>get(url)).then(html=>{
      const data=parse(html);
      const fetched=clock(),until=fetched+ttl;
      const value={...data,fetchedAt:new Date(fetched).toISOString(),expiresAt:new Date(until).toISOString()};
      cache.set(url,{until,value});
      observe(kind,'success');return value;
    }).catch(err=>{
      cache.set(url,{until:clock()+30000,failed:true});
      observe(kind,'error');throw err;
    }).finally(()=>{
      pending.delete(url);
      while(cache.size>160)cache.delete(cache.keys().next().value);
    });
    pending.set(url,job);return job;
  }
  const listings=city=>load(cityPage(city),'list',300000,
    html=>({city,source:cityPage(city),films:parseListings(html,city)}));
  async function schedule(city,id){
    const {films}=await listings(city);
    const film=films.find(item=>item.id===id);
    if(!film)return null;
    const result=await load(film.url,'times',90000,html=>parseSchedule(html,film,clock()));
    return {...result,film,sessions:result.sessions.filter(s=>Date.parse(s.starts)>clock())};
  }
  return {listings,schedule};
}
