import {icon} from './boxoffice.mjs';

// Movie pages keep checkout, the film assistant and the sign-in session in this tab.
export function moviePages({el,node,button,api,login,show,ask,films,city,office}){
  const cinema=el('cinema'),page=node('section','','moviePage');
  page.hidden=true;
  cinema.prepend(page);
  let revision=0;
  const image=(url,alt='')=>{
    const img=new Image();
    img.alt=alt;img.referrerPolicy='no-referrer';
    img.onerror=()=>img.remove();
    img.src=url;
    return img;
  };
  function close(){
    revision++;
    cinema.classList.remove('reading');
    page.hidden=true;
    page.replaceChildren();
    document.title='Triploom · Movies';
    if(location.hash.startsWith('#film/'))history.replaceState(null,'',location.pathname);
  }
  for(const key of ['home','movies','travel','location','filterFilms'])
    el(key).addEventListener(key==='location'?'change':key==='filterFilms'?'input':'click',close);
  function route(){
    const [,cityKey,id]=location.hash.split('/');
    if(!location.hash.startsWith('#film/')){close();return}
    const f=films().find(f=>f.id===id);
    if(f&&cityKey===city.value)open(f,false,false);
  }
  window.addEventListener('popstate',route);
  cinema.addEventListener('signedout',close);

  function credits(parent,title,people){
    if(!people.length)return;
    const rail=node('div','','people');
    parent.append(node('h2',title),rail);
    for(const p of people){
      const item=node('div',''),portrait=node('div',p.name.split(/\s+/).slice(0,2).map(w=>w[0]).join(''),'face');
      if(p.photo)portrait.append(image(p.photo));
      item.append(portrait,node('b',p.name),node('small',p.role||'Cast'));
      rail.append(item);
    }
  }

  async function open(film,play=false,push=true){
    const id=++revision,cityKey=city.value;
    const hash='#film/'+cityKey+'/'+film.id;
    if(push&&location.hash!==hash)history.pushState(null,'',hash);
    cinema.classList.add('reading');
    page.hidden=false;
    el('guidePanel').hidden=true;
    el('askGuide').setAttribute('aria-expanded','false');
    document.title=film.title+' · Triploom';
    const back=button('All movies',()=>{close();scrollTo(0,0)},'crumb');
    back.prepend(icon('left'));
    const hero=node('div','','filmBanner'),cover=node('div',film.title,'filmCover'),copy=node('div','','filmCopy');
    if(film.poster)cover.append(image(film.poster));
    const heading=node('h1',film.title),meta=node('p',[film.rating,film.language].filter(Boolean).join('  ·  '));
    const links=node('div','','filmButtons'),scores=node('div','','filmScores'),community=button('Audience reviews',()=>ratings.scrollIntoView());
    const book=button('Choose showtime',()=>show(film),'primary');
    book.prepend(icon('ticket'));
    const ai=button('Ask about this film',()=>ask(film),'outline');ai.prepend(icon('spark'));
    links.append(book,ai);scores.append(community);
    copy.append(node('b','IN CINEMAS   /   '+el('placeName').textContent.toUpperCase(),'kicker'),heading,meta,scores,links);
    hero.append(cover,copy);
    const main=node('div','','filmBody'),story=node('div','','story'),ratings=node('section','','reviews');
    main.append(story,ratings);
    page.replaceChildren(back,hero,main);
    scrollTo(0,0);
    story.append(node('p','Loading movie details…'));
    reviewSection(ratings,community,film,cityKey);
    let data;
    try{data=await api('/api/live/details?'+new URLSearchParams({city:cityKey,id:film.id}))}
    catch(e){
      if(id===revision)story.replaceChildren(node('p',e.message),button('Try again',()=>open(film,false,false),'outline'));
      return;
    }
    if(id!==revision)return;
    const art=data.backdrop||film.poster||data.art;
    if(art){
      const bg=image(art);bg.className=data.backdrop?'panorama':'softBackdrop';hero.prepend(bg);
    }
    if(!film.poster&&data.art)cover.append(image(data.art));
    meta.textContent=[film.rating,data.released?.slice(0,4),data.minutes&&Math.floor(data.minutes/60)+'h '+data.minutes%60+'m',
      data.genres.join(' / '),data.languages.join(', ')||film.language].filter(Boolean).join('   ·   ');
    if(data.imdb?.rating)scores.prepend(node('span','IMDb  '+data.imdb.rating+'/10  ·  '+data.imdb.votes.toLocaleString('en-IN')+' votes'));
    const trailer=node('div','','trailerSlot');
    story.replaceChildren(trailer,node('h2','Story'),node('p',data.synopsis||'A synopsis hasn’t been published for this listing.'));
    if(office&&/^[\w-]{11}$/.test(data.trailer||'')){
      const watch=button('Watch trailer',()=>{
        if(trailer.childElementCount){trailer.scrollIntoView();return}
        const frame=node('iframe','');
        frame.title=film.title+' trailer';
        frame.referrerPolicy='strict-origin-when-cross-origin';
        frame.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';
        frame.allowFullscreen=true;
        frame.src='https://www.youtube-nocookie.com/embed/'+data.trailer+'?rel=0&autoplay=1';
        const stop=button('Close trailer',()=>{trailer.replaceChildren();watch.focus()},'outline');
        trailer.append(frame,stop,node('small','YouTube playback depends on regional and embedding permissions.'));
        trailer.scrollIntoView({block:'center'});
      },'secondary');
      watch.prepend(icon('play'));
      links.insertBefore(watch,ai);
      if(play)watch.click();
    }else story.append(node('small','No embeddable trailer found for this release.'));
    credits(story,'Cast',data.actors?.length?data.actors:data.cast.map(name=>({name})));
    credits(story,'Crew',data.crew?.length?data.crew:data.directors.map(name=>({name,role:'Director'})));
    if(!data.cast.length&&!data.directors.length)story.append(node('p','Cast and crew are unavailable from the current sources.'));
    const extras=[data.released&&'Released '+data.released,data.countries?.join(', ')].filter(Boolean);
    if(extras.length)story.append(node('small',extras.join(' · ')));
    const related=films().filter(f=>f.id!==film.id&&data.recommendations?.includes(f.title));
    if(related.length){
      story.append(node('h2','Also playing here'));
      for(const f of related)story.append(button(f.title+' →',()=>open(f),'outline'));
    }
    const attribution=node('p',(data.sources||['District']).join(' · '),'creditLine');
    if(data.sources?.includes('TMDB'))attribution.append(' — This product uses the TMDB API but is not endorsed or certified by TMDB.');
    if(data.partial)attribution.append(' · Some sources were unavailable.');
    story.append(attribution);
  }

  function reviewSection(root,summary,film,cityKey){
    const url='/api/reviews/'+film.id;
    let offset=0,version=0;
    const title=node('h2','Audience reviews'),intro=node('p','','ratingsIntro'),list=node('div','');
    const sort=node('select','');
    sort.setAttribute('aria-label','Order reviews');
    sort.append(new Option('Most recent','recent'),new Option('Highest rating','highest'),new Option('Lowest rating','lowest'));
    sort.onchange=()=>{offset=0;refresh()};
    const controls=node('div','','reviewControls'),formSlot=node('div','');
    const write=button('Write a review',()=>login(async()=>{
      try{
        const fresh=await api(url);
        edit(fresh.items.find(r=>r.mine));
      }catch(e){formSlot.textContent=e.message}
    }),'outline');
    controls.append(write,sort);
    const breakdown=node('details','','ratingBreakdown');
    root.append(title,intro,breakdown,controls,formSlot,list);
    function edit(review){
      const form=node('form','','reviewForm'),stars=node('div','','ratingScale');
      const label=node('strong','Rate this movie'),head=node('input',''),body=node('textarea',''),spoiler=node('input','');
      let score=review?.score||0;
      function pick(n){
        score=n;
        [...stars.children].forEach((b,i)=>{b.classList.toggle('lit',i<n);b.setAttribute('aria-pressed',String(i+1===n))});
        label.textContent=n?'Your rating  ·  '+n+'/10':'Rate this movie';
      }
      for(let i=1;i<=10;i++){
        const b=button(String(i),()=>pick(i));b.type='button';stars.append(b);
      }
      pick(score);
      for(const [input,name,max,val] of [[head,'Review headline',90,review?.headline],[body,'What did you think?',2400,review?.body]]){
        input.placeholder=name;input.setAttribute('aria-label',name);input.maxLength=max;input.required=true;input.value=val||'';
      }
      body.minLength=10;body.rows=5;
      const reveal=node('label','');
      spoiler.type='checkbox';spoiler.checked=!!review?.spoiler;
      reveal.append(spoiler,' Contains spoilers');
      const save=node('button',review?'Save changes':'Publish review','primary');
      const cancel=button('Cancel',()=>formSlot.replaceChildren(),'outline');cancel.type='button';
      const error=node('p','','reviewError');error.role='alert';
      const actions=node('div','','filmButtons');actions.append(save,cancel);
      form.append(label,stars,head,body,reveal,node('small','Public under a viewer alias. Keep personal information out of your review.'),error,actions);
      form.onsubmit=async e=>{
        e.preventDefault();
        if(!score){error.textContent='Choose a rating first.';return}
        save.disabled=true;
        try{
          await api(url,{city:cityKey,headline:head.value,body:body.value,score,spoiler:spoiler.checked});
          formSlot.replaceChildren();offset=0;await refresh();
        }catch(e){error.textContent=e.message}
        finally{save.disabled=false}
      };
      formSlot.replaceChildren(form);head.focus();
    }
    async function refresh(){
      const seq=++version;
      try{
        const data=await api(url+'?offset='+offset+'&sort='+sort.value);
        if(seq!==version)return;
        const mine=data.items.find(r=>r.mine);
        summary.textContent=data.count?'★ '+data.average.toFixed(1)+'/10   ·   '+data.count+' Triploom rating'+(data.count===1?'':'s'):'☆  Be the first to rate';
        intro.textContent=data.count?data.fans+' of '+data.count+' rated it 8 or higher.':'Seen it? Share your take with other viewers.';
        breakdown.hidden=!data.count;
        breakdown.replaceChildren(node('summary','Rating breakdown'));
        for(let i=10;i>=1;i--){
          const row=node('div',''),bar=node('progress','');
          const votes=data.distribution.find(r=>r.score===i)?.votes||0;
          bar.max=Math.max(1,data.count);bar.value=votes;
          bar.setAttribute('aria-label',votes+' ratings of '+i+' out of 10');
          row.append(node('span',String(i)),bar,node('span',String(votes)));
          breakdown.append(row);
        }
        if(!offset)write.textContent=mine?'Edit my review':'Write a review';
        list.replaceChildren();
        for(const r of data.items){
          const card=node('article','','oneReview'),line=node('div','','reviewLine');
          line.append(node('b','★ '+r.score+'/10'),node('small',(r.mine?'You':r.alias)+' · '+new Date(r.updated).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'})));
          card.append(line);
          if(r.booked)card.append(node('small','Booked on Triploom · Test'));
          const content=r.spoiler?node('details',''):node('div','');
          if(r.spoiler)content.append(node('summary','Reveal spoilers'));
          content.append(node('h3',r.headline),node('p',r.body));card.append(content);
          if(r.mine){
            const del=button('Delete review',async()=>{
              if(!confirm('Delete your review and rating?'))return;
              try{await api(url,{},'DELETE');formSlot.replaceChildren();offset=0;await refresh()}
              catch(e){formSlot.textContent=e.message}
            },'removeReview');
            card.append(del);
          }
          list.append(card);
        }
        if(offset)list.append(button('Previous',()=>{offset-=10;refresh()},'outline'));
        if(offset+10<data.count)list.append(button('Next',()=>{offset+=10;refresh()},'outline'));
      }catch(e){intro.textContent=e.message}
    }
    refresh();
  }
  return {open,route};
}
