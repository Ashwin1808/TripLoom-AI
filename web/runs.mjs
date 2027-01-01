import {Counter,Gauge,Histogram} from 'prom-client';
import {db,transaction,fail} from './db.mjs';
import {sessionHash} from './auth.mjs';
import {traceHeaders} from './telemetry.mjs';

const count=new Counter({name:'triploom_agent_events_total',help:'Agent job transitions on this replica',labelNames:['event']});
const latency=new Histogram({name:'triploom_agent_completion_seconds',help:'Submission through durable commit',buckets:[2,5,10,20,40,60,90,120,240,480]});
new Gauge({name:'triploom_agent_pending',help:'Unfinished jobs across all replicas. Aggregate using max.',async collect(){
  const {rows:[r]}=await db.query("SELECT count(*) FROM agent_runs WHERE state IN ('queued','retry','running')");
  this.set(Number(r.count));
}});
const fields='id,state,attempt,created,result,error';
const uuid=value=>typeof value==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
const maxPending=Number(process.env.MAX_PENDING||24);
if (!Number.isSafeInteger(maxPending)||maxPending<1) throw Error('Invalid MAX_PENDING');

export function registerRuns(app,auth,{validate,charge,generate,save}) {
  app.post('/api/runs',auth,async (req,reply)=>{
    const {key,message,id,revision}=req.body||{};
    if (!uuid(key)) fail(400,'Supply a unique request key.');
    const user=req.user.id, payload={message,id,revision};
    const run=await transaction(async c=>{
      // Serialize only the admission check, never the model call.
      await c.query('SELECT pg_advisory_xact_lock(300982)');
      const {rows:[prior]}=await c.query('SELECT '+fields+',payload=$2::jsonb AS matches FROM agent_runs WHERE id=$1 AND owner=$3',[key,payload,user]);
      if (prior) {
        if (!prior.matches) fail(409,'Request key already used.');
        return prior;
      }
      validate(payload);
      const {rows:[q]}=await c.query("SELECT count(*) AS depth,count(*) FILTER (WHERE owner=$1) AS mine FROM agent_runs WHERE state IN ('queued','retry','running')",[user]);
      if (Number(q.depth)>=maxPending || Number(q.mine)>=2) fail(429,'Queue full. Try again in 30 seconds.');
      await charge(user,c);
      const {rows:[r]}=await c.query('INSERT INTO agent_runs(id,owner,session_hash,payload,carrier) VALUES($1,$2,$3,$4,$5) RETURNING '+fields,
        [key,user,sessionHash(req),payload,traceHeaders(req)]);
      return r;
    });
    return reply.code(202).send(run);
  });
  app.get('/api/runs/:id',auth,async req=>{
    if (!uuid(req.params.id)) fail(404,'Run unavailable.');
    const {rows:[r]}=await db.query('SELECT '+fields+' FROM agent_runs WHERE id=$1 AND owner=$2',[req.params.id,req.user.id]);
    if (!r) fail(404,'Run unavailable.');
    return r;
  });
  app.delete('/api/runs/:id',auth,async req=>{
    if (!uuid(req.params.id)) fail(404,'Run unavailable.');
    const r=await db.query("UPDATE agent_runs SET state='cancelled' WHERE id=$1 AND owner=$2 AND state IN ('queued','running','retry')",[req.params.id,req.user.id]);
    if (!r.rowCount) fail(409,'Run already finished or unavailable.');
    return {ok:true};
  });

  async function work(){
    // available doubles as a lease deadline. Incrementing attempt fences stale workers.
    const {rows:[run]}=await db.query(`WITH next AS (
      SELECT id FROM agent_runs WHERE state IN ('queued','retry','running') AND available<=now()
      ORDER BY available,created FOR UPDATE SKIP LOCKED LIMIT 1)
      UPDATE agent_runs j SET state='running',attempt=attempt+1,available=now()+interval '115 seconds'
      FROM next WHERE j.id=next.id RETURNING j.*`);
    if(!run) return false;
    const {id,owner,attempt,payload}=run;
    const event=state=>{
      count.labels(state).inc();
      console.log({event:'agent',id,attempt,state});
    };
    event('started');
    async function checkSession(c){
      if (!(await c.query('SELECT 1 FROM sessions WHERE token_hash=$1 AND owner=$2 AND expires>now()',[run.session_hash,owner])).rowCount)
        fail(401,'Session expired. Please sign in again.');
    }
    try {
      if(attempt>3) fail(409,'Worker restart limit reached. Submit again.');
      await checkSession(db);
      // A dead network can take the entire generation timeout. Bound the preflight separately.
      try {
        const live=await fetch(process.env.PLANNER_URL+'/healthz',{signal:AbortSignal.timeout(2500)});
        await live.body?.cancel();
        if(!live.ok) throw Error();
      } catch {
        fail(503,'The planner is offline. Check its health and try again.');
      }
      const result=await generate(owner,payload,id,run.carrier);
      const committed=await transaction(async c=>{
        const active=await c.query("SELECT id FROM agent_runs WHERE id=$1 AND attempt=$2 AND state='running' FOR UPDATE",[id,attempt]);
        if(!active.rowCount) return false;
        await checkSession(c);
        const trip=await save(c,owner,payload,result);
        await c.query("UPDATE agent_runs SET state='done',result=$2,error=NULL WHERE id=$1",[id,trip]);
        return true;
      });
      if(committed){
        event('done');
        latency.observe(Math.max(0,(Date.now()-run.created.getTime())/1000));
      }
    } catch(e) {
      const retry=attempt<3 && (!e.safe || e.statusCode===429 || e.statusCode>=500);
      const state=retry?'retry':'failed';
      const changed=await db.query(`UPDATE agent_runs SET state=$3,available=now()+make_interval(secs=>$4),error=$5
        WHERE id=$1 AND attempt=$2 AND state='running'`,[id,attempt,state,attempt*5,e.safe?e.message:'Planner unavailable. Retry later.']);
      if(changed.rowCount) event(state);
    }
    return true;
  }
  let timer,stopping=false,current;
  async function tick(){
    let found=false;
    try {found=await work()} catch(e){console.error({event:'agent-poll',code:e.code})}
    if(!stopping) timer=setTimeout(()=>{current=tick()},found?20:850);
  }
  app.addHook('onReady',async()=>{current=tick()});
  app.addHook('onClose',async()=>{stopping=true;clearTimeout(timer);await current});
}
