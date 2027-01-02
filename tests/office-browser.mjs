import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');

export async function browserCheck({app,email,code,pay,origin,emailOnly}){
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
    await page.locator('.cinemaSeats button').filter({hasText:'B3'}).click();
    if(emailOnly)assert.equal(await page.locator('.sendWhatsApp').count(),0);
    else assert.equal(await page.locator('.sendWhatsApp input').isChecked(),false);
    await page.click('.studioTicket .primary');
    await page.waitForURL(origin+'/tickets/*');
    await page.waitForSelector('#success');
    const ticketURL=page.url();
    assert.equal(page.context().pages().length,1);
    assert.equal(await page.textContent('#seat'),'B3');
    assert.equal(await page.textContent('#amount'),'₹500.00');
    await page.reload();
    await page.waitForSelector('#emailStatus[data-state=accepted]');
    assert.equal(await page.isVisible('#whatsappSend'),!emailOnly);
    if(!emailOnly)assert.equal(await page.textContent('#whatsappSend'),'Send PDF');
    const download=page.waitForEvent('download');
    await page.click('#download');
    assert.match((await download).suggestedFilename(),/^Triploom-TL-[A-F0-9]{8}\.pdf$/);
    const screens=process.env.SCREEN_DIR;
    if(screens)await (await download).saveAs(screens+'/Triploom-sample.pdf');
    for(const width of [320,390,720,768,1440]){
      await page.setViewportSize({width,height:width<700?844:1000});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(screens&&[390,1440].includes(width))await page.screenshot({path:screens+'/triploom-'+width+'.png',fullPage:true});
    }
    if(!emailOnly){
      await page.click('#whatsappSend');
      await page.waitForSelector('#whatsappStatus[data-state=accepted]');
    }
    await page.click('a.bookings');
    await page.locator('.studioTicket').filter({hasText:'Cinepolis Seasons Mall'}).filter({hasText:'Seat B3'}).getByText('View ticket').click();
    await page.waitForURL(ticketURL);
    await page.waitForSelector('#success');
    await page.click('a.bookings');
    await page.locator('.studioTicket').filter({hasText:'Original cinema'}).getByText('View ticket').click();
    await page.waitForSelector('#success');
    assert.equal(await page.textContent('#venue'),'Original cinema');
    assert.equal(await page.textContent('#seat'),'B3');
    await page.context().clearCookies();
    await page.reload();
    await page.waitForSelector('#loading:has-text("Sign in")');
    assert.equal(await page.isVisible('#success'),false);
    assert.deepEqual(errors,[]);
    console.log('PASS · mobile email login, seat hold, intercepted checkout SDK, ticket page, PDF, opt-in, refresh, history and logout');
  }finally{await browser.close()}
}
