import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

test('test profile requires separate secrets, a test key and local origin',async()=>{
  const defaults={NODE_ENV:'development',OFFICE_MODE:'test',APP_ORIGIN:'http://localhost:8094',
    RESEND_API_KEY:'fixture',OTP_FROM:'from@example.test',BOX_LOGIN_EMAIL:'user@example.test',
    LOGIN_OTP_SECRET:randomUUID(),BOX_WEBHOOK_SECRET:randomUUID(),BOX_KEY_SECRET:randomUUID(),
    BOX_KEY_ID:'rzp_test_Example',INTERNAL_TOKEN:randomUUID()};
  async function check(patch){
    Object.assign(process.env,defaults,patch);
    const {validateConfig}=await import('../web/office-config.mjs?'+randomUUID());
    validateConfig();
  }
  await check({});
  for(const patch of [{BOX_KEY_ID:'rzp_live_Example'},{OFFICE_MODE:'live'},{NODE_ENV:'production'},
    {APP_ORIGIN:'https://example.test'},{RESEND_API_KEY:''},{BOX_KEY_SECRET:defaults.LOGIN_OTP_SECRET}]){
    await assert.rejects(check(patch));
  }
});
