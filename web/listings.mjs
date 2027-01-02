import {icon} from './boxoffice.mjs';

const ist=(iso,options)=>new Date(iso).toLocaleString('en-IN',{...options,timeZone:'Asia/Kolkata'});
const day=t=>ist(t,{weekday:'short',day:'numeric',month:'short'});
const time=t=>ist(t,{hour:'numeric',minute:'2-digit'});
const visibleAudio=f=>f.language+(f.more?' +'+f.more:'');
const meta=f=>[f.rating,visibleAudio(f)].filter(Boolean).join(' · ');
const price=n=>n==null?'Check price':'₹'+n.toLocaleString('en-IN',{maximumFractionDigits:2});
function read(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}}
function save(key,value){try{localStorage.setItem(key,JSON.stringify(value))}catch{/* optional on this device */}}

export function listingsUI({el,api,node,button,login}){
  document.body.classList.add('publicListings');
  for(const slot of document.querySelectorAll('[data-icon]'))slot.replaceWith(icon(slot.dataset.icon));
  const search=el('filterFilms'),city=el('location'),language=el('language'),rating=el('genre');
  const box=el('box'),panel=el('screen'),lineup=el('lineup'),only=el('onlySaved');
  const hero=el('spotlight'),guide=el('guidePanel'),answer=el('answer'),question=el('question');
  let cities={},data,slide=0,watchOnly=false,loadId=0,detailId=0,guideId=0,expireDetail,expireGuide,expireList;
  const saved=new Set([].concat(read('triploom:live:saved',[])));
  const watch=f=>saved.has(f.id);
  const external=(text,url,cls='')=>{
    const a=node('a',text+' ↗',cls);
    a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;
  };
  const poster=(film,eager=true)=>{
    const img=new Image();
    img.alt='';img.referrerPolicy='no-referrer';img.loading=eager?'eager':'lazy';
    img.onerror=()=>{img.parentElement?.classList.add('noArt');img.remove()};
    if(film.poster)img.src=film.poster;else img.hidden=true;
    return img;
  };
  const filmCard=(film,index)=>{
    const wrap=node('div','','movie'),card=button('',()=>show(film),'posterCard');
    const art=node('span','','poster');
    if(!film.poster)art.classList.add('noArt');
    art.setAttribute('aria-hidden','true');art.append(node('b',film.title),poster(film,index<6));
    const slot=node('span','Showtimes','slot');slot.append(icon('right'));
    card.append(art,node('strong',film.title,'movieTitle'),node('span',meta(film)||'View cinema details','metadata'),slot);
    const bookmark=button('',()=>{
      if(watch(film))saved.delete(film.id);else saved.add(film.id);
      save('triploom:live:saved',[...saved]);
      if(watchOnly)draw();else update();
    },'saveMovie');
    function update(){
      bookmark.setAttribute('aria-pressed',String(watch(film)));
      bookmark.title=(watch(film)?'Remove from watchlist · ':'Save film · ')+film.title;
      bookmark.setAttribute('aria-label',bookmark.title);
    }
    bookmark.append(icon('bookmark'));update();
    wrap.append(card,bookmark);return wrap;
  };
  function feature(){
    hero.hidden=!data||!!search.value.trim()||watchOnly||!!language.value||!!rating.value;
    if(hero.hidden)return;
    const films=data.films.slice(0,5);
    slide=(slide+films.length)%films.length;
    const current=films[slide],dots=el('dots'),content=el('featureContent');
    const gallery=node('div','','liveGallery');
    for(const offset of [1,2,0]){
      if(offset>=films.length)continue;
      const f=films[(slide+offset)%films.length];
      const card=node('div','','liveCover');
      card.append(node('b',f.title),poster(f));
      gallery.append(card);
    }
    el('featureArt').replaceChildren(poster(current),gallery);
    const badge=node('div','In cinemas · '+cities[data.city],'featureTag');badge.prepend(icon('film'));
    const details=node('div','','filmMeta');
    for(const label of [current.rating,visibleAudio(current)].filter(Boolean))details.append(node('span',label));
    const actions=node('div','','actions'),book=button('Showtimes',()=>show(current),'primary');
    book.prepend(icon('ticket'));
    actions.append(book,external('District',current.url,'secondary'));
    content.replaceChildren(badge,node('h1',current.title),details,actions);
    dots.replaceChildren();
    films.forEach((film,i)=>{
      const dot=button('',()=>{slide=i;feature();dots.children[i].focus({preventScroll:true})});
      dot.setAttribute('aria-label','Feature '+film.title);dot.setAttribute('aria-current',String(i===slide));
      dots.append(dot);
    });
    el('previousFilm').parentElement.hidden=films.length===1;
  }
  function changeSlide(delta){slide+=delta;feature()}
  el('nextFilm').onclick=()=>changeSlide(1);
  el('previousFilm').onclick=()=>changeSlide(-1);
  let swipe;
  hero.ontouchstart=e=>{swipe=e.touches[0]};
  hero.ontouchend=e=>{
    const last=e.changedTouches[0];
    if(swipe&&Math.abs(last.clientX-swipe.clientX)>58&&Math.abs(last.clientY-swipe.clientY)<40)changeSlide(last.clientX<swipe.clientX?1:-1);
  };
  hero.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();changeSlide(e.key==='ArrowLeft'?-1:1);
    el('dots').children[slide].focus({preventScroll:true});
  };

  function draw(){
    if(!data)return;
    const q=search.value.trim().toLowerCase();
    const films=data.films.filter(f=>(!watchOnly||watch(f))&&(!language.value||language.value===f.language)&&
      (!rating.value||rating.value===f.rating)&&[f.title,f.language,f.rating].join(' ').toLowerCase().includes(q));
    el('nowShowing').textContent=q?'Search results':watchOnly?'Watchlist':'Now showing';
    el('clearTerm').hidden=!q;
    if(q)el('clearTerm').replaceChildren(search.value.trim(),icon('close'));
    el('movieCount').textContent=films.length;
    el('languageName').textContent=language.value||'Language';
    el('genreName').textContent=rating.value||'Rating';
    for(const ctl of [language,rating])ctl.parentElement.classList.toggle('filtered',!!ctl.value);
    only.setAttribute('aria-pressed',String(watchOnly));
    feature();
    lineup.replaceChildren(...films.map(filmCard));
    if(!films.length){
      const empty=node('div','','empty');
      empty.append(icon('film'),node('h3',watchOnly?'No saved matches in this city':'No matching films'),
        node('p','Try a different filter or city.'),button('See all movies',reset,'outline'));
      lineup.append(empty);
    }
  }
  function reset(){
    watchOnly=false;search.value=language.value=rating.value='';slide=0;draw();
  }
  function filters(ctl,field,label){
    const values=[...new Set(data.films.map(f=>f[field]).filter(Boolean))].sort();
    ctl.replaceChildren(new Option(label,''),...values.map(x=>new Option(x,x)));
    ctl.parentElement.hidden=!values.length;
  }
  const reload=button('Refresh',()=>load(),'control');
  reload.id='reloadLive';reload.prepend(icon('clock'));
  el('showDate').parentElement.replaceWith(reload);
  search.setAttribute('aria-label','Search by film, primary language or rating');
  rating.setAttribute('aria-label','Filter by certification');language.setAttribute('aria-label','Filter by primary listed language');
  el('switchFeed').href='/?mode=practice';el('switchFeed').textContent='Booking lab →';el('switchFeed').hidden=false;
  el('tickets').hidden=true;
  el('sources').replaceChildren('City listings and artwork via ',external('District','https://www.district.in/movies/'),
    '. The language filter uses the first listed language. Selected film pages may show additional versions. Confirm prices and availability on District. Your purchases and tickets stay with the provider.');
  el('guidePrivacy').textContent+=' District handles seats and payment.';
  async function load(){
    const id=++loadId;
    clearTimeout(expireList);clearTimeout(expireGuide);guideId++;answer.replaceChildren();data=null;
    hero.hidden=true;lineup.removeAttribute('data-city');lineup.setAttribute('aria-busy','true');
    el('askGuide').disabled=reload.disabled=true;el('guidePanel').hidden=true;
    el('askGuide').setAttribute('aria-expanded','false');
    el('clearTerm').hidden=true;el('movieCount').textContent='…';
    el('feedLabel').textContent='Checking District listings…';
    for(const ctl of [language,rating,only])ctl.disabled=true;
    lineup.replaceChildren(...Array.from({length:6},()=>node('span','','poster loadingPoster')));
    try{
      if(!Object.keys(cities).length){
        const result=await api('/api/live/cities');
        if(id!==loadId)return;
        cities=result.cities;
        city.replaceChildren(...Object.entries(cities).map(([code,name])=>new Option(name,code)));
        const preferred=read('triploom:live:city','chennai');
        city.value=Object.hasOwn(cities,preferred)?preferred:'chennai';
        city.disabled=false;
      }
      el('placeName').textContent=cities[city.value];
      const result=await api('/api/live/films?city='+encodeURIComponent(city.value));
      if(id!==loadId)return;
      data=result;save('triploom:live:city',data.city);
      filters(language,'language','All languages');filters(rating,'rating','All ratings');
      const stamp=()=>{
        if(id!==loadId||!data)return;
        el('feedLabel').replaceChildren(external('District',data.source),
          ' · '+(Date.now()>=Date.parse(data.expiresAt)?'Refresh listings':'Checked '+time(data.fetchedAt)+' IST'));
      };
      stamp();expireList=setTimeout(stamp,Math.max(0,Date.parse(data.expiresAt)-Date.now()+50));
      el('guidePlace').textContent=cities[city.value]+' · District listings';
      question.placeholder='Try “'+data.films[0].title+' after 6 pm”';
      const prompts=['Recommend a movie',data.films[0].title+' after 6 pm','Cheapest '+data.films[0].title];
      el('suggestions').replaceChildren(...prompts.map(p=>button(p,()=>{question.value=p;el('findFilm').requestSubmit()})));
      el('askGuide').disabled=false;
      for(const ctl of [language,rating,only])ctl.disabled=false;
      lineup.dataset.city=data.city;slide=0;draw();
    }catch{
      if(id!==loadId)return;
      el('feedLabel').textContent='Live source unavailable';
      el('movieCount').textContent='–';
      el('nowShowing').textContent='Now showing';
      const empty=node('div','','empty');
      const selected=city.value&&cities[city.value]?city.value+'-movie-tickets':'';
      empty.append(node('h3','Couldn’t verify the film list'),node('p','Try another city or refresh in a minute.'),
        external('Check District','https://www.district.in/movies/'+selected,'outline'));
      lineup.replaceChildren(empty);
    }finally{
      if(id===loadId){lineup.setAttribute('aria-busy','false');reload.disabled=false}
    }
  }
  city.disabled=true;
  city.onchange=()=>{search.value='';question.value='';load()};
  only.onclick=()=>{watchOnly=!watchOnly;draw()};
  language.onchange=rating.onchange=search.oninput=draw;
  el('clearTerm').onclick=()=>{search.value='';draw()};
  for(const id of ['home','movies'])el(id).addEventListener('click',reset);

  function schedule(data,film,preferred){
    const {sessions,languages,genres,minutes,expiresAt,fetchedAt}=data;
    const top=node('div','','showHeader'),copy=node('div','');
    const tags=[film.rating,minutes?minutes+' min':'',genres.join(', ')].filter(Boolean).join(' · ');
    copy.append(node('h2',film.title),node('p',tags),node('small',languages.join(', ')||visibleAudio(film)));
    top.append(poster(film),copy);
    const days=node('div','','daysLive'),venues=node('div','','venues');
    const note=node('p','Select a time to continue on District. Confirm language, seats and final price there.','providerNote');
    const source=node('div','','sourceBar');
    source.append(node('small','Checked '+time(fetchedAt)+' IST'),external('All shows on District',film.url));
    panel.replaceChildren(top,source);
    const refresh=button('Refresh showtimes',()=>show(film),'outline');
    function stale(){
      toolbar.hidden=true;
      days.replaceChildren();
      venues.replaceChildren(node('p','Refresh to check current availability.'),refresh);
    }
    if(!sessions.length){
      panel.append(node('p','No upcoming shows were published for this version. Check other dates and formats on District.'),refresh);
      return;
    }
    const dates=[...new Set(sessions.map(s=>day(s.starts)))];
    const toolbar=node('div','','sessionTools');
    const venue=node('input',''),late=button('After 6 pm',()=>{evening=!evening;render()},'control');
    venue.type='search';venue.placeholder='Search cinemas';venue.setAttribute('aria-label','Search cinemas');
    let chosen=preferred?day(preferred.starts):dates[0],evening=false;
    if(!dates.includes(chosen))chosen=dates[0];
    toolbar.append(venue,late);venue.oninput=()=>render();
    panel.append(days,toolbar,note,venues);
    function render(){
      if(Date.now()>=Date.parse(expiresAt)){stale();return}
      late.setAttribute('aria-pressed',String(evening));
      days.replaceChildren(...dates.map(date=>{
        const btn=button(date,()=>{chosen=date;render()},'control');
        btn.setAttribute('aria-pressed',String(date===chosen));return btn;
      }));
      const groups=new Map();
      const now=Date.now();
      for(const s of sessions){
        if(Date.parse(s.starts)<=now||day(s.starts)!==chosen||!s.venue.toLowerCase().includes(venue.value.trim().toLowerCase()))continue;
        if(evening&&ist(s.starts,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})<='18:00')continue;
        if(!groups.has(s.venue))groups.set(s.venue,[]);
        groups.get(s.venue).push(s);
      }
      venues.replaceChildren();
      if(!groups.size)venues.append(node('p','No matching shows. Change the filters or check District for more dates.'));
      const sorted=[...groups].sort(([a],[b])=>Number(b===preferred?.venue)-Number(a===preferred?.venue));
      for(const [name,shows] of sorted){
        const row=node('section','','venue'),slots=node('div','','timesLive');
        row.append(node('h3',name),slots);
        for(const s of shows){
          const sold=s.status==='Sold out';
          const btn=sold?node('span','','sold'):external('',s.url||film.url,'showLink');
          const extra=[s.format,price(s.price),s.status==='Listed'?'':s.status].filter(Boolean);
          btn.replaceChildren(node('b',time(s.starts)+(sold?'':' ↗')),node('small',extra.join(' · ')));
          if(s.starts===preferred?.starts&&s.venue===preferred.venue)btn.classList.add('highlight');
          if(!sold){
            btn.setAttribute('aria-label',name+' · '+time(s.starts)+' · '+extra.join(' · ')+' · Continue on District');
            btn.onclick=e=>{if(Date.now()>=Math.min(Date.parse(expiresAt),Date.parse(s.starts))){e.preventDefault();stale()}};
          }
          slots.append(btn);
        }
        venues.append(row);
      }
    }
    render();expireDetail=setTimeout(stale,Math.max(0,Date.parse(expiresAt)-Date.now()));
  }
  async function show(film,preferred){
    const id=++detailId;
    clearTimeout(expireDetail);
    el('boxTitle').textContent='Showtimes · '+cities[city.value];
    el('boxError').textContent='';
    panel.replaceChildren(node('p','Checking '+film.title+' on District…'),external('Open District',film.url));
    if(!box.open)box.showModal();
    box.scrollTop=0;
    try{
      const result=await api('/api/live/shows?'+new URLSearchParams({city:city.value,id:film.id}));
      if(id===detailId&&box.open)schedule(result,film,preferred);
    }catch(err){
      if(id===detailId)panel.replaceChildren(node('p',err.message),external('All shows on District',film.url,'outline'));
    }
  }
  el('closeBox').onclick=()=>box.close();
  box.onclose=()=>{detailId++;clearTimeout(expireDetail)};
  function toggle(active){
    guide.hidden=!active;el('askGuide').setAttribute('aria-expanded',String(active));
    if(active)question.focus({preventScroll:true});
  }
  el('askGuide').onclick=()=>toggle(guide.hidden);
  el('hideGuide').onclick=()=>toggle(false);
  el('travel').addEventListener('click',()=>toggle(false));
  el('cinema').addEventListener('signedout',()=>{toggle(false);guideId++;clearTimeout(expireGuide);answer.replaceChildren();question.value=''});
  document.addEventListener('keydown',e=>{
    if(el('cinema').hidden||box.open||el('modal').open)return;
    if(e.key==='Escape')toggle(false);
    if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!/INPUT|SELECT/.test(e.target.tagName)){e.preventDefault();search.focus()}
  });
  el('findFilm').onsubmit=e=>{
    e.preventDefault();
    login(async()=>{
      const id=++guideId;
      clearTimeout(expireGuide);
      el('findFilm').inert=el('suggestions').inert=true;
      answer.textContent='Checking the listed films and screening times…';
      try{
        const result=await api('/api/live/ask',{question:question.value,city:city.value});
        if(id!==guideId)return;
        if(!result.match){answer.textContent=result.answer;return}
        const {match,film}=result,card=node('div','','guideMatch'),description=node('div','');
        description.append(node('small',result.mode==='model'?'AI pick':'Catalog match'),node('b',film.title),
          node('p',match.venue),node('p',[day(match.starts),time(match.starts)+' IST',price(match.price)].join(' · ')));
        card.append(poster(film),description);
        answer.replaceChildren(card,button('View showtimes →',()=>show(film,match)));
        expireGuide=setTimeout(()=>{answer.textContent='Check the current showtimes again.'},Math.max(0,Date.parse(result.expiresAt)-Date.now()));
      }catch(err){if(id===guideId)answer.textContent=err.message}
      finally{el('findFilm').inert=el('suggestions').inert=false}
    });
  };
  load();
}
