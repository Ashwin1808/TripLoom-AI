export function cinemaUI({el,api,node,cap,button,login}){
  const location=el('location'),date=el('showDate'),box=el('box'),panel=el('screen'),lineup=el('lineup');
  const question=el('question'),answer=el('answer'),error=el('boxError');
  let feed,gen=0,version=0,interval,language='',busy=false;
  const price=show=>'₹'+show.paise/100;
  const when=(show,short=false)=>new Date(show.starts).toLocaleString('en-IN',{
    timeZone:feed.cities[show.city],...(!short&&{day:'numeric',month:'short'}),hour:'numeric',minute:'2-digit'});
  const seat=n=>String.fromCharCode(65+Math.floor((n-1)/6))+(1+(n-1)%6);
  const link=(text,href)=>{
    const a=node('a',text);
    a.target='_blank';a.rel='noopener noreferrer';a.href=href;
    return a;
  };
  const filters=()=>({city:location.value,day:date.value});
  function draw(){
    const rows=feed.shows.filter(s=>(!language||language===s.language)&&
      [s.title,s.genre,s.language].join(' ').toLowerCase().includes(el('filterFilms').value.trim().toLowerCase()));
    lineup.replaceChildren();
    if(!rows.length) lineup.append(node('p','No screenings match. Choose another date or clear the filters.'));
    for(const s of rows){
      const card=button('',()=>open(s),'posterCard');
      const poster=node('span','','poster '+s.qid);
      poster.append(node('small','T L　/　'+s.year),node('i',''),node('b',s.title));
      const title=node('span','','posterTitle');
      title.append(node('b',when(s,true)),node('strong',price(s)));
      card.append(poster,title,node('span',s.language+' · '+s.genre+' · '+s.minutes+' min','metadata'),
        node('span',s.available?'Choose seats　→':'Sold out','buy'));
      lineup.append(card);
    }
  }
  async function load(reset=true){
    const v=++gen;
    if(reset){
      answer.replaceChildren();
      el('filterFilms').value='';language='';
    }
    try{
      const data=await api('/api/cinema?'+new URLSearchParams(filters()));
      if(v!==gen)return;
      feed=data;
      location.replaceChildren(...Object.keys(feed.cities).sort().map(c=>new Option(cap(c),c)));
      location.value=feed.city;
      const today=new Date(feed.now).toLocaleDateString('sv-SE',{timeZone:feed.cities[feed.city]});
      date.replaceChildren(...Array.from({length:8},(_,i)=>{
        const d=new Date(today+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+i);
        return new Option((['Today','Tomorrow'][i]||d.toLocaleDateString('en-IN',{weekday:'short',timeZone:'UTC'}))+' · '+d.toLocaleDateString('en-IN',{day:'numeric',month:'short',timeZone:'UTC'}),String(i));
      }));
      date.value=feed.day;
      el('nowShowing').textContent='Films in '+cap(feed.city);
      const tags=el('filters');
      tags.replaceChildren();
      for(const tag of ['',...new Set(feed.shows.map(s=>s.language))]){
        const b=button(tag||'All languages',()=>{
          language=tag;
          for(const n of tags.children)n.setAttribute('aria-pressed',String(n===b));
          draw();
        });
        b.setAttribute('aria-pressed',String(tag===language));
        tags.append(b);
      }
      draw();
    }catch{lineup.replaceChildren(button('Could not load screenings. Try again',()=>load()));}
  }
  location.onchange=date.onchange=()=>load();
  el('filterFilms').oninput=()=>{if(feed)draw()};
  for(const [label,text] of [['Under ₹200','What is the cheapest film under ₹200?'],['Sci-fi','Recommend a sci-fi movie'],['Quick watch','Find the shortest film']]){
    el('suggestions').append(button(label,()=>{question.value=text;el('findFilm').requestSubmit()}));
  }
  el('findFilm').onsubmit=e=>{
    e.preventDefault();
    login(async()=>{
      const v=gen;
      el('findFilm').inert=el('suggestions').inert=true;
      answer.textContent='Checking films and available seats…';
      try{
        const data=await api('/api/cinema/ask',{...filters(),question:question.value});
        if(v!==gen)return;
        answer.textContent=(data.mode==='model'?'AI pick · ':data.mode==='catalog'?'Catalog match · ':'')+data.answer;
        if(data.show) answer.append(button('View '+when(data.show,true)+' seats →',()=>open(data.show)));
      }catch(err){if(v===gen)answer.textContent=err.message}
      finally{el('findFilm').inert=el('suggestions').inert=false}
    });
  };
  function start(){
    clearInterval(interval);error.textContent='';
    panel.textContent='Checking seats…';
    if(!box.open)box.showModal();
    return ++version;
  }
  async function open(show,receipt=null){
    const v=start();
    try{
      const {walks:[s],now,provider}=await api('/api/walks?show='+show.id);
      if(v!==version||!box.open)return;
      if(!s)throw Error('This screening has ended.');
      const b=s.mine,delta=Date.parse(now)-Date.now();
      panel.replaceChildren(node('h2',s.title),node('p',cap(s.city)+' · Screen '+s.auditorium+' · '+when(s)+' local'),
        node('small',price(s)+' per ticket · Practice screening · '),
        link('Film facts','https://www.wikidata.org/wiki/'+s.film));
      if(b?.state==='confirmed'){
        panel.append(node('div','Confirmed · Seat '+seat(b.seat),'pass'),node('p','Reference '+b.id.slice(0,8).toUpperCase()+' · Test payment received'));
        return;
      }
      panel.append(node('div','S C R E E N','screenMark'));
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
      panel.append(grid);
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
    const v=start();
    try{
      const items=await api('/api/tickets');
      if(v!==version)return;
      panel.replaceChildren(node('h2','My tickets'));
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
  load();
}
