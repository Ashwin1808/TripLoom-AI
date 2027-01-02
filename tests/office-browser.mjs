import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');

export async function browserCheck({app,email,code,pay,origin}){
  await app.listen({host:'127.0.0.1',port:8097});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    page.setDefaultTimeout(10000);
    await page.exposeFunction('completeTest',pay);
    await page.route('**/*',async route=>{
      const url=route.request().url();
      if(url.startsWith(origin+'/'))return route.continue();
      if(url==='https://checkout.razorpay.com/v1/checkout.js')return route.fulfill({
        contentType:'application/javascript',
        body:`window.Razorpay=class{
          constructor(options){this.options=options}
          async open(){
            if(document.querySelector('dialog[open]'))throw Error('A dialog obscures the payment form');
            this.options.handler(await window.completeTest(this.options.order_id))
          }
        }`
      });
      return route.abort();
    });
    await page.goto(origin);
    await page.click('#login');
    await page.fill('#emailLogin input[name=email]',email);
    await page.click('#sendOtp');
    await page.waitForSelector('#otpCode input');
    await page.fill('#otpCode input',code());
    await page.click('#sendOtp');
    await page.waitForSelector('#profile');
    await page.click('#featureContent .primary');
    await page.locator('.showLink').first().click();
    await page.locator('.cinemaSeats button:enabled').first().click();
    await page.click('.studioTicket .primary');
    await page.waitForSelector('.studioTicket:has-text("Test payment confirmed")');
    assert.equal(page.context().pages().length,1);
    assert.equal(page.url(),origin+'/');
    assert.deepEqual(errors,[]);
    console.log('PASS · mobile email login, seat hold, intercepted checkout SDK, verified receipt in same tab');
  }finally{await browser.close()}
}
