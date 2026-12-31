// No external calls. Exercise provider response validation with a fake transport.
import assert from 'node:assert/strict';
process.env.RAZORPAY_KEY_ID='rzp_test_fixture';
process.env.RAZORPAY_KEY_SECRET='fixture';
const {paymentLink,validateLink}=await import('../web/payments.mjs');
const order={id:'00000000-0000-0000-0000-000000000001',paise:24900};
const created={id:'plink_abc123',amount:order.paise,reference_id:order.id,currency:'INR',
  short_url:'https://rzp.io/l/abc123',status:'created'};
const paid={...created,status:'paid',amount_paid:order.paise};
global.fetch=async (url,options)=>{
  assert.equal(options.headers.Authorization,'Basic '+Buffer.from('rzp_test_fixture:fixture').toString('base64'));
  if (options.method==='POST') {
    assert.equal(url,'https://api.razorpay.com/v1/payment_links');
    assert.equal(JSON.parse(options.body).amount,24900);
    return Response.json(created);
  }
  assert.equal(url,'https://api.razorpay.com/v1/payment_links/plink_abc123');
  return Response.json(paid);
};
assert.equal(validateLink(order,await paymentLink('',{amount:order.paise})),'pending');
assert.throws(()=>validateLink(order,{...created,short_url:'https://rzp.io.example.org/l/abc123'}));
order.link_id=created.id;
assert.equal(validateLink(order,await paymentLink('/'+order.link_id)),'paid');
for(const change of [{amount:1},{currency:'USD'},{reference_id:'wrong'},{amount_paid:5},{id:'plink_other'}])
  assert.throws(()=>validateLink(order,{...paid,...change}));
console.log('PASS Razorpay fixture checks');
