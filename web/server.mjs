import Fastify from 'fastify';
import helmet from '@fastify/helmet';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { db, transaction, limit, fail, initialize } from './db.mjs';
import { routes, authenticated, identify } from './auth.mjs';

const {APP_ORIGIN: origin, PLANNER_URL: planner, INTERNAL_TOKEN: token} = process.env;
const allowed = new Set([origin]);
if (!origin.startsWith('https://')) {
  if (process.env.NODE_ENV === 'production' || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin))
    throw new Error('Use an HTTPS APP_ORIGIN in production.');
  allowed.add(origin.replace('localhost','127.0.0.1'));
}
if (new URL(origin).origin !== origin || !planner || token?.length < 32 || !token)
  throw new Error('Invalid environment');
const daily = Number(process.env.DAILY_LIMIT), globalCap = Number(process.env.GLOBAL_LIMIT);
if (![daily,globalCap].every(n=>Number.isSafeInteger(n) && n>0)) throw new Error('Invalid quota');
const app = Fastify({
  bodyLimit: 8192, requestTimeout: 15000, connectionTimeout: 120000,
  genReqId: () => randomUUID(), requestIdHeader: false
});
await app.register(helmet,{
  contentSecurityPolicy:{useDefaults:false,directives:{
    defaultSrc:["'self'"], baseUri:["'none'"], objectSrc:["'none'"],
    frameAncestors:["'none'"], formAction:["'self'"]
  }},
  strictTransportSecurity: origin.startsWith('https://')
});
const counts = new Map();
app.addHook('onRequest',async (req,reply)=>{
  reply.header('X-Request-Id',req.id).header('Cache-Control','no-store');
  if (!['GET','HEAD'].includes(req.method)) {
    if (!allowed.has(req.headers.origin) || req.headers['x-triploom'] !== '1')
      fail(403,'Request origin rejected.');
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))
      fail(415,'Send JSON.');
  }
});
app.addHook('onResponse',async (req,reply)=>{
  const route = req.routeOptions.url;
  if (!route?.startsWith('/api/')) return;
  const status = reply.statusCode;
  const key = 'route="'+route+'",status="'+status+'"';
  counts.set(key,(counts.get(key)||0)+1);
  console.log(JSON.stringify({id:req.id,route,status,ms:Math.round(reply.elapsedTime)}));
});
app.setErrorHandler((error,req,reply)=>{
  const code = error.statusCode || 500;
  if (code>=500) console.error({id:req.id,code:error.code||code});
  reply.code(code).send({error:error.safe?error.message:code>=500?'Service unavailable. Try again.':'Invalid request.'});
});
app.setNotFoundHandler((req,reply)=>reply.code(404).send({error:'Not found.'}));
for (const [name,type] of Object.entries({'index.html':'text/html; charset=utf-8','site.css':'text/css','compass.svg':'image/svg+xml',
  'client.mjs':'text/javascript','lake.jpg':'image/jpeg','paris.jpg':'image/jpeg','rome.jpg':'image/jpeg','kyoto.jpg':'image/jpeg'})) {
  const file = readFileSync(new URL(name,import.meta.url));
  app.get(name==='index.html'?'/':'/'+name,async (req,reply)=>reply.type(type).send(file));
}
app.get('/healthz',async ()=>({ok:true}));
app.get('/readyz',async (req,reply)=>{
  try {
    const [r] = await Promise.all([fetch(planner+'/readyz',{signal:AbortSignal.timeout(2500)}),db.query('SELECT 1')]);
    if (r.ok) return await r.json();
  } catch {}
  return reply.code(503).send({ok:false});
});
app.get('/metrics',async (req,reply)=>{
  if (req.headers.authorization!=='Bearer '+token) fail(401,'Unauthorized');
  return reply.type('text/plain; version=0.0.4').send(Array.from(counts,([key,n])=>'triploom_requests_total{'+key+'} '+n+'\n').join(''));
});

routes(app);
const auth = {preHandler:authenticated};
const validId = id => typeof id==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
async function owned(id,uid) {
  if (!validId(id)) fail(400,'Invalid trip ID.');
  const {rows} = await db.query(
    'SELECT t.id,t.plan,t.revision,t.updated, COALESCE((SELECT json_agg(m ORDER BY m.revision) FROM '+
    '(SELECT question,answer,revision FROM messages WHERE trip_id=t.id ORDER BY revision DESC LIMIT 40) m),\'[]\') history '+
    'FROM trips t WHERE t.id=$1 AND t.owner=$2',[id,uid]);
  if (!rows.length) fail(404,'Trip not found.');
  return rows[0];
}
app.get('/api/trips',auth,async req=>{
  const offset = Number(req.query.offset || 0);
  if (!Number.isSafeInteger(offset) || offset<0) fail(400,'Invalid offset.');
  return (await db.query("SELECT id,updated,plan->'state' AS state FROM trips WHERE owner=$1 ORDER BY updated DESC LIMIT 21 OFFSET $2",[req.user.id,offset])).rows;
});
app.get('/api/trips/:id',auth,async req=>owned(req.params.id,req.user.id));
app.delete('/api/trips/:id',auth,async req=>{
  if (!validId(req.params.id)) fail(400,'Invalid trip ID.');
  const {rowCount} = await db.query('DELETE FROM trips WHERE id=$1 AND owner=$2',[req.params.id,req.user.id]);
  if (!rowCount) fail(404,'Trip not found.');
  return {ok:true};
});
app.post('/api/chat',auth,async req=>{
  const {message,id,revision} = req.body || {};
  if (typeof message!=='string'||!message.trim()||message.length>600||message.includes('\0'))
    fail(400,'Describe the trip in 1–600 characters.');
  const uid = req.user.id;
  const prev = id === undefined ? null : await owned(id,uid);
  if (prev && prev.revision!==revision) fail(409,'Trip changed. Reopen it from My trips.');
  await limit('burst:'+uid,8,60);
  await limit('day:'+uid,daily,86400);
  await limit('global',globalCap,86400);
  let result;
  try {
    const response = await fetch(planner+'/plan',{
      method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,'X-Request-Id':req.id},
      body:JSON.stringify({message:message.trim(),previous:prev?.plan,history:prev?.history.slice(-3)||[]}),
      signal:AbortSignal.timeout(100000)
    });
    if (response.status===422) fail(422,'Choose Kyoto, Rome, Paris, London, Barcelona or Tokyo for 1–3 days. Use a whole-dollar USD budget.');
    if (response.status===429) fail(429,'Planner busy. Try again in a minute.');
    if (!response.ok) fail(503,'The AI planner is unavailable. Please retry shortly.');
    result = await response.json();
  } catch (error) {
    if (error.safe) throw error;
    fail(503,'Could not reach the planner.');
  }
  // Do not hold a connection while the model is generating.
  if ((await identify(req))?.id!==uid) fail(401,'Session expired.');
  const tripId = await transaction(async c=>{
    const saved = prev ?
      await c.query('UPDATE trips SET plan=$1,revision=revision+1,updated=now() WHERE id=$2 AND owner=$3 AND revision=$4 RETURNING id,revision',
        [result.plan,id,uid,revision]) :
      await c.query('INSERT INTO trips(owner,plan) VALUES ($1,$2) RETURNING id,revision',[uid,result.plan]);
    if (!saved.rowCount) fail(409,'Trip changed. Reopen it from My trips.');
    const row = saved.rows[0];
    await c.query('INSERT INTO messages(trip_id,revision,question,answer) VALUES ($1,$2,$3,$4)',
      [row.id,row.revision,message.trim(),result.answer]);
    return row.id;
  });
  return owned(tripId,uid);
});

await initialize();
for (const signal of ['SIGTERM','SIGINT']) process.once(signal,async ()=>{await app.close();await db.end()});
await app.listen({host:'0.0.0.0',port:8080});
