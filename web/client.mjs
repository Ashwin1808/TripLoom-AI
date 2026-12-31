const el = id => document.getElementById(id);
const modal = el('modal');
const auth = el('auth');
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
  for (const name of ['auth','account','backup','library']) el(name).hidden=id!==name;
  el('formError').textContent='';
  el('heading').textContent=title;
  el('close').hidden=id==='backup';
  if (!modal.open) modal.showModal();
}
function session(name) {
  username=name;
  el('user').textContent=name||'';
  for (const id of ['login','register']) el(id).hidden=!!name;
  for (const id of ['profile','saved','new']) el(id).hidden=!name;
  if (!name) {
    pending=null;
    el('library').replaceChildren();
    home();
  }
}
function promptAuth(action) {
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
  if (request) ask(request);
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
modal.oncancel=e=>{if (!el('backup').hidden || el('submitAccount').disabled) e.preventDefault()};
modal.onclose=()=>{
  pending=null;
  el('recovery').textContent='';
  el('remove').reset();
  auth.reset();
};
el('continue').onclick=finish;
el('close').onclick=()=>{if (!el('submitAccount').disabled) modal.close()};
el('switch').onclick=()=>promptAuth(mode==='login'?'register':'login');
el('forgot').onclick=()=>promptAuth('recover');
el('login').onclick=()=>promptAuth('login');
el('register').onclick=()=>promptAuth('register');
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
  notify(flag?'Planning with AI… This can take a moment.':'',flag);
}
function home() {
  generation++;
  trip=null;
  loading(false);
  el('landing').hidden=false;
  el('result').hidden=true;
  for (const id of ['title','summary','days','weather','history','model']) el(id).replaceChildren();
  el('hero').insertBefore(el('chat'),el('hint'));
  el('message').value='';
  el('message').placeholder='Kyoto, 2 days, food, $60';
  scrollTo(0,0);
}
el('home').onclick=el('new').onclick=home;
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
      open.append(node('br',''),node('small',state.interest+' · $'+state.budget+' · '+new Date(updated).toLocaleDateString()));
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
    pager.append(button('＋ New trip',()=>{modal.close();home()}));
    list.append(pager);
  } catch(e) { el('formError').textContent=e.message; }
}
el('saved').onclick=()=>library();

function show(data) {
  const updating=data.id===trip?.id;
  trip=data;
  const {state,total,route,model,weather}=trip.plan;
  const {city,days,budget}=state;
  el('landing').hidden=true;
  el('result').hidden=false;
  el('title').textContent=cap(city)+' · '+days+(days===1?' day':' days');
  el('summary').textContent='$'+total+' of $'+budget+' estimated activities · $'+(budget-total)+' left';
  el('bar').max=budget||1;
  el('bar').value=total;
  el('days').replaceChildren();
  route.forEach(([area,pair],i)=>{
    const card=node('article','');
    card.append(node('small','DAY 0'+(i+1)),node('h3',area));
    for (const [name,tag,cost] of pair) {
      const line=node('p',''), link=node('a',name+' →');
      link.href='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(name+', '+area+', '+city);
      link.target='_blank';
      link.rel='noopener noreferrer';
      line.append(link,node('b',cost?'$'+cost:'Free'));
      card.append(line);
    }
    el('days').append(card);
  });
  const forecast=el('weather');
  forecast.replaceChildren();
  if (weather?.length) {
    const source=node('a','Forecast by Open-Meteo');
    source.href='https://open-meteo.com/';
    source.target='_blank';
    source.rel='noopener noreferrer';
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
  const request=++generation;
  loading(true);
  try {
    const data=await api('/api/chat',{message,id:trip?.id,revision:trip?.revision});
    if (request===generation) { loading(false); show(data); }
  } catch(e) {
    if (request===generation) loading(false);
    notify(e.message);
  }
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
  session(data.username);
  el('disclosure').textContent=(data.hosted?'Your trip requests and recent conversation are sent to OpenAI.':'Trip requests run on the local AI server.')+' AI can make mistakes.';
} catch {notify('Cannot connect to your account. Please refresh.')}

import { installShop } from './store.mjs';
installShop({el,node,button,api,cap,signedIn:()=>!!username,login:()=>promptAuth('login')});
