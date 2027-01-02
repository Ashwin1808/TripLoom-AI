// Opt-in integration suite. Use a dedicated disposable PostgreSQL database.
// No external API calls, credentials, paid orders or cinema inventory.
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
assert.equal(process.env.PGDATABASE,'officeqa','Use a disposable database named officeqa.');
assert.equal(process.env.NODE_ENV,'development');
const email='qa'+randomUUID()+'@example.test',secret=randomUUID(),hook=randomUUID();
const origin='http://127.0.0.1:8097';
Object.assign(process.env,{OFFICE_MODE:'test',APP_ORIGIN:origin,
  BOX_KEY_ID:'rzp_test_Fixture',BOX_KEY_SECRET:secret,BOX_WEBHOOK_SECRET:hook,
  BOX_LOGIN_EMAIL:email,LOGIN_OTP_SECRET:randomUUID(),RESEND_API_KEY:'fixture',OTP_FROM:'from@example.test',
  RAZORPAY_KEY_ID:'',RAZORPAY_KEY_SECRET:'',OTEL_EXPORTER_OTLP_ENDPOINT:'',INTERNAL_TOKEN:randomUUID(),
  DAILY_LIMIT:'40',GLOBAL_LIMIT:'500',PLANNER_URL:'http://127.0.0.1:18086'});
let code,created=0,amountOverride,timeout=false;
const orders=new Map(),payments=new Map();
const mac=(key,s)=>createHmac('sha256',key).update(s).digest('hex');
const title='Lighthouse',url='https://www.district.in/movies/lighthouse-movie-tickets-in-chennai-MV123';
const film={'@type':'Movie',name:title,url,genre:['Drama'],description:'A lighthouse keeper reunites with an old friend.'};
const tag=d=>'<script type="application/ld+json">'+JSON.stringify(d)+'</script>';
const start=new Date(Date.now()+3*3600000).toISOString();
global.fetch=async (path,options)=>{
  if(path==='https://api.resend.com/emails'){
    const message=JSON.parse(options.body);
    assert.equal(message.to[0],email);
    code=message.text.match(/\d{6}/)[0];
    return Response.json({id:randomUUID()});
  }
  if(path.startsWith('https://www.district.in/')){
    const body=path===url?tag(film)+tag({'@type':'ScreeningEvent',workPresented:film,
      eventStatus:'https://schema.org/EventScheduled',location:{'@type':'MovieTheater',name:'Test Theatre'},
      startDate:start,offers:{priceCurrency:'INR',price:150,availability:'https://schema.org/InStock'}}):
      tag({'@type':'ItemList',itemListElement:[{item:film}]});
    return new Response(body,{headers:{'Content-Type':'text/html'}});
  }
  assert.ok(path.startsWith('https://api.razorpay.com/v1/'));
  const endpoint=path.split('/v1/')[1];
  if(endpoint==='orders'){
    const order={...JSON.parse(options.body),id:'order_'+randomUUID().replaceAll('-','')};
    orders.set(order.id,order);created++;
    if(timeout){timeout=false;throw Error('fixture timeout')}
    return Response.json(order);
  }
  if(endpoint.startsWith('orders?receipt='))return Response.json({items:[...orders.values()]});
  if(endpoint.endsWith('/payments'))return Response.json({items:[...payments.values()].filter(p=>p.order_id===endpoint.split('/')[1])});
  const p=payments.get(endpoint.split('/')[1]);
  return Response.json({...p,amount:amountOverride??p?.amount});
};
const {app}=await import('../web/server.mjs');
const {db,digest}=await import('../web/db.mjs');
let cookie='';
async function request(url,payload,status=200){
  const r=await app.inject({url,method:payload?'POST':'GET',payload,headers:{origin,cookie,'x-triploom':'1'}});
  assert.equal(r.statusCode,status,url+' '+r.body);
  if(r.headers['set-cookie'])cookie=r.headers['set-cookie'].split(';')[0];
  return r.json();
}
function pay(oid){
  const id='pay_'+randomUUID().replaceAll('-','');
  const p={id,order_id:oid,amount:orders.get(oid).amount,currency:'INR',captured:true,status:'captured',amount_refunded:0};
  payments.set(id,p);
  return {razorpay_order_id:oid,razorpay_payment_id:id,razorpay_signature:mac(secret,oid+'|'+id)};
}
async function webhook(pid,bad=false,event='payment.captured'){
  const payload=JSON.stringify({event,payload:{payment:{entity:payments.get(pid)}}},null,2);
  const r=await app.inject({url:'/hooks/razorpay',method:'POST',payload,
    headers:{'content-type':'application/json','x-razorpay-signature':mac(bad?'wrong':hook,payload)}});
  assert.equal(r.statusCode,bad?401:200,r.body);
  return r.json();
}
try{
  await request('/api/login',{},404);
  await request('/api/register',{},404);
  await request('/api/otp/start',{email:'another@example.test'},403);
  const {id}=await request('/api/otp/start',{email});
  assert.equal(code.length,6);assert.equal(id.length,36);
  await request('/api/otp/start',{email},429);
  await request('/api/otp/verify',{id,code:code==='000000'?'111111':'000000'},401);
  const saved=(await db.query('SELECT attempts,proof FROM login_codes WHERE id=$1',[id])).rows[0];
  assert.equal(saved.attempts,1);assert.equal(saved.proof.length,64);
  await request('/api/otp/verify',{id,code});
  await request('/api/otp/verify',{id,code},401);
  assert.equal((await request('/api/me')).officeMode,'test');
  const {sessions}=await request('/api/live/shows?city=chennai&id=MV123');
  const hold=seat=>request('/api/studio/seats',{city:'chennai',id:'MV123',key:sessions[0].key,seat});
  const ticket=await hold(1);
  const path='/api/checkout/'+ticket.id;
  await request('/api/studio/confirm',{id:ticket.id},404);
  const payload={kind:'cinema',amount:1};
  const order=await request(path+'/start',payload);
  assert.equal(order.amount,15000);
  assert.equal((await request(path+'/start',payload)).order_id,order.order_id);
  assert.equal(created,1);
  const result=pay(order.order_id),pid=result.razorpay_payment_id;
  await request(path+'/verify',{...result,razorpay_signature:'0'.repeat(64)},400);
  await webhook(pid,true);
  amountOverride=1;
  await request(path+'/verify',result,409);
  amountOverride=null;
  Object.assign(payments.get(pid),{status:'authorized',captured:false});
  assert.equal((await request(path+'/verify',result)).state,'pending');
  assert.equal((await request('/api/studio/tickets')).tickets[0].confirmed,false);
  Object.assign(payments.get(pid),{status:'captured',captured:true});
  await Promise.all([request(path+'/verify',result),webhook(pid)]);
  assert.ok((await webhook(pid)).duplicate);
  assert.equal((await request(path+'/verify',result)).state,'paid');
  assert.equal((await request('/api/studio/tickets')).tickets[0].confirmed,true);
  payments.get(pid).status='refunded';
  await webhook(pid,false,'payment.refunded');
  assert.equal((await request(path+'/check',{})).state,'refunded');
  const late=await hold(2),latePath='/api/checkout/'+late.id;
  timeout=true;
  await request(latePath+'/start',payload,502);
  const recovered=await request(latePath+'/start',payload);
  assert.equal(created,2);
  await db.query("UPDATE studio_seats SET expires=now()-interval '10 seconds' WHERE id=$1",[late.id]);
  const replacement=await hold(2);
  const lateResult=pay(recovered.order_id);
  assert.equal((await request(latePath+'/verify',lateResult)).state,'review');
  assert.equal((await request('/api/studio/tickets')).tickets.find(t=>t.id===replacement.id).confirmed,false);
  const sku=(await request('/api/shop')).guides[0].sku;
  const challenge=await request('/api/shop/code',{sku,email});
  const guide=await request('/api/shop/verify',{id:challenge.id,code});
  await request('/api/shop/orders/'+guide.id,{simulate:true},404);
  const guidePath='/api/checkout/'+guide.id;
  const g=await request(guidePath+'/start',{kind:'guide'});
  pay(g.order_id);
  assert.equal((await request(guidePath+'/check',{})).state,'paid');
  assert.equal((await request('/api/shop')).orders[0].status,'paid');
  await request('/api/logout',{});
  await request(guidePath+'/check',{},401);
  console.log('PASS · email OTP, sessions, capture, signature, webhook replay, timeout recovery, refunds, late payment, guide');
  const retry=async()=>{
    await db.query('DELETE FROM limits WHERE key=$1',[digest('mail-wait:'+email)]);
    return request('/api/otp/start',{email});
  };
  const locked=await retry();
  for(let n=0;n<5;n++)await request('/api/otp/verify',{id:locked.id,code:code==='111111'?'000000':'111111'},401);
  await request('/api/otp/verify',{id:locked.id,code},401);
  const expired=await retry();
  await db.query('UPDATE login_codes SET expires=now() WHERE id=$1',[expired.id]);
  await request('/api/otp/verify',{id:expired.id,code},401);
  console.log('PASS · five incorrect attempts lock the challenge, expired OTP rejected');
  if(process.env.BROWSER_QA==='1'){
    const {browserCheck}=await import('./office-browser.mjs');
    await db.query('DELETE FROM limits WHERE key=$1',[digest('mail-wait:'+email)]);
    await browserCheck({app,email,code:()=>code,pay,origin});
  }
}finally{
  await app.close();await db.end();
}
