import {otpRoutes} from './otp.mjs';
import {emailLogin,mode,inboxes} from './office-config.mjs';
import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { db, digest, fail, limit, transaction } from './db.mjs';

const derive = promisify(argon2);
const random = () => randomBytes(32).toString('base64url');
const sessionSeconds = 7*24*3600;
const secure = process.env.APP_ORIGIN.startsWith('https://');
const name = emailLogin ? (secure?'__Host-triploom-email':'triploom_email_'+new URL(process.env.APP_ORIGIN).port) : secure ? "__Host-triploom" : "triploom_"+new URL(process.env.APP_ORIGIN).port;
const cookie = (value,ttl) => name+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+ttl+(secure?'; Secure':'');
let hashing = 0;

async function hash(password, salt = random()) {
  if (hashing >= 4) fail(503,'Login is busy. Please try again.');
  hashing++;
  try {
    const buffer = await derive('argon2id',{
      message: Buffer.from(password), nonce: Buffer.from(salt,'base64url'),
      parallelism: 1, memory: 65536, passes: 3, tagLength: 32
    });
    return ['argon2id-v1',salt,buffer.toString('base64url')].join(':');
  } finally { hashing--; }
}

const dummy = await hash(random());
async function matches(input, stored = dummy) {
  const candidate = await hash(input,stored.split(':')[1]);
  return timingSafeEqual(Buffer.from(candidate),Buffer.from(stored));
}

function token(req) {
  const part = (req.headers.cookie || '').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='));
  return part?.slice(name.length+1) || '';
}
export async function identify(req) {
  if (!token(req)) return null;
  const {rows} = await db.query('SELECT id,username,verified_email FROM users JOIN sessions ON owner=id WHERE token_hash=$1 AND expires>now() AND via_email=$2 AND (NOT $2 OR verified_email=ANY($3::text[]))', [digest(token(req)),emailLogin,inboxes]);
  return rows[0] || null;
}
export async function authenticated(req) {
  req.user = await identify(req);
  if (!req.user) fail(401,'Please sign in to continue.');
}

async function issue(client, owner, key,email=false) {
  await client.query('INSERT INTO sessions(token_hash,owner,expires,via_email) VALUES($1,$2,now()+make_interval(secs=>$3),$4)',
    [digest(key),owner,sessionSeconds,email]);
}

function credentials(body) {
  if (typeof body?.username !== 'string' || !/^[a-zA-Z0-9_]{3,32}$/.test(body.username))
    fail(400,'Use 3–32 letters, numbers or underscores for your username.');
  if (typeof body.password !== 'string' || body.password.trim().length<12 || body.password.length>128 || body.password.includes('\0'))
    fail(400,'Use a password with 12–128 characters.');
  return {username:body.username.toLowerCase(),password:body.password};
}

export function routes(app) {
  app.decorateRequest('user',null);
  app.get('/api/me', async req => ({version:emailLogin?6:4,emailLogin,officeMode:mode,hosted:process.env.AI_PROVIDER==="openai",username:(await identify(req))?.username ?? null}));
  if(emailLogin)otpRoutes(app,{random,issue,cookie,sessionSeconds,digest});
  else for (const action of ['register','login','recover']) {
    app.post('/api/'+action, async (req,reply) => {
      await limit('auth-ip:'+req.ip, 25, 600);
      const {username,password} = credentials(req.body);
      await limit('auth-name:'+username, 10, 600);
      const key = random();
      const recovery = random();
      let result;
      if (action === 'login') {
        const {rows:[user]} = await db.query('SELECT id,password_hash FROM users WHERE username=$1 AND verified_email IS NULL',[username]);
        if (!await matches(password,user?.password_hash) || !user)
          fail(401,'Invalid username or password.');
        await transaction(async c => {
          // A concurrent recovery must invalidate logins using the old hash.
          const locked = await c.query('SELECT id FROM users WHERE id=$1 AND password_hash=$2 FOR UPDATE',[user.id,user.password_hash]);
          if (!locked.rowCount) fail(401,'Please sign in again.');
          await issue(c,user.id,key);
        });
        result = {username};
      } else {
        const encoded = await hash(password);
        await transaction(async c => {
          let row;
          if (action === 'register') {
            row = await c.query('INSERT INTO users(username,password_hash,recovery_hash) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id',
              [username,encoded,digest(recovery)]);
            if (!row.rowCount) fail(409,'Username unavailable.');
          } else {
            if (typeof req.body.code !== 'string') fail(400,'Enter your recovery code.');
            row = await c.query('UPDATE users SET password_hash=$1,recovery_hash=$2 WHERE username=$3 AND recovery_hash=$4 AND verified_email IS NULL RETURNING id',
              [encoded,digest(recovery),username,digest(req.body.code.trim())]);
            if (!row.rowCount) fail(401,'Invalid username or recovery code.');
            await c.query('DELETE FROM sessions WHERE owner=$1',[row.rows[0].id]);
          }
          await issue(c,row.rows[0].id,key);
        });
        result = {username,recovery};
      }
      reply.header('Set-Cookie',cookie(key,sessionSeconds));
      return result;
    });
  }
  app.post('/api/logout',async (req,reply) => {
    await db.query('DELETE FROM sessions WHERE token_hash=$1',[digest(token(req))]);
    reply.header('Set-Cookie',cookie('',0));
    return {ok:true};
  });
  if(!emailLogin)app.delete('/api/account',{preHandler:authenticated},async (req,reply) => {
    await limit('delete:'+req.user.id,5,600);
    const {rows:[user]} = await db.query('SELECT password_hash FROM users WHERE id=$1',[req.user.id]);
    if (typeof req.body?.password!=='string' || !await matches(req.body.password,user?.password_hash) || !user)
      fail(401,'Incorrect password.');
    const gone = await db.query('DELETE FROM users WHERE id=$1 AND password_hash=$2',[req.user.id,user.password_hash]);
    if (!gone.rowCount) fail(409,'Account changed. Please sign in again.');
    reply.header('Set-Cookie',cookie('',0));
    return {ok:true};
  });
}

export const sessionHash = req=>digest(token(req));
