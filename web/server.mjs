import {office,validateConfig} from './office-config.mjs';
import {ticketRoutes} from './ticket-delivery.mjs';
import {checkoutRoutes} from './razorpay.mjs';
import {liveCinema} from './live.mjs';
import { bookingRoutes } from './booking.mjs';
import {registerRuns} from './runs.mjs';
import { shop } from './shop.mjs';
import { instrument, traceHeaders } from './telemetry.mjs';
import Fastify from 'fastify';
import helmet from '@fastify/helmet';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { db, transaction, limit, fail, initialize } from './db.mjs';
import { routes, authenticated, identify } from './auth.mjs';

const {APP_ORIGIN: origin, PLANNER_URL: planner, INTERNAL_TOKEN: token} = process.env;
validateConfig();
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
    defaultSrc:["'self'"], imgSrc:["'self'",'https://cdn.district.in','https://b.zmtcdn.com'], baseUri:["'none'"], objectSrc:["'none'"],
    ...(office?{
      scriptSrc:["'self'",'https://checkout.razorpay.com'],
      connectSrc:["'self'",'https://*.razorpay.com'],
      frameSrc:['https://*.razorpay.com','https://www.youtube-nocookie.com'],
      styleSrc:["'self'","'unsafe-inline'"],
      imgSrc:["'self'",'data:','https://cdn.district.in','https://b.zmtcdn.com','https://*.razorpay.com','https://image.tmdb.org']
    }:{}),
    frameAncestors:["'none'"], formAction:["'self'"]
  }},
  crossOriginOpenerPolicy:office?{policy:'same-origin-allow-popups'}:true,
  strictTransportSecurity: origin.startsWith('https://')
});
instrument(app);
app.addHook('onRequest',async (req,reply)=>{
  reply.header('X-Request-Id',req.id).header('Cache-Control','no-store');
  if (!['GET','HEAD'].includes(req.method)) {
    if(office&&req.method==='POST'&&req.routeOptions.url==='/hooks/razorpay')return;
    if (!allowed.has(req.headers.origin) || req.headers['x-triploom'] !== '1')
      fail(403,'Request origin rejected.');
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))
      fail(415,'Send JSON.');
  }
});
app.setErrorHandler((error,req,reply)=>{
  const code = error.statusCode || 500;
  if(code===429) reply.header('Retry-After',String(error.retry||30));
  if (code>=500) console.error({id:req.id,code:error.code||code});
  reply.code(code).send({error:error.safe?error.message:code>=500?'Service unavailable. Try again.':'Invalid request.'});
});
app.setNotFoundHandler((req,reply)=>reply.code(404).send({error:'Not found.'}));
for (const [name,type] of Object.entries({'index.html':'text/html; charset=utf-8','site.css':'text/css','inter.woff2':'font/woff2','compass.svg':'image/svg+xml',
  'movie.mjs':'text/javascript','checkout.mjs':'text/javascript','listings.mjs':'text/javascript','boxoffice.mjs':'text/javascript','walks.mjs':'text/javascript','store.mjs':'text/javascript','client.mjs':'text/javascript','lake.jpg':'image/jpeg','paris.jpg':'image/jpeg','rome.jpg':'image/jpeg','kyoto.jpg':'image/jpeg'})) {
  const file = readFileSync(new URL(name,import.meta.url));
  app.get(name==='index.html'?'/':'/'+name,async (req,reply)=>reply.type(type).send(file));
}
// Serve only allowlisted artwork cached at setup. No arbitrary external URLs.
const artwork=JSON.parse(readFileSync(new URL('art/sources.json',import.meta.url),'utf8'));
for(const key of Object.keys(artwork)){
  const format=['webp','jpg'].find(ext=>existsSync(new URL('art/'+key+'.'+ext,import.meta.url)));
  const bytes=format && readFileSync(new URL('art/'+key+'.'+format,import.meta.url));
  app.get('/art/'+key,async(req,reply)=>{
    if(!bytes) return reply.code(404).send({error:'Artwork unavailable.'});
    return reply.header('Cache-Control','public, max-age=86400').type(format==='webp'?'image/webp':'image/jpeg').send(bytes);
  });
}
app.get('/healthz',async ()=>({ok:true}));
// History and sign-in remain available during a planning outage.
app.get('/serving',async (req,reply)=>{
  try { await db.query('SELECT 1'); return {ok:true}; }
  catch { return reply.code(503).send({ok:false}); }
});
app.get('/readyz',async (req,reply)=>{
  try {
    const [r] = await Promise.all([fetch(planner+'/readyz',{signal:AbortSignal.timeout(2500)}),db.query('SELECT 1')]);
    if (r.ok) return await r.json();
  } catch {}
  return reply.code(503).send({ok:false});
});
routes(app);
shop(app);
if(office){checkoutRoutes(app);ticketRoutes(app)}
else bookingRoutes(app,charge);
liveCinema(app,charge);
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
const destinations=new Set(JSON.parse(readFileSync(new URL('guides.json',import.meta.url))).map(g=>g.sku));
const aliases={bangalore:'bengaluru',madras:'chennai',bombay:'mumbai',cochin:'kochi',calcutta:'kolkata',mysore:'mysuru',udhagamandalam:'ooty'};
app.get('/api/destinations',async()=>[...destinations]);
function validate({message,id,revision}) {
  if (typeof message!=='string'||!message.trim()||message.length>600||message.includes('\0'))
    fail(400,'Describe the trip in 1–600 characters.');
  if (id!==undefined && (!validId(id)||!Number.isSafeInteger(revision))) fail(400,'Invalid trip revision.');
  if (id===undefined && !message.toLowerCase().split(/[^a-z]+/).some(word=>destinations.has(word)||Object.hasOwn(aliases,word)))
    fail(422,'Choose a listed city. Try Chennai, Ooty, Paris or Bengaluru.');
}
async function charge(uid,c){
  await limit('burst:'+uid,8,60,c);
  await limit('day:'+uid,daily,86400,c);
  await limit('global',globalCap,86400,c);
}
async function generate(uid,{message,id,revision},requestId,carrier){
  const prev=id===undefined?null:await owned(id,uid);
  if(prev && prev.revision!==revision) fail(409,'Trip changed. Reopen it from My trips.');
  let result;
  try {
    const response = await fetch(planner+'/plan',{
      method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,'X-Request-Id':requestId,...carrier},
      body:JSON.stringify({message:message.trim().replace(/\b[a-z]+\b/gi,word=>Object.hasOwn(aliases,word.toLowerCase())?aliases[word.toLowerCase()]:word),previous:prev?.plan,history:prev?.history.slice(-3)||[]}),
      signal:AbortSignal.timeout(100000)
    });
    if (response.status===422) fail(422,'Use one supported destination, 1–3 days and a whole USD or INR amount.');
    if (response.status===429) fail(429,'Planner busy. Try again in a minute.');
    if (!response.ok) fail(503,'The AI planner is unavailable. Please retry shortly.');
    result = await response.json();
  } catch (error) {
    if (error.safe) throw error;
    fail(503,'Could not reach the planner.');
  }
  return result;
}
async function save(c,uid,{message,id,revision},result){
    const saved = id !== undefined ?
      await c.query('UPDATE trips SET plan=$1,revision=revision+1,updated=now() WHERE id=$2 AND owner=$3 AND revision=$4 RETURNING id,revision',
        [result.plan,id,uid,revision]) :
      await c.query('INSERT INTO trips(owner,plan) VALUES ($1,$2) RETURNING id,revision',[uid,result.plan]);
    if (!saved.rowCount) fail(409,'Trip changed. Reopen it from My trips.');
    const row = saved.rows[0];
    await c.query('INSERT INTO messages(trip_id,revision,question,answer) VALUES ($1,$2,$3,$4)',
      [row.id,row.revision,message.trim(),result.answer]);
    return row.id;
}
registerRuns(app,auth,{validate,charge,generate,save});
app.post('/api/chat',auth,async req=>{
  const uid=req.user.id, payload=req.body||{};
  validate(payload);
  await transaction(c=>charge(uid,c));
  const result=await generate(uid,payload,req.id,traceHeaders(req));
  if ((await identify(req))?.id!==uid) fail(401,'Session expired.');
  return owned(await transaction(c=>save(c,uid,payload,result)),uid);
});
app.post('/api/trips/:id/switch',auth,async req=>{
  const uid=req.user.id,id=req.params.id;
  const row=await owned(id,uid);
  if(req.body?.revision!==row.revision || !row.plan.alternative) fail(409,'Reopen the latest trip.');
  const {alternative,route,total,notes,...base}=row.plan;
  const plan={...base,...alternative,selected:'traveler',alternative:{route,total,notes,state:base.state}};
  await transaction(c=>save(c,uid,{id,revision:row.revision,message:'Use the alternate route'},
    {plan,answer:'Saved your choice. You can switch back at any time.'}));
  return owned(id,uid);
});

await initialize();
for (const signal of ['SIGTERM','SIGINT']) process.once(signal,async ()=>{await app.close();await db.end()});
export {app};
if(import.meta.main)await app.listen({host:'0.0.0.0',port:8080});
