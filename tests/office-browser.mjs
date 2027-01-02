import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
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
      if(url.startsWith('https://image.tmdb.org/')){
        const file=new URL('../web/art/Q13417189'+(url.includes('780')?'-wide':'')+'.jpg',import.meta.url);
        return existsSync(file)?route.fulfill({path:file.pathname}):route.abort();
      }
      if(url.startsWith('https://www.youtube-nocookie.com/embed/'))return route.fulfill({body:'<html></html>',contentType:'text/html'});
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
    await page.locator('.posterCard').first().click();
    await page.waitForSelector('.people');
    assert.match(await page.textContent('.filmCopy h1'),/Interstellar/);
    assert.match(await page.textContent('.story'),/Christopher Nolan/);
    await page.getByRole('button',{name:/Watch trailer/}).click();
    assert.match(await page.locator('.trailerSlot iframe').getAttribute('src'),/youtube-nocookie.com\/embed\/zSWdZVtXT7E/);
    await page.getByText('Close trailer').click();
    await page.getByText('Write a review').click();
    await page.locator('.ratingScale button').nth(8).click();
    await page.fill('.reviewForm input:not([type=checkbox])','Worth seeing on the biggest screen');
    await page.fill('.reviewForm textarea','The quiet scenes between father and daughter stayed with me long after the credits.');
    await page.check('.reviewForm input[type=checkbox]');
    await page.getByText('Publish review').click();
    await page.waitForSelector('summary:has-text("Reveal spoilers")');
    assert.equal(await page.isVisible('.oneReview h3'),false);
    await page.click('.ratingBreakdown summary');
    assert.equal(await page.locator('.ratingBreakdown progress').nth(1).evaluate(p=>p.value),1);
    await page.click('.ratingBreakdown summary');
    await page.click('.oneReview summary');
    await page.getByText('Edit my review').click();
    await page.uncheck('.reviewForm input[type=checkbox]');
    await page.getByText('Save changes').click();
    await page.waitForSelector('.oneReview>div>h3');
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:width<700?844:1000});
      await page.evaluate(()=>scrollTo(0,0));
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow on movie page at '+width);
      if(process.env.SCREEN_DIR&&[390,1440].includes(width))
        await page.screenshot({path:process.env.SCREEN_DIR+'/movie-'+width+'.png',fullPage:true});
    }
    page.once('dialog',d=>d.accept());
    await page.click('.removeReview');
    await page.waitForSelector('.removeReview',{state:'detached'});
    await page.setViewportSize({width:390,height:844});
    await page.click('.filmCopy .outline');
    await page.waitForSelector('.showChoice');
    await page.locator('.showChoice').first().click();
    await page.waitForSelector('.cinemaSeats .proposed');
    assert.equal(await page.locator('.cinemaSeats .proposed').count(),2);
    await page.getByRole('button',{name:/Hold C3, C4/}).click();
    await page.waitForSelector('.studioTicket .primary');
    assert.match(await page.innerText('.studioTicket'),/C3, C4/);
    await page.getByText('Release seat',{exact:true}).click();
    await page.waitForSelector('.studioTicket',{state:'detached'});
    await page.click('#closeBox');
    await page.click('.crumb');
    console.log('PASS · movie, cast, trailer embed, review creation, spoilers, edit and removal on mobile and desktop');
    await page.click('#featureContent .primary');
    await page.locator('.showLink').first().click();
    if(emailOnly)await page.locator('.seatCount button').nth(1).click();
    await page.locator('.cinemaSeats button').filter({hasText:'B3'}).click();
    if(emailOnly)await page.getByRole('button',{name:/Hold B3, B4/}).click();
    if(emailOnly)assert.equal(await page.locator('.sendWhatsApp').count(),0);
    else assert.equal(await page.locator('.sendWhatsApp input').isChecked(),false);
    await page.click('.studioTicket .primary');
    await page.waitForURL(origin+'/tickets/*');
    await page.waitForSelector('#success');
    const ticketURL=page.url();
    assert.equal(page.context().pages().length,1);
    assert.equal(await page.textContent('#seat'),emailOnly?'B3, B4':'B3');
    assert.equal(await page.textContent('#amount'),emailOnly?'₹1,000.00':'₹500.00');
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
