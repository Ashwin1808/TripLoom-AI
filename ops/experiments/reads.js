import http from 'k6/http';
import { check, fail } from 'k6';
import crypto from 'k6/crypto';
import encoding from 'k6/encoding';

const base = __ENV.BASE_URL || 'http://127.0.0.1:8080';
if (!/^http:\/\/(127\.0\.0\.1|localhost):[0-9]+$/.test(base)) throw Error('Use the local lab');
export const options = {
  scenarios:{reads:{executor:'constant-arrival-rate',rate:10,timeUnit:'1s',duration:'30s',preAllocatedVUs:12,maxVUs:12}},
  thresholds:{'http_req_duration{operation:trips}':['p(95)<500'], http_req_failed:['rate<0.01'],
              checks:['rate>0.99'],dropped_iterations:['count==0']},
  discardResponseBodies:false
};
function headers(session) {
  const h={'Content-Type':'application/json',Origin:base,'X-Triploom':'1'};
  if (session) h.Cookie='triploom='+session;
  return {headers:h, redirects:0};
}
export function setup() {
  const password=encoding.b64encode(crypto.randomBytes(24),'rawurl');
  const creds={username:'perf_'+encoding.b64encode(crypto.randomBytes(10),'rawurl').replace(/[^a-z0-9]/gi,'_'),password};
  const r=http.post(base+'/api/register',JSON.stringify(creds),headers());
  if (r.status!==200) fail('Registration failed. Check local rate limits.');
  return {password,session:r.cookies.triploom[0].value};
}
export default function (data) {
  const params=headers(data.session);
  params.tags={operation:'trips'};
  const r=http.get(base+'/api/trips',params);
  check(r,{'Read own trip list':r=>r.status===200 && Array.isArray(r.json())});
}
export function teardown(data) {
  const r=http.del(base+'/api/account',JSON.stringify({password:data.password}),headers(data.session));
  check(r,{'Disposable account deleted':r=>r.status===200});
}
