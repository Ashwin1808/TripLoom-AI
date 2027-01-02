// The gallery only changes presentation. Prices and screening IDs come from PostgreSQL.
const icons={
  ticket:'M4 5h16a1 1 0 0 1 1 1v3a3 3 0 0 0 0 6v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a3 3 0 0 0 0-6V6a1 1 0 0 1 1-1ZM15 5v2m0 4v2m0 4v2',
  search:'M20.5 20.5 16 16M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0',
  pin:'M20 10c0 5.5-8 12-8 12S4 15.5 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  down:'m6 9 6 6 6-6',left:'m15 6-6 6 6 6',right:'m9 6 6 6-6 6',
  close:'M6 6l12 12M6 18 18 6',arrow:'M4 12h16m-7-7 7 7-7 7',
  bookmark:'M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1Z',
  calendar:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3 10h18M8 3v4m8-4v4',
  person:'M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  spark:'M10 3Q10 12 1 13Q10 14 10 23Q11 14 19 13Q11 12 10 3ZM19 1v7M15.5 4.5h7',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.4',
  check:'m5 12 4 4 10-10',film:'M3 4h18v16H3ZM7 4v16M17 4v16M3 9h4m10 0h4M3 15h4m10 0h4M7 12h10',
  star:'M12 2.3l3.1 6.2 6.9 1-5 4.9 1.2 6.9-6.2-3.2-6.2 3.2L7 14.4 2 9.5l6.9-1Z'
};
export function icon(name){
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  svg.classList.add('icon',name==='search'?'magnifier':name);path.setAttribute('d',icons[name]);svg.append(path);
  return svg;
}
const features={
  Q13417189:'A pilot leaves his family behind to lead a mission through a wormhole in search of a new home for humanity.',
  Q109228991:'Paul Atreides joins Chani and the Fremen in a fight for the future of Arrakis, caught between revenge and a destiny he fears.',
  Q60424165:'Two men become friends in 1920s Delhi, unaware that their secret missions will put them on opposing sides.',
  Q20856802:'A jazz pianist and an aspiring actor fall in love in Los Angeles as their ambitions start pulling them in different directions.'
};
const order=['Q109228991','Q25188','Q60424165','Q21697406','Q114322727','Q20856802','Q13417189','Q155653','Q102147287','Q3521099','Q229633','Q13423399','Q196602','Q15401703','Q13897247','Q843949'];
const duration=m=>Math.floor(m/60)+'h '+(m%60?m%60+'m':'');
export function cinemaUI({el,api,node,cap,button,login}){
  for(const slot of document.querySelectorAll('[data-icon]')) slot.replaceWith(icon(slot.dataset.icon));
  el('feedLabel').textContent='Booking lab · Simulated screenings, seats and payments';
  el('switchFeed').hidden=false;
  const location=el('location'),date=el('showDate'),box=el('box'),panel=el('screen'),lineup=el('lineup');
  const question=el('question'),answer=el('answer'),error=el('boxError'),search=el('filterFilms');
  const language=el('language'),genre=el('genre'),onlySaved=el('onlySaved'),spotlight=el('spotlight');
  let feed,gen=0,guideRequest=0,version=0,interval,busy=false,feature=0,watchOnly=false;
  const read=(key,otherwise)=>{try{return JSON.parse(localStorage.getItem(key))??otherwise}catch{return otherwise}};
  const store=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value))}catch{/* Private mode retains the page state. */}};
  const saved=new Set([].concat(read('triploom:watchlist',[])));
  const price=show=>'₹'+show.paise/100;
  const when=(show,short=false)=>new Date(show.starts).toLocaleString('en-IN',{
    timeZone:feed?.cities[show.city],...(!short&&{day:'numeric',month:'short'}),hour:'numeric',minute:'2-digit'});
  const seat=n=>String.fromCharCode(65+Math.floor((n-1)/6))+(1+(n-1)%6);
  const link=(text,href)=>{
    const a=node('a',text);
    a.target='_blank';a.rel='noopener noreferrer';a.href=href;
    return a;
  };
  const filters=()=>({city:location.value,day:date.value});
  function image(s,wide=false,priority=false){
    const img=new Image();img.alt='';
    img.loading=priority?'eager':'lazy';img.decoding='async';
    if(priority)img.fetchPriority='high';
    img.onerror=()=>{img.parentElement?.classList.add('noArt');img.remove()};
    img.src='/art/'+s.qid+(wide?'-wide':'');
    return img;
  }
  function bookmark(s){
    const btn=button('',()=>{
      if(saved.has(s.qid))saved.delete(s.qid);else saved.add(s.qid);
      store('triploom:watchlist',[...saved]);
      if(watchOnly)draw();else update();
    },'saveMovie');
    function update(){
      const active=saved.has(s.qid);
      btn.setAttribute('aria-pressed',String(active));
      btn.title=(active?'Remove from watchlist · ':'Add to watchlist · ')+s.title;
      btn.setAttribute('aria-label',btn.title);
    }
    btn.append(icon('bookmark'));update();return btn;
  }
  const slides=()=>Object.keys(features).map(q=>feed.shows.find(s=>s.qid===q)).filter(Boolean);
  function spotlightMovie(){
    const movies=slides();
    spotlight.hidden=!movies.length||!!search.value.trim()||watchOnly;
    if(spotlight.hidden)return;
    feature=(feature+movies.length)%movies.length;
    const s=movies[feature],content=el('featureContent'),dots=el('dots');
    if(el('featureArt').dataset.film!==s.qid){
      el('featureArt').classList.remove('noArt');
      el('featureArt').replaceChildren(image(s,true,true));el('featureArt').dataset.film=s.qid;
    }
    const badge=node('div','Featured movie','featureTag');badge.prepend(icon('star'));
    const meta=node('div','','filmMeta');
    for(const label of [s.year,duration(s.minutes),s.genre,s.language])meta.append(node('span',label));
    const actions=node('div','','actions');
    const book=button(s.available?'Book tickets':'Sold out',()=>open(s),'primary');book.prepend(icon('ticket'));book.disabled=!s.available;
    const details=button('Details',()=>detailsFor(s),'secondary');details.prepend(icon('info'));
    actions.append(book,details);
    content.replaceChildren(badge,node('h1',s.title),meta,node('p',features[s.qid]),actions);
    dots.replaceChildren();
    movies.forEach((m,i)=>{
      const dot=button('',()=>{feature=i;spotlightMovie();dots.children[i].focus({preventScroll:true})});
      dot.setAttribute('aria-label','Show '+m.title);
      dot.setAttribute('aria-current',String(i===feature));
      dots.append(dot);
    });
    el('previousFilm').parentElement.hidden=movies.length<2;
  }
  function detailsFor(s){
    start('Movie details');
    const top=node('div','','filmDetail');
    const info=node('div','');
    info.append(node('h2',s.title),node('p',[s.year,duration(s.minutes),s.genre,s.language].join(' · ')),
      node('p',features[s.qid]),link('Film facts on Wikidata','https://www.wikidata.org/wiki/'+s.qid));
    top.append(image(s,false,true),info);
    const book=button('Book tickets · '+price(s),()=>open(s),'primary');
    book.disabled=!s.available;
    panel.replaceChildren(top,node('p',cap(s.city)+' · Screen '+s.auditorium+' · '+when(s)+' · '+s.available+' seats left'),book);
  }
  el('previousFilm').onclick=()=>{feature--;spotlightMovie()};
  el('nextFilm').onclick=()=>{feature++;spotlightMovie()};
  spotlight.addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();
    feature+=e.key==='ArrowLeft'?-1:1;
    spotlightMovie();
    el('dots').children[feature]?.focus({preventScroll:true});
  });
  let swipe;
  spotlight.ontouchstart=e=>{swipe=e.touches[0]};
  spotlight.ontouchend=e=>{
    const last=e.changedTouches[0];
    if(!swipe||Math.abs(last.clientX-swipe.clientX)<60||Math.abs(last.clientY-swipe.clientY)>40)return;
    feature+=last.clientX<swipe.clientX?1:-1;spotlightMovie();
  };
  function draw(){
    if(!feed)return;
    const term=search.value.trim().toLowerCase();
    el('clearTerm').hidden=!term;
    if(term)el('clearTerm').replaceChildren(search.value.trim(),icon('close'));
    const rows=feed.shows.filter(s=>(!language.value||language.value===s.language)&&(!genre.value||genre.value===s.genre)&&
      (!watchOnly||saved.has(s.qid))&&[s.title,s.genre,s.language].join(' ').toLowerCase().includes(term));
    rows.sort((a,b)=>order.indexOf(a.qid)-order.indexOf(b.qid));
    el('nowShowing').textContent=term?'Search results':watchOnly?'My watchlist':'Now showing';
    el('movieCount').textContent=rows.length;
    el('languageName').textContent=language.value||'Language';
    el('genreName').textContent=genre.value||'Genre';
    for(const ctl of [language,genre])ctl.parentElement.classList.toggle('filtered',!!ctl.value);
    onlySaved.setAttribute('aria-pressed',String(watchOnly));
    spotlightMovie();
    lineup.dataset.city=feed.city;
    lineup.replaceChildren();
    if(!rows.length){
      const empty=node('div','','empty');
      empty.append(icon(watchOnly?'bookmark':'film'),node('h3',watchOnly&&!saved.size?'Your watchlist is empty':'No screenings found'),
        node('p',watchOnly&&!saved.size?'Save movies with the bookmark on each poster.':'Try another title, date or filter.'),
        button('See all movies',()=>{reset();date.value='1';load()},'outline'));
      lineup.append(empty);
    }
    for(const [i,s] of rows.entries()){
      const wrap=node('div','','movie');
      const card=button('',()=>open(s),'posterCard');
      const poster=node('span','','poster');
      poster.setAttribute('aria-hidden','true');
      poster.dataset.year=s.year;
      poster.append(node('b',s.title),image(s,false,i<6));
      const title=node('strong',s.title,'movieTitle');
      const time=node('span','','slot');
      time.append(icon('clock'),node('span',when(s,true)),node('b',s.available?price(s):'Sold out'));
      card.append(poster,title,node('span',s.language+' · '+s.genre,'metadata'),time);
      wrap.append(card,bookmark(s));lineup.append(wrap);
    }
  }
  function reset(){
    search.value='';language.value='';genre.value='';watchOnly=false;
  }
  function selectOptions(input,rows,field,empty){
    const selected=input.value;
    input.replaceChildren(new Option(empty,''),...[...new Set(rows.map(s=>s[field]))].sort().map(x=>new Option(x,x)));
    input.value=selected; if(input.selectedIndex===-1)input.selectedIndex=0;
  }
  async function load(changed=false){
    const v=++gen;
    if(changed){guideRequest++;answer.replaceChildren();feature=0}
    const args=filters();
    lineup.setAttribute('aria-busy','true');
    lineup.inert=spotlight.inert=true;el('askGuide').disabled=true;
    try{
      const data=await api('/api/cinema?'+new URLSearchParams(args));
      if(v!==gen)return;
      feed=data;el('askGuide').disabled=false;
      location.replaceChildren(...Object.keys(feed.cities).sort().map(c=>new Option(cap(c),c)));
      location.value=feed.city;
      el('placeName').textContent=cap(feed.city);store('triploom:city',feed.city);
      const today=new Date(feed.now).toLocaleDateString('sv-SE',{timeZone:feed.cities[feed.city]});
      date.replaceChildren(...Array.from({length:8},(_,i)=>{
        const d=new Date(today+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+i);
        const name=['Today','Tomorrow'][i]||d.toLocaleDateString('en-GB',{weekday:'short',timeZone:'UTC'});
        return new Option(name+', '+d.toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'}),String(i));
      }));
      date.value=feed.day;
      el('dateName').textContent=date.selectedOptions[0].text;
      el('guidePlace').textContent=cap(feed.city)+' · '+date.selectedOptions[0].text;
      selectOptions(language,feed.shows,'language','All languages');selectOptions(genre,feed.shows,'genre','All genres');
      draw();
    }catch{
      if(v!==gen)return;
      spotlight.hidden=true;feed=null;guideRequest++;if(!el('guidePanel').hidden)setGuide(false);
      const retry=button('Load Ooty screenings',()=>{
        location.replaceChildren(new Option('Ooty','ooty'));date.value='1';load(true);
      },'outline');
      const empty=node('div','','empty');
      empty.append(node('h3','Unable to load screenings'),node('p','Check your connection and try again.'),retry);
      lineup.replaceChildren(empty);
    }finally{
      if(v===gen){lineup.setAttribute('aria-busy','false');lineup.inert=spotlight.inert=false}
    }
  }
  location.onchange=date.onchange=()=>load(true);
  search.oninput=language.onchange=genre.onchange=draw;
  el('clearTerm').onclick=()=>{search.value='';draw()};
  onlySaved.onclick=()=>{watchOnly=!watchOnly;draw()};
  el('movies').addEventListener('click',()=>{reset();draw()});
  el('home').addEventListener('click',()=>{reset();draw()});
  function setGuide(active){
    el('guidePanel').hidden=!active;
    el('askGuide').setAttribute('aria-expanded',String(active));
    if(active)question.focus({preventScroll:true});else el('askGuide').focus({preventScroll:true});
  }
  el('askGuide').onclick=()=>setGuide(el('guidePanel').hidden);
  el('hideGuide').onclick=()=>setGuide(false);
  el('travel').addEventListener('click',()=>{if(!el('guidePanel').hidden)setGuide(false)});
  el('cinema').addEventListener('signedout',()=>{
    guideRequest++;question.value='';answer.replaceChildren();
    el('guidePanel').hidden=true;el('askGuide').setAttribute('aria-expanded','false');
  });
  document.addEventListener('keydown',e=>{
    if(el('cinema').hidden||document.querySelector('dialog[open]'))return;
    if(e.key==='Escape'&&!el('guidePanel').hidden)setGuide(false);
    if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)){
      e.preventDefault();search.focus();
    }
  });
  for(const [label,text] of [['Under ₹200','What is the cheapest film under ₹200?'],['Sci-fi','Recommend a sci-fi movie'],['Quick watch','Find the shortest film']]){
    el('suggestions').append(button(label,()=>{question.value=text;el('findFilm').requestSubmit()}));
  }
  el('findFilm').onsubmit=e=>{
    e.preventDefault();
    login(async()=>{
      const v=++guideRequest;
      el('findFilm').inert=el('suggestions').inert=true;
      answer.textContent='Checking films and available seats…';
      try{
        const data=await api('/api/cinema/ask',{...filters(),question:question.value});
        if(v!==guideRequest)return;
        const show=data.show;
        if(!show){answer.textContent=data.answer;return}
        const result=node('div','','guideMatch'),info=node('div','');
        info.append(node('small',data.mode==='model'?'AI pick':'Catalog match'),node('b',show.title),
          node('p',[show.language,show.genre,duration(show.minutes)].join(' · ')),
          node('p',price(show)+' · '+show.available+' seats left'));
        result.append(image(show,false,true),info);
        answer.replaceChildren(result,button('View '+when(show,true)+' seats →',()=>open(show)));
      }catch(err){if(v===guideRequest)answer.textContent=err.message}
      finally{el('findFilm').inert=el('suggestions').inert=false}
    });
  };
  function start(title='Practice · Choose your seat'){
    el('boxTitle').textContent=title;
    clearInterval(interval);error.textContent='';
    panel.textContent='Checking seats…';
    if(!box.open)box.showModal();
    box.scrollTop=0;
    return ++version;
  }
  async function open(show,receipt=null){
    const v=start();
    try{
      const {walks:[s],now,provider}=await api('/api/walks?show='+show.id);
      if(v!==version||!box.open)return;
      if(!s)throw Error('This screening has ended.');
      const b=s.mine,delta=Date.parse(now)-Date.now();
      const top=node('div','','showHeader'),copy=node('div','');
      copy.append(node('h2',s.title),node('p',cap(s.city)+' · Screen '+s.auditorium+' · '+when(s)+' local'),
        node('small',price(s)+' per seat · Practice screening'));
      top.append(image({qid:s.film},false,true),copy);
      panel.replaceChildren(top);
      if(b?.state==='confirmed'){
        panel.append(node('div','Confirmed · Seat '+seat(b.seat),'pass'),node('p','Reference '+b.id.slice(0,8).toUpperCase()+' · Test payment received'));
        return;
      }
      panel.append(node('div','Screen','screenMark'));
      const grid=node('div','','seats cinemaSeats');
      for(let n=1;n<=s.capacity;n++){
        const taken=s.taken.includes(n);
        const item=button(seat(n),()=>{
          const key=crypto.randomUUID();
          if(!el('login').hidden){
            box.close();
            login(()=>open(show));
            return;
          }
          change('/api/walks/'+s.id+'/hold',{key,seat:n});
        },b?.seat===n?'mine':taken?'taken':'');
        item.disabled=!!b||taken;
        grid.append(item);
      }
      const legend=node('div','','seatKey');
      legend.append(node('span','Available'),node('span','Taken','taken'),node('span','Your seat','mine'));
      panel.append(grid,legend);
      async function change(path,body){
        if(busy)return;
        busy=true;panel.inert=true;
        try{
          const record=await api(path,body);
          if(v===version&&box.open)await open(show,record);
        }catch(e){
          if(v===version){
            await open(show);
            error.textContent=e.message;
          }
        }finally{busy=false;panel.inert=false}
      }
      if(!b){
        panel.append(node('p',(s.capacity-s.taken.length)+' seats left · Pick a seat for a two-minute hold.'));
      }else{
        const status=node('p','','walkStatus'),path='/api/bookings/'+b.id;
        panel.append(status);
        function tick(){
          const remaining=Math.max(0,Math.ceil((Date.parse(b.expires)-Date.now()-delta)/1000));
          status.textContent='Seat '+seat(b.seat)+' held · '+Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0');
          if(!remaining&&!busy)open(show);
        }
        interval=setInterval(tick,1000);tick();
        if(provider==='sandbox'){
          panel.append(button('Pay '+price(s)+' · Sandbox',()=>change(path+'/pay',{simulate:true}),'primary'));
        }else{
          if(receipt?.checkout_url)panel.append(link('Open Razorpay test checkout ↗',receipt.checkout_url));
          panel.append(button(receipt?.checkout_url?'Check payment':'Razorpay test · '+price(s),()=>change(path+'/pay',{}),'primary'));
        }
        panel.append(button('Release seat',()=>change(path+'/cancel',{}),'danger'));
      }
      panel.append(button('Refresh seats',()=>open(show),'back'));
    }catch(e){if(v===version){panel.replaceChildren();error.textContent=e.message}}
  }
  el('closeBox').onclick=()=>box.close();
  box.onclose=()=>{version++;clearInterval(interval);load(false)};
  async function tickets(){
    const v=start('My practice tickets');
    try{
      const items=await api('/api/tickets');
      if(v!==version)return;
      panel.replaceChildren();
      if(!items.length)panel.append(node('p','Your active holds and tickets will appear here.'));
      for(const s of items){
        const row=node('div','','ticketRow');
        row.append(node('b',s.title+' · '+seat(s.seat)),node('p',cap(s.city)+' · '+when(s)+' · '+price(s)),
          node('small',s.state+' · '+(s.status||'awaiting checkout')+' · '+s.id.slice(0,8).toUpperCase()));
        if(['pending','creating'].includes(s.status)){
          row.append(button('Recheck payment',async()=>{
            try{await api('/api/bookings/'+s.id+'/pay',{});await tickets()}catch(e){error.textContent=e.message}
          },'outline'));
        }
        if(s.status==='review')row.append(node('p','Late test payment. No seat issued. Review with the test provider.'));
        else if(new Date(s.starts)>new Date())row.append(button('View seat →',()=>open({id:s.departure}),'back'));
        panel.append(row);
      }
    }catch(e){panel.replaceChildren();error.textContent=e.message}
  }
  el('tickets').onclick=()=>login(tickets);
  const lastCity=read('triploom:city','ooty');
  if(typeof lastCity==='string'&&/^[a-z]+$/.test(lastCity))location.replaceChildren(new Option(cap(lastCity),lastCity));
  load();
}
