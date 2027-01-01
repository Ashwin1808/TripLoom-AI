// Feed on stdin to node in the local web container (see SHOP.md).
// All outbound calls are replaced before loading the app.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import Fastify from 'fastify';
assert.equal(process.env.NODE_ENV,'development');
Object.assign(process.env,{RESEND_API_KEY:'fake',OTP_FROM:'test@example.test',
  RAZORPAY_KEY_ID:'rzp_test_fixture',RAZORPAY_KEY_SECRET:'fixture'});
let code,link,wrong=false,creates=0;
global.fetch=async (url,options)=>{
  if (url==='https://api.resend.com/emails') {
    code=JSON.parse(options.body).text.match(/\d{6}/)[0];
    return Response.json({id:randomUUID()});
  }
  assert.ok(url.startsWith('https://api.razorpay.com/v1/payment_links'));
  if(options.method==='POST'){
    creates++;
    const body=JSON.parse(options.body);
    link={...body,id:'plink_'+Date.now(),status:'created',short_url:'https://rzp.io/l/test'};
    return Response.json(link);
  }
  return Response.json({...link,status:'paid',amount_paid:wrong?1:link.amount});
};
const {shop}=await import('./shop.mjs');
const {db,digest}=await import('./db.mjs');
const id=randomUUID(),session=randomUUID(),app=Fastify();
shop(app);
const {bookingRoutes}=await import('./booking.mjs');
bookingRoutes(app);
async function ticket(path,body={},status=200){
  const r=await app.inject({url:'/api/'+path,method:'POST',payload:body,
    headers:{cookie:'triploom_'+new URL(process.env.APP_ORIGIN).port+'='+session}});
  assert.equal(r.statusCode,status,r.body);
  return r.json();
}
async function post(path,body){
  const r=await app.inject({url:'/api/shop/'+path,method:'POST',payload:body,headers:{cookie:'triploom_'+new URL(process.env.APP_ORIGIN).port+'='+session}});
  assert.equal(r.statusCode,200,r.body);
  return r.json();
}
try {
  await db.query("INSERT INTO users(id,username,password_hash,recovery_hash) VALUES ($1,$2,'fixture','fixture')",[id,'fixture-'+id]);
  await db.query("INSERT INTO sessions VALUES($1,$2,now()+interval '1 minute')",[digest(session),id]);
  const challenge=await post('code',{sku:'paris',email:'fixture@example.test'});
  const order=await post('verify',{id:challenge.id,code});
  assert.equal(order.status,'pending');
  assert.equal(order.paise,19900);
  assert.equal((await post('orders/'+order.id,{simulate:true})).status,'paid');
  assert.equal((await post('orders/'+order.id,{})).status,'paid');
  console.log('PASS mocked email and Razorpay with PostgreSQL persistence');
  const {rows:shows}=await db.query("SELECT * FROM departures WHERE film IS NOT NULL AND starts>now()+interval '2 hours' ORDER BY starts LIMIT 2");
  for(const [i,show] of shows.entries()){
    const hold=await ticket('walks/'+show.id+'/hold',{key:randomUUID()});
    const path='bookings/'+hold.id+'/pay';
    const order=await ticket(path,{paise:1,simulate:true});
    assert.equal(order.status,'pending');
    assert.equal(link.amount,show.paise);
    wrong=true;
    await ticket(path,{},502);
    wrong=false;
    if(i) await db.query("UPDATE bookings SET expires=now()-interval '1 minute' WHERE id=$1",[hold.id]);
    for(let j=0;j<2;j++)assert.equal((await ticket(path)).status,i?'review':'paid');
    const {rows:[b]}=await db.query("SELECT state FROM bookings WHERE id=$1",[hold.id]);
    assert.equal(b.state==='confirmed',!i);
  }
  assert.equal(creates,3);
  console.log('PASS mocked Razorpay cinema, amount mismatch, duplicate status and late settlement');
} finally {
  await db.query('DELETE FROM users WHERE id=$1',[id]);
  await app.close();
  await db.end();
}
