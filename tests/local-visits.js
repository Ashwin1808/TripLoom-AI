// Execute using k6. This intentionally avoids provider traffic and mutations.
import http from 'k6/http';
import {check} from 'k6';
export const options={
  scenarios:{visits:{executor:'shared-iterations',vus:25,iterations:1000,maxDuration:'3m'}},
  thresholds:{checks:['rate==1'],http_req_failed:['rate==0'],iterations:['count==1000']},
  maxRedirects:0
};
const base=__ENV.BASE_URL||'http://127.0.0.1:8094';
if(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base))throw Error('Use localhost');
export default function(){
  const home=http.get(base+'/');
  check(home,{'html':r=>r.status===200&&r.body.includes('id="emailLogin"')});
  const session=http.get(base+'/api/me');
  check(session,{'test mode':r=>r.status===200&&r.json('officeMode')==='test'&&r.json('username')===null});
  const database=http.get(base+'/serving');
  check(database,{'database':r=>r.status===200&&r.json('ok')===true});
}
