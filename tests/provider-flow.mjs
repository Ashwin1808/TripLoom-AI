// Feed on stdin to node in the local web container (see SHOP.md).
// All outbound calls are replaced before loading the app.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import Fastify from 'fastify';
assert.equal(process.env.NODE_ENV,'development');
Object.assign(process.env,{RESEND_API_KEY:'fake',OTP_FROM:'test@example.test',
  RAZORPAY_KEY_ID:'rzp_test_fixture',RAZORPAY_KEY_SECRET:'fixture'});
let code,link;
global.fetch=async (url,options)=>{
  if (url==='https://api.resend.com/emails') {
    code=JSON.parse(options.body).text.match(/\d{6}/)[0];
    return Response.json({id:randomUUID()});
  }
  assert.ok(url.startsWith('https://api.razorpay.com/v1/payment_links'));
  if(options.method==='POST'){
    const body=JSON.parse(options.body);
    link={...body,id:'plink_'+Date.now(),status:'created',short_url:'https://rzp.io/l/test'};
    return Response.json(link);
  }
  return Response.json({...link,status:'paid',amount_paid:link.amount});
};
const {shop}=await import('./shop.mjs');
const {db,digest}=await import('./db.mjs');
const id=randomUUID(),session=randomUUID(),app=Fastify();
shop(app);
async function post(path,body){
  const r=await app.inject({url:'/api/shop/'+path,method:'POST',payload:body,headers:{cookie:'triploom='+session}});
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
} finally {
  await db.query('DELETE FROM users WHERE id=$1',[id]);
  await app.close();
  await db.end();
}
