import {randomInt,randomUUID,createHmac,timingSafeEqual} from 'node:crypto';
import {db,limit,transaction,fail} from './db.mjs';
import {validEmail,otpSecret,inboxes} from './office-config.mjs';

function proof(id,code){
  return createHmac('sha256',otpSecret).update('login|'+id+'|'+code).digest();
}
async function deliver(email,id,code){
  const response=await fetch('https://api.resend.com/emails',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(9000),
    headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':id},
    body:JSON.stringify({from:process.env.OTP_FROM,to:[email],subject:'Your Triploom sign-in code',
      text:'Your Triploom sign-in code is '+code+'. It expires in five minutes. Never share it. If you did not request it, ignore this email.'})
  });
  if(!response.ok||!(await response.json()).id)throw Error('Delivery failed');
}
export function otpRoutes(app,{random,issue,cookie,sessionSeconds,digest}){
  app.post('/api/otp/start',async req=>{
    const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
    if(!validEmail(email))fail(400,'Enter a valid email address.');
    await limit('mail-ip:'+req.ip,20,600);
    if(!inboxes.includes(email))fail(403,'Use the inbox registered for this local test.');
    await limit('mail-wait:'+email,1,60);
    await limit('mail-day:'+email,12,86400);
    await limit('mail-global',120,60);
    const id=randomUUID(),code=String(randomInt(1000000)).padStart(6,'0');
    await db.query(`INSERT INTO login_codes(id,email,proof,expires) VALUES($1,$2,$3,now()+interval '5 minutes')
      ON CONFLICT(email) DO UPDATE SET id=excluded.id,proof=excluded.proof,expires=excluded.expires,attempts=0`,
      [id,email,proof(id,code).toString('hex')]);
    try{await deliver(email,id,code)}
    catch{
      await db.query('DELETE FROM login_codes WHERE id=$1',[id]);
      fail(503,'Unable to send a code. Try again in a minute.');
    }
    return {id};
  });
  app.post('/api/otp/verify',async(req,reply)=>{
    const {id,code}=req.body||{};
    if(typeof id!=='string'||!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)||
       typeof code!=='string'||!/^\d{6}$/.test(code))fail(400,'Enter your six-digit sign-in code.');
    await limit('verify-ip:'+req.ip,60,600);
    const key=random();
    const username=await transaction(async c=>{
      const {rows:[challenge]}=await c.query(`SELECT email,proof FROM login_codes
        WHERE id=$1 AND expires>clock_timestamp() AND attempts<5 FOR UPDATE`,[id]);
      if(!challenge||!inboxes.includes(challenge.email))return;
      if(!timingSafeEqual(Buffer.from(challenge.proof,'hex'),proof(id,code))){
        // Return normally so the failed attempt commits.
        await c.query('UPDATE login_codes SET attempts=attempts+1 WHERE id=$1',[id]);
        return;
      }
      await c.query('DELETE FROM login_codes WHERE id=$1',[id]);
      const {rows:[user]}=await c.query(`INSERT INTO users(username,verified_email,password_hash,recovery_hash)
        VALUES($1,$2,'email-only',$3) ON CONFLICT(verified_email) DO UPDATE SET verified_email=excluded.verified_email
        RETURNING id,username`,['member_'+randomUUID().replaceAll('-','').slice(0,22),challenge.email,digest(random())]);
      await issue(c,user.id,key,true);
      return user.username;
    });
    if(!username)fail(401,'Invalid, used or expired code. Request a new one if needed.');
    reply.header('Set-Cookie',cookie(key,sessionSeconds));
    return {username};
  });
}
