import {traceHeaders} from './telemetry.mjs';

const normalize=s=>s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim();
export function intent(films,question,previous){
  const q=' '+normalize(question)+' ';
  const matching=films.filter(f=>q.includes(' '+normalize(f.title)+' ')).sort((a,b)=>b.title.length-a.title.length);
  const fresh=/\b(recommend|suggest|another|anything|any movie|different|list movies|best|pick a|what should i watch)\b/.test(q);
  const film=matching[0]||(!fresh&&films.find(f=>f.id===previous));
  const fields=[];
  const patterns={
    synopsis:/\b(story|storyline|plot|synopsis|summary|premise|kadhai|kathai|spoiler free)\b/,
    cast:/\b(actor|actors|actress|cast|hero|heroine|stars|starring|acted|plays|lead|leads)\b/,
    directors:/\b(director|directed|directs|filmmaker|made)\b/,
    duration:/\b(runtime|running time|run time|duration|how long|length|minutes)\b/,
    languages:/\b(languages?|dubbed|dubs|audio)\b/,
    genres:/\b(genre|genres|category|type of movie)\b/,
    rating:/\b(certificate|certification|age limit|censor|age rating)\b/,
    released:/\b(release date|released|came out)\b/
  };
  for(const [field,re] of Object.entries(patterns))if(re.test(q))fields.push(field);
  if(!fields.length&&/\babout\b/.test(q)&&!q.includes('what about '))fields.push('synopsis');
  const screening=/\b(show|shows|showtimes?|screenings?|timings?|after|before|tonight|today|tomorrow|evening|morning|ticket|tickets|book|seats?|cinemas?|theatres?|theaters?|price|prices|cheapest|cost|under|below|budget)\b/.test(q);
  return {film,matching,fields,screening,fresh};
}

export async function answerFacts(req,film,d,fields){
  const facts={
    synopsis:d.synopsis,cast:d.cast.join(', '),directors:d.directors.join(', '),
    duration:d.minutes?Math.floor(d.minutes/60)+'h '+d.minutes%60+'m':'',
    languages:d.languages.join(', ')||film.language,genres:d.genres.join(', '),
    rating:film.rating,released:d.released
  };
  const labels={synopsis:'Story',cast:'Cast',directors:'Directed by',duration:'Runtime',languages:'Languages',genres:'Genre',rating:'Certificate',released:'Released',audience:'Triploom audience'};
  if(fields.length)return {film,answer:fields.map(k=>labels[k]+' · '+(facts[k]||'Not provided in this listing.')).join('\n\n')};
  const summary=Object.entries(facts).filter(([,v])=>v).map(([k,v])=>labels[k]+' · '+v).join('\n');
  const passage=film.title+'\n'+summary;
  try{
    const response=await fetch(process.env.PLANNER_URL+'/guide',{method:'POST',signal:AbortSignal.timeout(45000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.INTERNAL_TOKEN,...traceHeaders(req)},
      body:JSON.stringify({cinema:true,question:req.body.question,passages:[passage]})});
    if(response.ok){
      const {answer}=await response.json();
      if(answer?.trim()&&!/https?:|www\./i.test(answer))return {film,answer,mode:'summary',evidence:summary};
    }
  }catch{/* Preserve verified details if inference is busy. */}
  return {film,answer:'AI unavailable. Here are the published details.\n'+summary};
}
