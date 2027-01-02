// All credentials stay on the server. Never infer permission to charge from a key.
export const mode=process.env.OFFICE_MODE || 'off';
export const office=mode!=='off';
export const emailLogin=office;
export const allowedInbox=process.env.BOX_LOGIN_EMAIL?.trim().toLowerCase();
export const keyId=process.env.BOX_KEY_ID;
export const keySecret=process.env.BOX_KEY_SECRET;
export const hookSecret=process.env.BOX_WEBHOOK_SECRET;
export const otpSecret=process.env.LOGIN_OTP_SECRET;
export const validEmail=s=>typeof s==='string' && s.length<=254 &&
  /^[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,63}$/.test(s) && !s.includes('..');
export function validateConfig(){
  if(!['off','test'].includes(mode))throw Error('Only local Razorpay test mode is supported.');
  if(process.env.NODE_ENV==='production')throw Error('This build is for local verification only.');
  if(!office)return;
  if(process.env.NODE_ENV!=='development'||!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(process.env.APP_ORIGIN))
    throw Error('Localhost is required.');
  if(!process.env.RESEND_API_KEY || !validEmail(process.env.OTP_FROM) || !(otpSecret?.length>=32) || !validEmail(allowedInbox))
    throw Error('Configure Resend, a sender, an authorized test inbox and LOGIN_OTP_SECRET.');
  if(!/^rzp_test_[A-Za-z0-9]+$/.test(keyId||'')||!keySecret||!(hookSecret?.length>=24))
    throw Error('Configure Razorpay test keys and a separate webhook secret.');
  if(new Set([keySecret,hookSecret,otpSecret,process.env.INTERNAL_TOKEN]).size!==4)
    throw Error('Configure independent secrets.');
}
