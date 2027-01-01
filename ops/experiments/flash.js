// Local only. Count a response as useful only when it includes the seat inventory.
import http from 'k6/http';
import {check} from 'k6';
const url=__ENV.BASE_URL || 'http://127.0.0.1:8093';
if(!/^http:\/\/(localhost|127\.0\.0\.1):[0-9]+$/.test(url)) throw Error('Select a local lab');
const rate=Number(__ENV.RATE||50);
if(!Number.isInteger(rate)||rate<1||rate>500) throw Error('Use 1–500 requests per second');
export const options={
  scenarios:{inventory:{executor:'constant-arrival-rate',rate,timeUnit:'1s',duration:'30s',preAllocatedVUs:16,maxVUs:64}},
  thresholds:{http_req_failed:['rate<0.01'],http_req_duration:['p(95)<500'],checks:['rate>0.99'],dropped_iterations:['count==0']}
};
export default function(){
  const r=http.get(url+'/api/walks',{timeout:'3s'});
  check(r,{'public inventory with no private booking':res=>res.status===200 && res.json('walks').length>0 &&
    res.json('walks').every(w=>Array.isArray(w.taken)&&w.mine===null&&w.taken.length<=w.capacity)});
}
