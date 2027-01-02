const el = id => document.getElementById(id);
const modal = el('modal');
const auth = el('auth');
let office=false,emailLogin=false,challenge;
let username, trip, pending, mode, timer, generation=0, busy=false;
const cap = s=>s[0].toUpperCase()+s.slice(1);
function node(tag,text,cls) {
  const n=document.createElement(tag);
  n.textContent=text;
  if (cls) n.className=cls;
  return n;
}
function button(text,action,cls) {
  const b=node('button',text,cls);
  b.onclick=action;
  return b;
}
function notify(text,persist=false) {
  clearTimeout(timer);
  el('notice').textContent=text;
  if (!persist) timer=setTimeout(()=>el('notice').textContent='',5000);
}
async function api(path,body,method=body?'POST':'GET') {
  const res=await fetch(path,{method,headers:body?{'Content-Type':'application/json','X-Triploom':'1'}:{},
    body:body?JSON.stringify(body):undefined,cache:'no-store'});
  const data=await res.json();
  if (!res.ok) {
    if (res.status===401 && username && path!=='/api/account') {
      session(null);
      modal.close();
    }
    throw new Error(data.error||'Service unavailable.');
  }
  return data;
}
function panel(id,title) {
  for (const name of ['auth','emailLogin','account','backup','library']) el(name).hidden=id!==name;
  el('formError').textContent='';
  el('heading').textContent=title;
  el('close').hidden=id==='backup';
  if (!modal.open) modal.showModal();
}
function session(name) {
  username=name;
  el('user').textContent=name||'';
  if(!name){el('answer').replaceChildren();el('question').value=''}
  el('login').hidden=!!name;
  el('profile').hidden=!name;
  cinemaMode(!el('cinema').hidden);
  if (!name) {
    pending=null;
    el('cinema').dispatchEvent(new Event('signedout'));
    el('library').replaceChildren();
    home();
  }
}
const mailForm=el('emailLogin');
function mailStep(id){
  challenge=id;
  const verify=!!id;
  el('otpCode').hidden=el('retryOtp').hidden=!verify;
  mailForm.elements.passcode.required=verify;
  mailForm.elements.passcode.value='';
  mailForm.elements.email.readOnly=verify;
  el('sendOtp').textContent=verify?'Verify & sign in':'Email me a code';
  el('otpHint').textContent=verify?'Check your inbox. The code expires in five minutes.':'Use your configured test inbox. We’ll email a six-digit code.';
  (verify?mailForm.elements.passcode:mailForm.elements.email).focus();
}
el('retryOtp').onclick=()=>{el('formError').textContent='';mailStep(null)};
mailForm.onsubmit=async e=>{
  e.preventDefault();
  el('formError').textContent='';
  el('sendOtp').disabled=el('retryOtp').disabled=true;
  try{
    if(!challenge){
      const {id}=await api('/api/otp/start',{email:mailForm.elements.email.value});
      mailStep(id);
    }else{
      const data=await api('/api/otp/verify',{id:challenge,code:mailForm.elements.passcode.value});
      session(data.username);finish();
    }
  }catch(err){el('formError').textContent=err.message}
  finally{el('sendOtp').disabled=el('retryOtp').disabled=false}
};
function promptAuth(action) {
  if(emailLogin){panel('emailLogin','Sign in by email');mailStep(null);return}
  mode=action;
  const title={login:'Sign in',register:'Create account',recover:'Reset password'}[mode];
  panel('auth',title);
  el('submitAccount').textContent=title;
  el('switch').textContent=mode==='login'?'Create a new account':'Back to sign in';
  el('forgot').hidden=mode!=='login';
  el('codeField').hidden=mode!=='recover';
  auth.elements.code.required=mode==='recover';
  auth.elements.password.autocomplete=mode==='login'?'current-password':'new-password';
  auth.elements.password.value='';
  el('passField').firstElementChild.textContent=mode==='recover'?'New password':'Password';
  auth.elements.username.focus();
}
function finish() {
  const request=pending;
  modal.close();
  pending=null;
  if (typeof request==='function') request();
  else if(request) ask(request);
}
auth.onsubmit=async e=>{
  e.preventDefault();
  el('formError').textContent='';
  el('submitAccount').disabled=true;
  const payload=Object.fromEntries(new FormData(auth));
  if (mode!=='recover') delete payload.code;
  try {
    const data=await api('/api/'+mode,payload);
    session(data.username);
    auth.reset();
    if (data.recovery) {
      panel('backup','Keep your recovery code');
      el('recovery').textContent=data.recovery;
      el('continue').focus();
    } else finish();
  } catch(e) { el('formError').textContent=e.message; }
  finally { el('submitAccount').disabled=false; }
};
modal.oncancel=e=>{if (!el('backup').hidden || el('submitAccount').disabled || el('sendOtp').disabled) e.preventDefault()};
modal.onclose=()=>{
  pending=null;
  el('recovery').textContent='';
  mailForm.reset();challenge=null;
  el('remove').reset();
  auth.reset();
};
el('continue').onclick=finish;
el('close').onclick=()=>{if (!el('submitAccount').disabled&&!el('sendOtp').disabled) modal.close()};
el('switch').onclick=()=>promptAuth(mode==='login'?'register':'login');
el('forgot').onclick=()=>promptAuth('recover');
el('login').onclick=()=>promptAuth('login');

el('profile').onclick=()=>panel('account','Your account');
async function leave(path,body,method) {
  try {
    await api(path,body,method);
    modal.close();
    session(null);
    notify(path==='/api/logout'?'Signed out.':'Account deleted.');
  } catch(e) { el('formError').textContent=e.message; }
}
el('logout').onclick=()=>leave('/api/logout',{},'POST');
el('remove').onsubmit=e=>{
  e.preventDefault();
  leave('/api/account',{password:e.target.elements.password.value},'DELETE');
};
function loading(flag) {
  busy=flag;
  el('chat').querySelector('button').disabled=flag;
  el('message').readOnly=flag;
  document.querySelectorAll('#chips button,.card').forEach(b=>b.disabled=flag);
  el('running').hidden=!flag;
  el('stage').textContent='Submitting your trip…';
  notify('');
}
function cinemaMode(active){
  el('cinema').hidden=!active;
  el('tripNav').hidden=active||!username;
  el('movieSearch').hidden=el('place').hidden=!active;
  el('landing').hidden=active;
  el('tripFooter').hidden=active;
  el('movies').classList.toggle('current',active);
  el('travel').classList.toggle('current',!active);
  el('new').hidden=active||!username;
  el('saved').hidden=active||!username;
}
function home(travel=false) {
  generation++;
  trip=null;
  loading(false);
  cinemaMode(!travel);
  el('result').hidden=true;
  for (const id of ['title','summary','days','weather','history','model','compare','evidence']) el(id).replaceChildren();
  el('hero').insertBefore(el('chat'),el('hint'));
  el('message').value='';
  el('message').placeholder='Ooty, 2 days, tea gardens, ₹2500';
  scrollTo(0,0);
}
el('home').onclick=el('movies').onclick=()=>home();
el('travel').onclick=el('new').onclick=()=>home(true);
el('print').onclick=()=>window.print();

async function library(offset=0) {
  const requestUser=username;
  panel('library','My trips');
  const list=el('library');
  list.textContent='Loading…';
  try {
    const rows=await api('/api/trips?offset='+offset);
    if (username!==requestUser) return;
    list.replaceChildren();
    if (!rows.length) list.textContent='Trips are saved here as you plan.';
    for (const {id,state,updated} of rows.slice(0,20)) {
      const row=node('div','');
      const open=button(state.city+' · '+state.days+' day'+(state.days===1?'':'s'),async ()=>{
        try {
          const data=await api('/api/trips/'+id);
          if (username!==requestUser) return;
          generation++;
          loading(false);
          modal.close();
          show(data);
        } catch(e) { el('formError').textContent=e.message; }
      },'trip');
      open.append(node('br',''),node('small',state.interest+' · '+(state.inr!=null?'₹'+state.inr:'$'+state.budget)+' · '+new Date(updated).toLocaleDateString()));
      const remove=button('Delete',async ()=>{
        if (!confirm('Permanently delete this trip and its messages?')) return;
        try {
          await api('/api/trips/'+id,{},'DELETE');
          if (trip?.id===id) home();
          library(offset&&rows.length===1?offset-20:offset);
        } catch(e) { el('formError').textContent=e.message; }
      },'danger');
      row.append(open,remove);
      list.append(row);
    }
    const pager=node('div','');
    if (offset) pager.append(button('Previous',()=>library(offset-20)));
    if (rows.length>20) pager.append(button('Next',()=>library(offset+20)));
    pager.append(button('＋ New trip',()=>{modal.close();home(true)}));
    list.append(pager);
  } catch(e) { el('formError').textContent=e.message; }
}
el('saved').onclick=()=>library();

function show(data) {
  cinemaMode(false);
  const updating=data.id===trip?.id;
  trip=data;
  const {state,total,route,model,weather}=trip.plan;
  const {city,days,budget}=state;
  el('landing').hidden=true;
  el('result').hidden=false;
  el('title').textContent=cap(city)+' · '+days+(days===1?' day':' days');
  const inr=state.inr!=null;
  const money=n=>inr?'₹'+(n*85).toLocaleString('en-IN'):'$'+n;
  const limit=inr?'₹'+state.inr.toLocaleString('en-IN'):'$'+budget;
  const left=inr?'₹'+(state.inr-total*85).toLocaleString('en-IN'):money(budget-total);
  el('summary').textContent=money(total)+' of '+limit+' estimated activities · '+left+' left';
  el('bar').max=(inr?state.inr:budget)||1;
  el('bar').value=inr?total*85:total;
  const alternative=trip.plan.alternative;
  const compare=el('compare');
  compare.replaceChildren();
  if (alternative) {
    const details=node('details','');
    const action=button('Use this route',async()=>{
      action.disabled=true;
      const before=trip;
      try {
        const next=await api('/api/trips/'+before.id+'/switch',{revision:before.revision});
        if(before===trip) show(next);
      } catch(e){notify(e.message)} finally{action.disabled=false}
    },'outline');
    details.append(node('summary','Compare another route　·　'+money(alternative.total)));
    alternative.route.forEach(([area,pair],i)=>details.append(node('p','Day '+(i+1)+' · '+area+' — '+pair.map(s=>s[0]).join(' → '))));
    details.append(action);
    compare.append(details);
  }
  const evidence=el('evidence');
  evidence.replaceChildren();
  el('trail').hidden=!trip.plan.searches;
  el('trail').open=false;
  for(const item of trip.plan.searches||[]){
    evidence.append(node('p',cap(item.tool)+' search · '+money(item.total)),node('small',item.stops.join(' → ')));
  }
  evidence.append(node('p','Selected · '+(trip.plan.selected||'saved route')),
    node('small','Stops and cost estimates come from the Triploom catalog. Travel time and opening hours are not verified.'));
  el('days').replaceChildren();
  route.forEach(([area,pair],i)=>{
    const card=node('article','');
    card.append(node('small','DAY 0'+(i+1)+'　/　'+money(pair[0][2]+pair[1][2])),node('h3',area));
    for(const [name,tag,cost] of pair){
      const line=node('p',''),link=node('span',name);
      line.append(link,node('b',cost?money(cost):'Free'));
      card.append(line);
      if(trip.plan.notes?.[name]) card.append(node('small',cap(tag)+' · '+trip.plan.notes[name]));
    }
    el('days').append(card);
  });
  const forecast=el('weather');
  forecast.replaceChildren();
  if (weather?.length) {
    const source=node('span','Forecast by Open-Meteo');
    forecast.append(source,node('small',' · saved with this itinerary'));
    for (const day of weather)
      forecast.append(node('p',day.day+'　'+day.high+'°C high　'+day.rain+'% chance of precipitation'));
  }
  el('model').textContent=model;
  const log=el('history');
  log.replaceChildren();
  for (const {question,answer} of trip.history) log.append(node('p',question,'ask'),node('p',answer));
  log.scrollTop=log.scrollHeight;
  el('dock').append(el('chat'));
  el('message').placeholder='Ask or adjust your trip';
  el('message').value='';
  if (!updating) scrollTo(0,0);
}
async function ask(message) {
  if (busy || !message.trim()) return;
  if (!username) {
    pending=message;
    promptAuth('login');
    return;
  }
  const key=crypto.randomUUID(),request=++generation;
  loading(true);
  try {
    const payload={key,message,id:trip?.id,revision:trip?.revision};
    let run;
    try {run=await api('/api/runs',payload)}
    catch(e){
      if(!(e instanceof TypeError)) throw e;
      run=await api('/api/runs',payload);
    }
    if(request!==generation) return;
    sessionStorage.setItem('agent:'+username,key);
    await watch(run,request);
  } catch(e) {
    if(request===generation){loading(false);notify(e.message)}
  }
}
async function watch(run,request){
  const key='agent:'+username,path='/api/runs/'+run.id;
  el('cancel').onclick=async()=>{
    try {await api(path,{},'DELETE')} catch(e){notify(e.message)}
  };
  while(request===generation){
    if(['done','failed','cancelled'].includes(run.state)){
      sessionStorage.removeItem(key);
      loading(false);
      if(run.state==='done'){
        const result=await api('/api/trips/'+run.result);
        if(request===generation) show(result);
      } else notify(run.error||'Planning cancelled.');
      return;
    }
    const label={queued:'Queued',running:'Planning your route',retry:'Planner unavailable · retry scheduled'};
    const seconds=Math.max(0,Math.floor((Date.now()-Date.parse(run.created))/1000));
    el('stage').textContent=label[run.state]+'　·　'+seconds+'s'+(run.attempt>1?'　·　Attempt '+run.attempt:'');
    await new Promise(resolve=>setTimeout(resolve,1300));
    if(request!==generation) return;
    run=await api(path);
  }
}
for(const city of (await api('/api/destinations').catch(()=>[])).map(cap)){
  el('destinations').append(button(city,()=>{
    if(busy) return;
    el('message').value=city+', 2 days, '+(['Tokyo','Kyoto','Paris','London','Rome','Barcelona'].includes(city)?'$60':'₹2500');
    el('message').focus();
  }));
}
el('chat').onsubmit=e=>{e.preventDefault();ask(el('message').value)};
for (const [city,label,query] of [['Kyoto','Gardens & shrines','3 days nature $45'],['Paris','A taste of Paris','2 days food $40'],['Rome','Ancient wonders','3 days history $55']]) {
  const card=button('',()=>ask(city+' '+query),'card');
  const img=document.createElement('img');
  img.alt='';
  img.src=city.toLowerCase()+'.jpg';
  const text=node('span','');
  text.append(node('b',city),query[0]+' days · '+label,node('i','→'));
  card.append(img,text);
  el('cards').append(card);
}
for (const text of ['More food','More nature','More culture','Make it free','Make it 3 days'])
  el('chips').append(button(text,()=>ask(text)));
try {
  const data=await api('/api/me');
  office=data.officeMode==='test';emailLogin=data.emailLogin;
  if(emailLogin)el('account').querySelector('details').hidden=true;
  if(office)el('events').hidden=el('tour').hidden=true;
  session(data.username);
  const key=username && sessionStorage.getItem('agent:'+username);
  if(key){
    loading(true);
    const request=++generation;
    watch({id:key,state:'queued',created:new Date()},request).catch(e=>{
      if(request===generation){sessionStorage.removeItem('agent:'+username);loading(false);notify(e.message)}
    });
  }
  el('guidePrivacy').textContent=data.hosted?'Your question is sent to OpenAI.':'Powered by your local model.';
  el('disclosure').textContent=(data.hosted?'Your trip requests and recent conversation are sent to OpenAI.':'Trip requests run on the local AI server.')+' AI can make mistakes.';
} catch {notify('Cannot connect to your account. Please refresh.')}

import { installShop } from './store.mjs';
function requireAccount(action){
  if(username) action();
  else {pending=action;promptAuth('login')}
}
installShop({office,el,node,button,api,cap,login:requireAccount});

import { walks } from './walks.mjs';
if(!office)walks({api,el,node,cap,button,signedIn:()=>!!username,login:requireAccount,city:()=>trip?.plan.state.city||'ooty'});


import { cinemaUI } from './boxoffice.mjs';
import { listingsUI } from './listings.mjs';
const practice=!office&&new URLSearchParams(window.location.search).get('mode')==='practice';
if(practice)cinemaUI({el,api,node,cap,button,login:requireAccount});
else listingsUI({office,el,api,node,button,login:requireAccount});
