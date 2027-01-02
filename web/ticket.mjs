import {icon} from './boxoffice.mjs';

const el=id=>document.getElementById(id);
for(const slot of document.querySelectorAll('[data-icon]'))slot.replaceWith(icon(slot.dataset.icon));
const api='/api'+location.pathname;
const channels=['email','whatsapp'];
let current,timer,revision=0;

async function request(path='',payload){
  const r=await fetch(api+path,payload?{method:'POST',headers:{'Content-Type':'application/json','X-Triploom':'1'},
    body:JSON.stringify(payload)}:{cache:'no-store'});
  const data=await r.json();
  if(!r.ok)throw Object.assign(Error(data.error||'Unable to check this ticket.'),{status:r.status});
  return data;
}
function render(t){
  for(const id of ['title','venue','date','time','seat','ref','email','whatsapp'])el(id).textContent=t[id]||'';
  el('amount').textContent='₹'+t.amount;
  el('format').textContent=t.format?' · '+t.format:'';
  document.title=t.title+' · Your ticket · Triploom';
  el('download').href=api+'/pdf';
  if(t.poster){
    const poster=el('poster');
    poster.onload=()=>{poster.hidden=false};
    poster.onerror=()=>{poster.hidden=true};
    poster.src=t.poster;
  }
  const canvas=el('qr'),ctx=canvas.getContext('2d'),scale=6;
  canvas.height=canvas.width=(t.qr.length+8)*scale;
  ctx.fillStyle='#fffdf6';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#14151b';
  for(const [y,row] of t.qr.entries())for(let x=0;x<row.length;x++)
    if(row[x]==='1')ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale);
  el('loading').hidden=true;
  el('success').hidden=false;
  if(!navigator.share)el('shareLabel').textContent='Copy details';
}
function note(text,info=false){
  el('feedback').textContent=text;
  el('feedback').dataset.info=String(info);
}
function delivery(t){
  const messages={queued:'Queued for sending',sending:'Sending PDF…',failed:'Send unconfirmed. Check before retrying.',
    cancelled:'Delivery cancelled'};
  let pending=false;
  for(const channel of channels){
    const state=t.delivery[channel];
    const button=el(channel+'Send'),status=el(channel+'Status');
    const busy=['sending','queued'].includes(state);
    status.dataset.state=state||'';
    button.hidden=!t[channel];
    button.disabled=busy;
    button.textContent=busy?'Sending…':state==='accepted'?'Send again':state==='failed'?'Retry':channel==='email'?'Send email':'Send PDF';
    if(channel==='whatsapp'&&!t.whatsapp){
      status.textContent=navigator.share?'Use Share ticket to send it from your device.':'Attach the downloaded PDF in WhatsApp. Business delivery is off.';
    }else if(state==='accepted'){
      status.textContent=channel==='email'?'Resend accepted your email. Check your inbox.':'WhatsApp accepted your message.';
    }else status.textContent=messages[state]||(channel==='email'?'Send your ticket to your verified inbox.':'Send a copy to this number.');
    pending ||= busy;
  }
  if(pending)timer=setTimeout(refresh,2000);
}
async function refresh(){
  const id=++revision;
  clearTimeout(timer);
  try{
    const t=await request();
    if(id!==revision)return;
    if(!current)render(t);
    current=t;
    delivery(t);
  }catch(err){
    if(id!==revision)return;
    if(!current||[401,404].includes(err.status)){
      el('success').hidden=true;
      el('loading').hidden=false;
      current=null;
      el('loading').textContent=err.status===401?'Sign in through My bookings to view this ticket.':err.message;
      document.title='My bookings · Triploom';
    }else note('Could not refresh delivery status. Reload this page to check again.');
  }
}
for(const channel of channels){
  const button=el(channel+'Send');
  button.onclick=async()=>{
    button.disabled=true;
    note('');
    try{await request('/send',{channel})}
    catch(err){note(err.message)}
    finally{await refresh()}
  };
}
el('share').onclick=async()=>{
  const t=current;
  if(!t)return;
  const text=[t.title,t.venue,t.date+' · '+t.time+' · Seat '+t.seat,
    t.ref+' · Triploom test booking. No admission or real charge.'].join('\n');
  note('');
  try{
    if(!navigator.share){
      await navigator.clipboard.writeText(text);
      note('Ticket details copied.',true);
      return;
    }
    const title='Triploom test ticket · '+t.ref;
    if(navigator.canShare?.({files:[new File([''],'ticket.pdf',{type:'application/pdf'})]})){
      const r=await fetch(api+'/pdf');
      if(!r.ok)throw Error('Ticket unavailable');
      const file=new File([await r.blob()],'Triploom-'+t.ref+'.pdf',{type:'application/pdf'});
      await navigator.share({files:[file],title});
    }else await navigator.share({title,text});
  }catch(err){
    if(err.name!=='AbortError')note('Sharing is unavailable here. Download the PDF and attach it in your messaging app.');
  }
};
window.addEventListener('pageshow',e=>{if(e.persisted)refresh()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
await refresh();
