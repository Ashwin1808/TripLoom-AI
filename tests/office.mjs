// Opt-in integration suite. Use a dedicated disposable PostgreSQL database.
// No external API calls, credentials, paid orders or cinema inventory.
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
assert.equal(process.env.PGDATABASE,'officeqa','Use a disposable database named officeqa.');
assert.equal(process.env.NODE_ENV,'development');
const second=randomUUID()+'@example.test';
const email='qa'+randomUUID()+'@example.test',secret=randomUUID(),hook=randomUUID();
const origin='http://127.0.0.1:8097';
Object.assign(process.env,{OFFICE_MODE:'test',APP_ORIGIN:origin,
  BOX_KEY_ID:'rzp_test_Fixture',BOX_KEY_SECRET:secret,BOX_WEBHOOK_SECRET:hook,
  WA_PHONE_ID:'12345000001',WA_TOKEN:'fixture'.repeat(5),WA_TO:'15550100009',
  WA_TEMPLATE:'triploom_test_ticket',WA_LANGUAGE:'en_US',
  BOX_LOGIN_EMAIL:email,BOX_EXTRA_INBOXES:second,LOGIN_OTP_SECRET:randomUUID(),RESEND_API_KEY:'fixture',OTP_FROM:'from@example.test',
  RAZORPAY_KEY_ID:'',RAZORPAY_KEY_SECRET:'',OTEL_EXPORTER_OTLP_ENDPOINT:'',INTERNAL_TOKEN:randomUUID(),
  DAILY_LIMIT:'40',GLOBAL_LIMIT:'500',PLANNER_URL:'http://127.0.0.1:18086'});
const emailOnly=process.env.EMAIL_ONLY_QA==='1';
if(emailOnly)for(const field of ['WA_PHONE_ID','WA_TOKEN','WA_TO','WA_TEMPLATE','WA_LANGUAGE'])process.env[field]='';
let code,created=0,amountOverride,timeout=false;
const orders=new Map(),payments=new Map();
const mac=(key,s)=>createHmac('sha256',key).update(s).digest('hex');
const title='Interstellar',url='https://www.district.in/movies/interstellar-movie-tickets-in-chennai-MV123';
const film={'@type':'Movie',name:title,url,genre:['Drama'],description:'An old friend returns with a secret.'};
const tag=d=>'<script type="application/ld+json">'+JSON.stringify(d)+'</script>';
const start=new Date(Date.now()+3*3600000).toISOString();
const emails=[],messages=[],uploads=[];
let transient=true;
global.fetch=async (path,options)=>{
  if(path.startsWith('https://graph.facebook.com/')){
    assert.equal(options.headers.Authorization,'Bearer '+process.env.WA_TOKEN);
    const base='https://graph.facebook.com/v23.0/'+process.env.WA_PHONE_ID;
    if(path===base+'/media'){
      assert.equal(options.body.get('type'),'application/pdf');
      uploads.push(Buffer.from(await options.body.get('file').arrayBuffer()));
      return Response.json({id:'media123'});
    }
    assert.equal(path,base+'/messages');
    messages.push(JSON.parse(options.body));
    return Response.json({messages:[{id:'wamid.fixture'}]});
  }
  if(path==='https://api.resend.com/emails'){
    const message=JSON.parse(options.body);
    assert.ok([email,second].includes(message.to[0]));
    if(message.attachments)assert.equal(message.to[0],email);
    if(message.attachments){
      emails.push({key:options.headers['Idempotency-Key'],message});
      if(transient){transient=false;return new Response('retry',{status:503})}
      return Response.json({id:randomUUID()});
    }
    code=message.text.match(/\d{6}/)[0];
    return Response.json({id:randomUUID()});
  }
  if(path.startsWith('https://www.district.in/')){
    const body=path===url?tag(film)+tag({'@type':'ScreeningEvent',workPresented:film,
      eventStatus:'https://schema.org/EventScheduled',location:{'@type':'MovieTheater',name:'Cinepolis Seasons Mall, Hadapsar, Pune'},
      startDate:start,offers:{priceCurrency:'INR',price:500,availability:'https://schema.org/InStock'}}):
      tag({'@type':'ItemList',itemListElement:[{item:film}]});
    return new Response(body,{headers:{'Content-Type':'text/html'}});
  }
  if(path.endsWith('/film')){
    assert.equal(options.headers.Authorization,'Bearer '+process.env.INTERNAL_TOKEN);
    return Response.json({...JSON.parse(options.body),released:'2014-11-07',minutes:169,genres:['Science Fiction','Adventure'],
      languages:['English'],sources:['District','TMDB','YouTube'],art:'https://image.tmdb.org/t/p/w342/test.jpg',
      backdrop:'https://image.tmdb.org/t/p/w780/test.jpg',trailer:'zSWdZVtXT7E',
      synopsis:'As crops fail on Earth, a former pilot joins a mission through a wormhole near Saturn. His crew must find a new home for humanity while his daughter searches for answers back on Earth.',
      actors:[['Matthew McConaughey','Cooper'],['Anne Hathaway','Brand'],['Jessica Chastain','Murph'],['Michael Caine','Professor Brand'],['Mackenzie Foy','Young Murph']].map(([name,role])=>({name,role})),
      directors:['Christopher Nolan'],crew:[{name:'Christopher Nolan',role:'Director'},{name:'Hans Zimmer',role:'Composer'},{name:'Jonathan Nolan',role:'Writer'}]});
  }
  if(path.endsWith('/concierge')){
    const args=JSON.parse(options.body);
    assert.equal(args.selected,'MV123');
    assert.ok(!options.body.includes(email));
    const snapshot=await app.inject({url:'/internal/screenings/chennai/MV123',headers:{authorization:options.headers.Authorization}});
    assert.equal(snapshot.statusCode,200);
    const show=snapshot.json().sessions[0];
    return Response.json({id:'MV123',tool:'seats',answer:'Confirm the highlighted seats.',mode:'rules',retrieval:'listings',
      choices:[{...show,id:'MV123',title,seats:[15,16]}]});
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
const {runDispatch}=await import('../web/ticket-delivery.mjs');
// Scope simulated clients to a documentation-only subnet so local browser
// checks do not inherit the injected OTP attempts from previous test runs.
const remoteAddress='192.0.2.'+(parseInt(randomUUID().slice(0,4),16)%254+1);
let cookie='';
async function request(url,payload,status=200){
  const r=await app.inject({url,remoteAddress,method:payload?'POST':'GET',payload,headers:{origin,cookie,'x-triploom':'1'}});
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
  const block={city:'chennai',id:'MV123',key:sessions[0].key,count:2};
  await request('/api/studio/seats',{...block,seat:6},400);
  await request('/api/studio/seats',{...block,seat:15,quotedPaise:1},409);
  await request('/internal/screenings/chennai/MV123',undefined,403);
  const answers=await request('/api/live/ask',{city:'chennai',question:'Two seats for Interstellar'});
  assert.equal(answers.choices[0].key,block.key);
  const review='/api/reviews/MV123',body={city:'chennai',score:9,headline:'Space',body:'Spectacular visuals',spoiler:false};
  await request(review,{...body,score:12},400);
  await request(review,body);
  const first=cookie;
  cookie='';
  const code2=await request("/api/otp/start",{email:second});
  await request('/api/otp/verify',{id:code2.id,code});
  const publicReview=await request(review);
  assert.ok(publicReview.items.some(item=>item.headline==='Space'&&!item.mine));
  assert.ok(!JSON.stringify(publicReview).includes(email));
  const denied=await app.inject({url:review,method:'DELETE',payload:{},headers:{origin,cookie,'x-triploom':'1'}});
  assert.equal(denied.statusCode,404);
  const race=await Promise.all([first,cookie].map((auth,i)=>app.inject({url:'/api/studio/seats',method:'POST',
    payload:{...block,seat:14+i},headers:{origin,cookie:auth,'x-triploom':'1'}})));
  assert.deepEqual(race.map(r=>r.statusCode).sort(),[200,409]);
  const winner=race.findIndex(r=>r.statusCode===200);
  const blockTicket=race[winner].json();
  assert.equal(blockTicket.paise,100000);
  if(winner===1)assert.ok(!blockTicket.whatsapp);
  cookie=winner===0?first:cookie;
  const taken=(await request('/api/studio/seats',block)).taken;
  assert.ok(taken.includes(15)&&taken.includes(14+winner));
  await request('/api/studio/release',{id:blockTicket.id});
  cookie=first;
  const removed=await app.inject({url:review,method:'DELETE',payload:{},headers:{origin,cookie,'x-triploom':'1'}});
  assert.equal(removed.statusCode,200);
  console.log('PASS · competing customers, overlapping seat blocks, price guard, private agent snapshot and review ownership');
  const ticket=await hold(1);
  const path='/api/checkout/'+ticket.id;
  await request('/api/studio/confirm',{id:ticket.id},404);
  const payload={kind:'cinema',amount:1,whatsapp:!emailOnly};
  if(emailOnly)await request(path+'/start',{...payload,whatsapp:true},409);
  const order=await request(path+'/start',payload);
  assert.equal(order.amount,50000);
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
  const receipt='/api/tickets/'+ticket.id;
  await request(receipt,undefined,404);
  await request(receipt+'/send',{channel:'email'},404);
  Object.assign(payments.get(pid),{status:'captured',captured:true});
  await Promise.all([request(path+'/verify',result),webhook(pid)]);
  assert.ok((await webhook(pid)).duplicate);
  assert.equal((await request(path+'/verify',result)).state,'paid');
  assert.equal((await request('/api/studio/tickets')).tickets[0].confirmed,true);
  const detail=await request(receipt);
  assert.equal(detail.seat,'A1');
  assert.equal(detail.amount,'500.00');
  assert.equal(detail.title,title);
  assert.deepEqual(detail.delivery,emailOnly?{email:'queued'}:{email:'queued',whatsapp:'queued'});
  assert.ok(!JSON.stringify(detail).includes(email)&&!JSON.stringify(detail).includes('15550100009'));
  assert.equal((await app.inject(receipt+'/pdf')).statusCode,401);
  await request(receipt+'/send',{channel:'email',to:'other@example.test'},400);
  await request(receipt+'/send',{channel:'email'},409);
  await Promise.all([runDispatch(),runDispatch(),runDispatch()]);
  assert.deepEqual((await request(receipt)).delivery,emailOnly?{email:'queued'}:{email:'queued',whatsapp:'accepted'});
  await db.query('UPDATE ticket_dispatch SET available=now() WHERE order_id=$1',[ticket.id]);
  await runDispatch();
  assert.deepEqual((await request(receipt)).delivery,emailOnly?{email:'accepted'}:{email:'accepted',whatsapp:'accepted'});
  assert.equal(emails.length,2);
  assert.ok(emails[0].key);
  assert.deepEqual(emails[0],emails[1]);
  assert.ok(emails[0].message.html.includes(title));
  if(emailOnly){
    assert.equal(messages.length,0);
    assert.equal(uploads.length,0);
    await request(receipt+'/send',{channel:'whatsapp'},400);
  }else{
    assert.equal(messages.length,1);
    assert.equal(messages[0].to,process.env.WA_TO);
    assert.equal(messages[0].template.components[0].parameters[0].document.id,'media123');
    assert.equal(messages[0].template.components[1].parameters[0].text,detail.ref);
  }
  const file=await app.inject({url:receipt+'/pdf',headers:{cookie}});
  assert.equal(file.headers['content-type'],'application/pdf');
  assert.equal(file.rawPayload.subarray(0,5).toString(),'%PDF-');
  if(!emailOnly)assert.deepEqual(file.rawPayload,uploads[0]);
  assert.deepEqual(file.rawPayload,Buffer.from(emails[0].message.attachments[0].content,'base64'));
  await request(receipt+'/send',{channel:'email'},409);
  await db.query("UPDATE ticket_dispatch SET requested=now()-interval '2 minutes' WHERE order_id=$1",[ticket.id]);
  await request(receipt+'/send',{channel:'email'});
  payments.get(pid).status='refunded';
  await webhook(pid,false,'payment.refunded');
  assert.equal((await request(path+'/check',{})).state,'refunded');
  await runDispatch();
  assert.equal(emails.length,2);
  await request(receipt,undefined,404);
  await request(receipt+'/pdf',undefined,404);
  await request(receipt+'/send',{channel:'email'},404);
  console.log('PASS · paid-only PDFs, concurrent dispatch, identical email retries, refund cancellation',emailOnly?'(email only)':'(WhatsApp template)');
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
  await request('/api/tickets/'+late.id,undefined,404);
  await request('/api/tickets/'+guide.id,undefined,404);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM ticket_dispatch WHERE order_id IN ($1,$2)',[late.id,guide.id])).rows[0].n,0);
  // Emulate a V5 purchase from before ticket delivery was installed. The
  // original hold timer has elapsed, but payment already confirmed the seat.
  const prior=randomUUID(),other=randomUUID();
  await db.query(`INSERT INTO studio_seats(id,screening,seat,owner,title,venue,starts,paise,expires,confirmed)
    SELECT $1,$2,9,id,$3,'Original cinema',now()+interval '1 day',50000,now()-interval '1 hour',true
    FROM users WHERE verified_email=$4`,[prior,other,title,email]);
  await db.query(`INSERT INTO checkout_orders(id,owner,kind,paise,description,state,gateway_id,payment_id)
    SELECT id,owner,'cinema',paise,title,'paid',$2,$3 FROM studio_seats WHERE id=$1`,
    [prior,'order_'+other,'pay_'+other]);
  const legacy='/api/tickets/'+prior;
  const priorData=await request(legacy);
  assert.equal(priorData.seat,'B3');
  assert.equal(priorData.poster,null);
  assert.deepEqual(priorData.delivery,{});
  await runDispatch();
  assert.equal(emails.length,2);
  const oldSession=cookie;
  cookie='';
  await request(legacy,undefined,401);
  cookie=oldSession;
  await request(legacy+'/send',{channel:'email'});
  await runDispatch();
  assert.equal(emails.length,3);
  assert.ok(emails.at(-1).message.text.includes(priorData.ref));
  assert.equal((await request(legacy)).delivery.email,'accepted');
  assert.equal(created,3);
  console.log('PASS · previous V5 ticket reopens with no new order and sends only on request');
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
    await browserCheck({app,email,code:()=>code,pay,origin,emailOnly});
    assert.equal(messages.length,emailOnly?0:2);
    assert.equal(emails.length,4);
  }
}finally{
  await app.close();await db.end();
}
