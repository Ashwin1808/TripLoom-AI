import {moviePages} from './movie.mjs';
import {testCheckout,paymentState} from './checkout.mjs';
import {icon} from './boxoffice.mjs';

const ist=(iso,options)=>new Date(iso).toLocaleString('en-IN',{...options,timeZone:'Asia/Kolkata'});
const day=t=>ist(t,{weekday:'short',day:'numeric',month:'short'});
const time=t=>ist(t,{hour:'numeric',minute:'2-digit'});
const visibleAudio=f=>f.language+(f.more?' +'+f.more:'');
const meta=f=>[f.rating,visibleAudio(f)].filter(Boolean).join(' · ');
const price=n=>n==null?'Check price':'₹'+n.toLocaleString('en-IN',{maximumFractionDigits:2});
function read(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}}
function save(key,value){try{localStorage.setItem(key,JSON.stringify(value))}catch{/* optional on this device */}}

export function listingsUI({office,el,api,node,button,login}){
  document.body.classList.add('publicListings');
  for(const slot of document.querySelectorAll('[data-icon]'))slot.replaceWith(icon(slot.dataset.icon));
  const search=el('filterFilms'),city=el('location'),language=el('language'),rating=el('genre');
  const box=el('box'),panel=el('screen'),lineup=el('lineup'),only=el('onlySaved');
  const hero=el('spotlight'),guide=el('guidePanel'),answer=el('answer'),question=el('question');
  let cities={},data,slide=0,watchOnly=false,loadId=0,detailId=0,guideId=0,expireDetail,expireGuide,expireList;
  const saved=new Set([].concat(read('triploom:live:saved',[])));
  const watch=f=>saved.has(f.id);
  let previous,once,thread=crypto.randomUUID(),historyTurns=[];
  function clearChat(){
    previous=once=undefined;thread=crypto.randomUUID();historyTurns=[];
    question.value='';answer.replaceChildren();guide.querySelector('h3').textContent='What are you in the mood for?';
    suggest(['Recommend a movie','Now showing']);
  }
  const pages=moviePages({el,node,button,api,login,show,office,city,films:()=>data?.films||[],ask:film=>{
    clearChat();previous=film.id;
    question.value='Story and cast of '+film.title;toggle(true);el('findFilm').requestSubmit();
  }});
  const seatName=n=>String.fromCharCode(65+Math.floor((n-1)/6))+((n-1)%6+1);
  const disclosure=office?'Razorpay test mode · Simulated seats · No admission':'Test booking · No real admission or charge';
  function stage(title){
    clearTimeout(expireDetail);
    const id=++detailId;
    el('boxTitle').textContent=title;
    el('boxError').textContent='';
    panel.replaceChildren(node('p','Checking your reservation…'));
    if(!box.open)box.showModal();
    box.scrollTop=0;
    return id;
  }
  async function action(btn,route,payload,done){
    if(panel.inert)return;
    const id=detailId;
    panel.inert=true;
    btn.disabled=true;
    try{
      const result=await api('/api/studio/'+route,payload);
      if(id===detailId&&box.open)done(result);
    }catch(err){
      if(id===detailId)el('boxError').textContent=err.message;
    }finally{panel.inert=false;btn.disabled=false}
  }
  const openTicket=id=>location.assign('/tickets/'+id);
  async function pay(t,btn,whatsapp){
    panel.inert=true;
    btn.textContent='Waiting for payment confirmation…';
    btn.disabled=true;
    el('boxError').textContent='';
    try{
      const result=await testCheckout({api,dialog:box,id:t.id,kind:'cinema',whatsapp});
      if(result.state==='paid')return openTicket(t.id);
      await tickets();
      el('boxError').textContent=paymentState[result.state];
    }catch(err){
      if(!box.open)box.showModal();
      el('boxError').textContent=err.message;
    }finally{
      panel.inert=false;btn.disabled=false;
      btn.textContent='Pay with Razorpay · Test · '+price(t.paise/100);
    }
  }
  function ticket(t){
    const card=node('section','','studioTicket');
    card.append(node('small',disclosure),node('h3',t.title),node('p',t.venue),
      node('p',day(t.starts)+' · '+time(t.starts)+' IST · Seat '+Array.from({length:t.seat_count||1},(_,i)=>seatName(t.seat+i)).join(', ')),
      node('b',price(t.paise/100)+' · '+(t.confirmed?'Test payment confirmed':'Held until '+time(t.expires)+' IST')));
    if(t.confirmed)card.append(office?button('View ticket',()=>openTicket(t.id),'primary'):node('small','Test receipt · '+t.id));
    else {
      const opt=node('input','');
      opt.type='checkbox';
      if(office){
        card.append(node('small','We’ll email your PDF ticket to your verified inbox after payment.'));
        if(t.whatsapp){
          const label=node('label','','sendWhatsApp');
          label.append(opt,'Also send this PDF by WhatsApp to '+t.whatsapp);
          card.append(label);
        }
      }
      const confirm=office?button('Pay with Razorpay · Test · '+price(t.paise/100),()=>pay(t,confirm,opt.checked),'primary'):button('Confirm test payment · '+price(t.paise/100),()=>action(confirm,'confirm',{id:t.id},receipt),'primary');
      const release=button('Release seat',()=>action(release,'release',{id:t.id},tickets),'outline');
      card.append(confirm,release);
    }
    return card;
  }
  function receipt(t){
    stage(t.confirmed?'Test receipt':'Review seat');
    panel.replaceChildren(ticket(t),button('My test bookings',tickets,'outline'));
  }
  async function tickets(){
    const id=stage('My test bookings');
    try{
      const {tickets:records}=await api('/api/studio/tickets');
      if(id!==detailId)return;
      panel.replaceChildren(...records.map(ticket));
      if(office){
        const {orders}=await api('/api/checkout/history');
        if(id!==detailId)return;
        const history=node('details','','paymentHistory');
        history.append(node('summary','Test payment history'));
        if(orders.length)panel.append(history);
        history.open=orders.some(o=>o.state==='review'||(o.state==='pending'&&!records.some(t=>t.id===o.id)));
        for(const order of orders){
          const card=node('section','','studioTicket');
          card.append(node('b',order.description+' · '+price(order.paise/100)),node('p',paymentState[order.state]),node('small','Order · '+order.id));
          const check=button('Check status',async()=>{
            check.disabled=true;
            try{
              const result=await api('/api/checkout/'+order.id+'/check',{});
              if(id!==detailId)return;
              if(order.kind==='cinema'&&result.state==='paid')return openTicket(order.id);
              await tickets();
              el('boxError').textContent=paymentState[result.state];
            }
            catch(err){el('boxError').textContent=err.message}
            finally{check.disabled=false}
          },'outline');
          card.append(check);history.append(card);
        }
      }
      if(!records.length)panel.append(node('p','No active holds or test receipts yet.'));
    }catch(err){if(id===detailId)panel.textContent=err.message}
  }
  async function seats(film,s,proposal=[]){
    const id=stage('Choose test seats');
    const payload={city:city.value,id:film.id,key:s.key,quotedPaise:Math.round(s.price*100)};
    try{
      const {taken}=await api('/api/studio/seats',payload);
      if(id!==detailId)return;
      const grid=node('div','','seats cinemaSeats');
      const counts=node('div','','seatCount'),hint=node('p','','providerNote');
      let count=proposal.length||1;
      const submit=button('',()=>action(submit,'seats',{...payload,seat:proposal[0],count},receipt),'primary');
      function render(){
        counts.replaceChildren(node('b','Seats '));grid.replaceChildren();
        for(let n=1;n<=6;n++){
          const choice=button(String(n),()=>{count=n;proposal=[];render()},n===count?'lit':'');
          choice.setAttribute('aria-pressed',String(count===n));counts.append(choice);
        }
        const range=n=>Array.from({length:count},(_,i)=>n+i);
        const available=n=>(n-1)%6+count<=6&&range(n).every(k=>!taken.includes(k));
        if(proposal.length&&!available(proposal[0]))proposal=[];
        for(let n=1;n<=36;n++){
          const btn=button(seatName(n),()=>{
            if(count===1&&!proposal.length)return action(btn,'seats',{...payload,seat:n,count},receipt);
            proposal=range(n);render();
          },taken.includes(n)?'taken':proposal.includes(n)?'proposed':'');
          btn.disabled=!available(n);
          grid.append(btn);
        }
        hint.textContent=(count===1?'Choose a seat':'Choose the first seat for a group of '+count)+'. Simulated inventory · Hold for up to five minutes.';
        submit.hidden=!proposal.length;
        submit.textContent='Hold '+proposal.map(seatName).join(', ')+' · '+price(s.price*count);
      }
      render();
      panel.replaceChildren(node('small',disclosure),node('h2',film.title),
        node('p',s.venue),node('p',day(s.starts)+' · '+time(s.starts)+' IST · '+price(s.price)),
        hint,counts,
        node('div','SCREEN','studioScreen'),grid,submit,button('Refresh seats',()=>seats(film,s),'outline'),
        button('Back to showtimes',()=>show(film),'outline'));
    }catch(err){if(id===detailId)panel.replaceChildren(node('p',err.message),button('Showtimes',()=>show(film),'outline'))}
  }
  const poster=(film,eager=true)=>{
    const img=new Image();
    img.alt='';img.referrerPolicy='no-referrer';img.loading=eager?'eager':'lazy';
    img.onerror=()=>{img.parentElement?.classList.add('noArt');img.remove()};
    if(film.poster)img.src=film.poster;else img.hidden=true;
    return img;
  };
  const filmCard=(film,index)=>{
    const wrap=node('div','','movie'),card=button('',()=>pages.open(film),'posterCard');
    const art=node('span','','poster');
    if(!film.poster)art.classList.add('noArt');
    art.setAttribute('aria-hidden','true');art.append(node('b',film.title),poster(film,index<6));
    const slot=node('span','Details & showtimes','slot');slot.append(icon('right'));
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
      const card=button('',()=>pages.open(f),'liveCover');
      card.setAttribute('aria-label','View '+f.title);
      card.append(node('b',f.title),poster(f));
      gallery.append(card);
    }
    el('featureArt').removeAttribute('aria-hidden');
    el('featureArt').replaceChildren(poster(current),gallery);
    const badge=node('div','In cinemas · '+cities[data.city],'featureTag');badge.prepend(icon('film'));
    const details=node('div','','filmMeta');
    for(const label of [current.rating,visibleAudio(current)].filter(Boolean))details.append(node('span',label));
    const actions=node('div','','actions'),book=button('Showtimes',()=>show(current),'primary');
    book.prepend(icon('ticket'));
    actions.append(book,button('Movie details',()=>pages.open(current),'secondary'));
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
  el('switchFeed').href='/?mode=practice';el('switchFeed').textContent='Booking lab →';el('switchFeed').hidden=office;
  el('tickets').hidden=false;
  el('tickets').onclick=()=>login(tickets);
  if(office){
    el('tickets').title='My bookings';
    el('tickets').setAttribute('aria-label','My bookings');
    if(location.hash==='#bookings')login(tickets);
  }
  el('sources').textContent=office?'Listings and artwork via District. Triploom uses a separate simulated seat map with Razorpay test checkout. No real charges or tickets.':'Listings and artwork via District. Seat maps and checkout are Triploom simulations. No real tickets or charges.';
  el('guidePrivacy').textContent='Local AI · Seat suggestions require your confirmation. Prices are per seat unless shown as a group total.';
  async function load(){
    const id=++loadId;clearChat();guide.querySelector('h3').textContent='What are you in the mood for?';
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
        const preferred=location.hash.startsWith('#film/')?location.hash.split('/')[1]:read('triploom:live:city','chennai');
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
        el('feedLabel').replaceChildren(office?'Razorpay test · No admission':'District',
          ' · '+(Date.now()>=Date.parse(data.expiresAt)?'Refresh listings':'Checked '+time(data.fetchedAt)+' IST'));
      };
      stamp();expireList=setTimeout(stamp,Math.max(0,Date.parse(data.expiresAt)-Date.now()+50));
      el('guidePlace').textContent=cities[city.value]+' · District listings';
      question.placeholder='Try “'+data.films[0].title+' after 6 pm”';
      const prompts=['Recommend a movie',data.films[0].title+' after 6 pm','Story of '+data.films[0].title];
      suggest(prompts);
      el('askGuide').disabled=false;
      for(const ctl of [language,rating,only])ctl.disabled=false;
      lineup.dataset.city=data.city;slide=0;draw();pages.route();
    }catch{
      if(id!==loadId)return;
      el('feedLabel').textContent='Live source unavailable';
      el('movieCount').textContent='–';
      el('nowShowing').textContent='Now showing';
      const empty=node('div','','empty');
      empty.append(node('h3','Couldn’t verify the film list'),node('p','Try another city or refresh in a minute.'),
        button('Retry',()=>load(),'outline'));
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
    const note=node('p','Select a priced show for a simulated seat map and test checkout. No real admission or charge.','providerNote');
    const source=node('div','','sourceBar');
    source.append(node('small','Checked '+time(fetchedAt)+' IST'));
    panel.replaceChildren(top,source);
    if(data.synopsis||data.cast.length){
      const info=node('details','','filmFacts');
      info.append(node('summary','Story & cast'),node('p',data.synopsis),node('p',data.cast.join(' · ')),node('small',data.directors.length?'Directed by '+data.directors.join(', '):''));
      panel.append(info);
    }
    const refresh=button('Refresh showtimes',()=>show(film),'outline');
    function stale(){
      toolbar.hidden=true;
      days.replaceChildren();
      venues.replaceChildren(node('p','Refresh to check current availability.'),refresh);
    }
    if(!sessions.length){
      panel.append(node('p','No upcoming shows were published for this version. Try another film.'),refresh);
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
      if(!groups.size)venues.append(node('p','No matching shows. Change the filters or refresh later.'));
      const sorted=[...groups].sort(([a],[b])=>Number(b===preferred?.venue)-Number(a===preferred?.venue));
      for(const [name,shows] of sorted){
        const row=node('section','','venue'),slots=node('div','','timesLive');
        row.append(node('h3',name),slots);
        for(const s of shows){
          const sold=s.status==='Sold out'||!s.price;
          const btn=sold?node('span','','sold'):node('button','','showLink');
          const extra=[s.format,price(s.price),s.status==='Listed'?'':s.status].filter(Boolean);
          btn.replaceChildren(node('b',time(s.starts)),node('small',extra.join(' · ')));
          if(s.starts===preferred?.starts&&s.venue===preferred.venue)btn.classList.add('highlight');
          if(!sold){
            btn.setAttribute('aria-label',name+' · '+time(s.starts)+' · '+extra.join(' · ')+' · Choose test seats');
            btn.onclick=e=>{if(Date.now()>=Math.min(Date.parse(expiresAt),Date.parse(s.starts))){e.preventDefault();stale();return}login(()=>seats(film,s));};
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
    panel.replaceChildren(node('p','Checking '+film.title+' on District…'));
    if(!box.open)box.showModal();
    box.scrollTop=0;
    try{
      const result=await api('/api/live/shows?'+new URLSearchParams({city:city.value,id:film.id}));
      if(id===detailId&&box.open)schedule(result,film,preferred);
    }catch(err){
      if(id===detailId)panel.replaceChildren(node('p',err.message),button('Retry',()=>show(film),'outline'));
    }
  }
  el('closeBox').onclick=()=>box.close();
  box.onclose=()=>{detailId++;clearTimeout(expireDetail)};
  function agentReply(result,asked){
    const {film,choices=[]}=result;
    answer.replaceChildren();
    if(historyTurns.length){
      const history=node('details','','conversation');
      history.append(node('summary','Earlier in this conversation'));
      for(const pair of historyTurns)history.append(node('b',pair.question),node('p',pair.answer));
      answer.append(history);
    }
    historyTurns.push({question:asked,answer:result.answer});
    if(historyTurns.length>6)historyTurns.shift();
    if(film)answer.append(node('b',film.title));
    answer.append(node('p',result.answer,'filmReply'));
    if(result.languageNote)answer.append(node('small',result.languageNote));
    if(result.locate){
      const locate=button('Use my approximate location once',()=>{
        if(!navigator.geolocation){locate.textContent='Location unavailable';return}
        locate.disabled=true;
        navigator.geolocation.getCurrentPosition(({coords})=>{
          if(!locate.isConnected||guide.hidden)return;
          once=[coords.latitude,coords.longitude].map(n=>Math.round(n*100)/100);
          question.value=asked;el('findFilm').requestSubmit();
        },()=>{locate.textContent='Location unavailable. Try Cheapest.'},{timeout:9000});
      });
      answer.append(locate);
    }
    if(film){
      previous=film.id;
      answer.append(button(result.play?'Watch trailer →':'Movie details & reviews →',()=>pages.open(film,result.play)));
    }
    for(const choice of choices){
      const movie=data?.films.find(f=>f.id===choice.id);
      if(!movie)continue;
      const c=button('',()=>{
        toggle(false);
        if(Date.now()>=Math.min(Date.parse(choice.expires),Date.parse(choice.starts)))return show(movie);
        seats(movie,choice,choice.seats);
      },'showChoice');
      c.append(node('b',choice.title+' · '+price(choice.price*choice.seats.length)+(choice.seats.length>1?' total':'')),
        node('small',choice.venue+(choice.km!=null?' · ~'+choice.km+' km':'')),
        node('small',day(choice.starts)+' · '+time(choice.starts)+' IST'),
        node('strong','Review '+choice.seats.map(seatName).join(', ')+' →'));
      answer.append(c);
    }
    if(result.more)answer.append(button('Check more movies',()=>{
      question.value='Check more movies';el('findFilm').requestSubmit();
    }));
    if(result.tool){
      const source=[result.mode==='qwen'?(result.adjusted?'Qwen + rules':'Qwen'):'Rules',result.retrieval==='pgvector'?'Semantic search':'Listings',...(result.sources||[]),
        result.memory?'30 min memory':'Memory offline'].join(' · ');
      answer.append(node('small',source,'receiptSource'));
    }
    suggest(['Cheapest','Nearest','Story, no spoilers','Two adjacent seats','New search']);
    el('suggestions').scrollLeft=0;guide.scrollTop=answer.scrollTop=0;
  }
  function suggest(prompts){
    el('suggestions').replaceChildren(...prompts.map(p=>button(p,()=>{if(p==='New search')return clearChat();question.value=p;el('findFilm').requestSubmit()})));
  }
  function toggle(active){
    guide.hidden=!active;el('askGuide').setAttribute('aria-expanded',String(active));
    if(active)question.focus({preventScroll:true});
  }
  el('askGuide').onclick=()=>toggle(guide.hidden);
  el('hideGuide').onclick=()=>toggle(false);
  el('travel').addEventListener('click',()=>toggle(false));
  el('cinema').addEventListener('signedout',()=>{toggle(false);clearChat();guide.querySelector('h3').textContent='What are you in the mood for?';suggest(['Recommend a movie','Now showing']);question.placeholder='Ask about movies';guideId++;clearTimeout(expireGuide);answer.replaceChildren();question.value=''});
  document.addEventListener('keydown',e=>{
    if(el('cinema').hidden||box.open||el('modal').open)return;
    if(e.key==='Escape')toggle(false);
    if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!/INPUT|SELECT/.test(e.target.tagName)){e.preventDefault();search.focus()}
  });
  el('findFilm').onsubmit=e=>{
    e.preventDefault();
    login(async()=>{
      const id=++guideId;
      const asked=question.value;
      clearTimeout(expireGuide);
      el('findFilm').inert=el('suggestions').inert=true;
      answer.textContent='Checking the listed films and screening times…';
      try{
        const location=once;once=undefined;
        const result=await api('/api/live/ask',{question:asked,city:city.value,previous,thread,location});
        if(id!==guideId)return;
        question.value='';
        guide.querySelector('h3').textContent=asked;
        if(result.agent){agentReply(result,asked);return}
        if(result.film){
          previous=result.film.id;
          question.placeholder='Ask about '+result.film.title+'…';
          suggest(['Story','Cast & director','Runtime','Cheapest show']);
        }
        if(!result.match){
          answer.replaceChildren();
          if(result.film)answer.append(node('b',result.film.title),node('small',result.mode==='summary'?' · AI interpretation':' · Listing details'));
          answer.append(node('p',result.answer,'filmReply'));
          if(result.evidence){
            const source=node('details','');
            source.append(node('summary','Check listing facts'),node('p',result.evidence,'filmReply'));
            answer.append(source);
          }
          if(result.film){
            answer.append(button('View showtimes →',()=>show(result.film)));
            question.placeholder='Ask about '+result.film.title+'…';
          }
          return;
        }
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
