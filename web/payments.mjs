import {fail} from './db.mjs';
const {RAZORPAY_KEY_ID:key, RAZORPAY_KEY_SECRET:secret} = process.env;
export const provider = key || secret ? 'razorpay' : 'sandbox';
if (provider==='razorpay' && (!key?.startsWith('rzp_test_') || !secret))
  throw Error('Set both Razorpay test credentials. Live charges are disabled.');

export async function paymentLink(path,body) {
  const response = await fetch('https://api.razorpay.com/v1/payment_links'+path,{
    method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(9000),
    headers:{Authorization:'Basic '+Buffer.from(key+':'+secret).toString('base64'),'Content-Type':'application/json'},
    body:body && JSON.stringify(body)
  });
  if (!response.ok) fail(502,'Could not confirm payment. Refresh your order shortly.');
  return response.json();
}

export function validateLink(order,link) {
  if (!/^plink_[a-zA-Z0-9]+$/.test(link?.id) || (order.link_id && link.id!==order.link_id) ||
      link.reference_id!==order.id || link.currency!=='INR' || link.amount!==order.paise ||
      (link.status==='paid' && link.amount_paid!==order.paise))
    fail(502,'Payment details did not match the order.');
  if (['paid','expired','cancelled'].includes(link.status)) return link.status;
  if (!/^https:\/\/(rzp\.io|rzp\.io\.in|razorpay\.com|rzp\.in)\//.test(link.short_url))
    fail(502,'Unrecognized checkout URL.');
  return 'pending';
}
