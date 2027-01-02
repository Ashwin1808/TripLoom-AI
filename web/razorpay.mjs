// Orders + Standard Checkout. This module only runs in the isolated test profile.
import {createHmac,timingSafeEqual} from 'node:crypto';
import {enqueueTickets} from './ticket-delivery.mjs';
import {db,transaction,limit,fail,digest} from './db.mjs';
import {authenticated} from './auth.mjs';
import {keyId,keySecret,hookSecret,wa,phoneFor} from './office-config.mjs';

const payId=s=>typeof s==='string'&&/^pay_[A-Za-z0-9]{1,60}$/.test(s);
const orderId=s=>typeof s==='string'&&/^order_[A-Za-z0-9]{1,60}$/.test(s);
function signed(secret,data,signature){
  if(typeof signature!=='string'||!/^[a-f0-9]{64}$/.test(signature))return false;
  return timingSafeEqual(createHmac('sha256',secret).update(data).digest(),Buffer.from(signature,'hex'));
}
async function call(path,body){
  try{
    const r=await fetch('https://api.razorpay.com/v1/'+path,{
      method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(9000),
      headers:{Authorization:'Basic '+Buffer.from(keyId+':'+keySecret).toString('base64'),'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined
    });
    if(r.ok)return await r.json();
    await r.body?.cancel();
    if(r.status===401)fail(502,'Razorpay rejected the test keys.');
  }catch(e){if(e.safe)throw e}
  fail(502,'Razorpay could not confirm the request. Check payment status before retrying.');
}
function view(order){
  return {id:order.id,state:order.state,amount:order.paise,currency:'INR',description:order.description,
    order_id:order.gateway_id,key:keyId};
}
async function owned(req){
  await limit('payment:'+req.user.id,45,60);
  const {rows:[order]}=await db.query('SELECT * FROM checkout_orders WHERE owner=$1 AND id::text=$2',
    [req.user.id,req.params.id]);
  if(!order)fail(404,'Order unavailable.');
  return order;
}
async function begin(req){
  await limit('order:'+req.user.id,12,60);
  const kind=req.body?.kind;
  if(!['guide','cinema'].includes(kind))fail(400,'Select a valid item.');
  const optedIn=kind==='cinema'&&req.body?.whatsapp===true;
  if(optedIn&&!phoneFor(req.user))fail(409,'WhatsApp is unavailable. Refresh and try again.');
  const target=optedIn?digest(wa.to):null;
  const {order,fresh}=await transaction(async c=>{
    const sql=kind==='cinema'?
      "SELECT id,paise,title AS label FROM studio_seats WHERE owner=$1 AND id::text=$2 AND NOT confirmed AND expires>clock_timestamp()+interval '15 seconds' FOR UPDATE":
      "SELECT id,paise,sku AS label FROM purchases WHERE owner=$1 AND id::text=$2 AND provider='razorpay' AND status='pending' FOR UPDATE";
    const {rows:[item]}=await c.query(sql,[req.user.id,req.params.id]);
    if(!item)fail(409,'Hold or order unavailable. Refresh your bookings or shop.');
    const {rows:[inserted]}=await c.query(`INSERT INTO checkout_orders(id,owner,kind,paise,description,state,whatsapp_target)
      VALUES($1,$2,$3,$4,$5,'creating',$6) ON CONFLICT(id) DO NOTHING RETURNING *`,
      [item.id,req.user.id,kind,item.paise,(kind==='cinema'?'Test screening · ':'Field guide · ')+item.label,target]);
    if(inserted)return {order:inserted,fresh:true};
    const {rows:[existing]}=await c.query('SELECT * FROM checkout_orders WHERE id=$1 AND owner=$2 AND kind=$3',[item.id,req.user.id,kind]);
    if(!existing)fail(409,'Conflicting order.');
    if(kind==='cinema'&&target!==existing.whatsapp_target)
      await c.query("UPDATE checkout_orders SET whatsapp_target=$2 WHERE id=$1 AND state IN ('creating','pending')",[item.id,target]);
    return {order:existing,fresh:false};
  });
  if(!fresh&&order.state!=='creating')return view(order);
  // Never repeat a POST after an uncertain timeout. Recover by unique receipt.
  const remote=fresh?await call('orders',{amount:order.paise,currency:'INR',receipt:order.id}):
    (await call('orders?receipt='+order.id)).items?.find(o=>o.receipt===order.id);
  if(!remote)fail(409,'Order creation is unconfirmed. Recheck the test dashboard and try again shortly.');
  if(!orderId(remote.id)||remote.receipt!==order.id||remote.amount!==order.paise||remote.currency!=='INR')
    fail(502,'Razorpay returned a mismatched order.');
  const {rows:[linked]}=await db.query(`UPDATE checkout_orders SET gateway_id=$2,
    state=CASE WHEN state='creating' THEN 'pending' ELSE state END,updated=now()
    WHERE id=$1 AND (gateway_id IS NULL OR gateway_id=$2) RETURNING *`,[order.id,remote.id]);
  if(!linked)fail(409,'Order changed. Refresh.');
  return view(linked);
}

// All confirmation paths converge here. The browser and webhook only supply
// identifiers. Fetch the payment independently before taking database locks.
async function settle(order,id,event){
  if(!payId(id))fail(400,'Invalid payment identifier.');
  const p=await call('payments/'+id);
  if(p.id!==id||p.order_id!==order.gateway_id||p.currency!=='INR'||p.amount!==order.paise)
    fail(409,'Payment details do not match this order.');
  const refunded=p.status==='refunded'||p.amount_refunded>0;
  if(!refunded&&['payment.refunded','refund.processed'].includes(event?.kind))
    fail(503,'Refund not yet reflected in the provider payment.');
  if(!refunded&&(p.status!=='captured'||p.captured!==true)){
    if(event)fail(503,'Capture not yet confirmed.');
    return view(order);
  }
  return transaction(async c=>{
    const {rows:[locked]}=await c.query('SELECT * FROM checkout_orders WHERE id=$1 FOR UPDATE',[order.id]);
    if(locked.payment_id&&locked.payment_id!==id)fail(409,'Unexpected second payment. Review the order.');
    if(event){
      const saved=await c.query('INSERT INTO checkout_events(event_id,kind) VALUES($1,$2) ON CONFLICT DO NOTHING',[event.key,event.kind]);
      if(!saved.rowCount)return view(locked);
    }
    if(locked.state==='refunded'||(!refunded&&locked.state!=='pending'))return view(locked);
    let state;
    if(refunded){
      state='refunded';
      if(locked.kind==='cinema')await c.query('DELETE FROM studio_seats WHERE id=$1 AND owner=$2',[locked.id,locked.owner]);
      else await c.query("UPDATE purchases SET status='cancelled' WHERE id=$1 AND owner=$2",[locked.id,locked.owner]);
    }else{
      const sql=locked.kind==='cinema'?
        'UPDATE studio_seats SET confirmed=true WHERE id=$1 AND owner=$2 AND paise=$3 AND NOT confirmed AND expires>clock_timestamp()':
        "UPDATE purchases SET status='paid',paid_at=now() WHERE id=$1 AND owner=$2 AND paise=$3 AND status='pending' AND provider='razorpay'";
      const grant=await c.query(sql,[locked.id,locked.owner,locked.paise]);
      state=grant.rowCount?'paid':'review';
    }
    const {rows:[result]}=await c.query(`UPDATE checkout_orders SET state=$2,payment_id=$3,updated=now()
      WHERE id=$1 RETURNING *`,[locked.id,state,id]);
    if(locked.kind==='cinema'&&state==='paid')await enqueueTickets(c,result);
    if(state==='refunded')await c.query("UPDATE ticket_dispatch SET state='cancelled' WHERE order_id=$1 AND state IN ('sending','queued')",[locked.id]);
    return view(result);
  });
}

export function checkoutRoutes(app){
  const auth={preHandler:authenticated};
  app.post('/api/checkout/:id/start',auth,begin);
  app.post('/api/checkout/:id/verify',auth,async req=>{
    const order=await owned(req);
    const {razorpay_order_id:oid,razorpay_payment_id:pid,razorpay_signature:sig}=req.body||{};
    if(!orderId(order.gateway_id)||oid!==order.gateway_id||!payId(pid)||!signed(keySecret,order.gateway_id+'|'+pid,sig))
      fail(400,'Payment signature rejected.');
    return settle(order,pid);
  });
  app.post('/api/checkout/:id/check',auth,async req=>{
    const order=await owned(req);
    if(!order.gateway_id)return view(order);
    if(order.payment_id)return settle(order,order.payment_id);
    const payments=await call('orders/'+order.gateway_id+'/payments');
    const paid=payments.items?.find(p=>['captured','refunded'].includes(p.status));
    return paid?settle(order,paid.id):view(order);
  });
  app.get('/api/checkout/history',auth,async req=>{
    const {rows}=await db.query(`SELECT id,kind,description,state,created,paise FROM checkout_orders
      WHERE owner=$1 ORDER BY created DESC LIMIT 40`,[req.user.id]);
    return {orders:rows};
  });
  app.register(async hooks=>{
    hooks.removeContentTypeParser('application/json');
    hooks.addContentTypeParser('application/json',{parseAs:'buffer'},(req,raw,done)=>done(null,raw));
    hooks.post('/hooks/razorpay',{bodyLimit:131072},async req=>{
      if(!Buffer.isBuffer(req.body)||!signed(hookSecret,req.body,req.headers['x-razorpay-signature']))
        fail(401,'Webhook signature rejected.');
      let message;
      try{message=JSON.parse(req.body.toString('utf8'))}catch{fail(400,'Invalid webhook.')}
      const kind=message?.event;
      if(!['payment.captured','order.paid','payment.refunded','refund.processed'].includes(kind))return {ignored:true};
      const payment=message.payload?.payment?.entity;
      const pid=payment?.id||message.payload?.refund?.entity?.payment_id;
      if(!payId(pid))fail(400,'Missing payment.');
      const oid=payment?.order_id||(await call('payments/'+pid)).order_id;
      const key=kind+':'+pid;
      if((await db.query('SELECT 1 FROM checkout_events WHERE event_id=$1',[key])).rowCount)return {duplicate:true};
      const {rows:[order]}=await db.query('SELECT * FROM checkout_orders WHERE gateway_id=$1',[oid]);
      if(!order)return {ignored:true};
      await settle(order,pid,{key,kind});
      return {ok:true};
    });
  });
}
