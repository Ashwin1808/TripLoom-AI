"""Local desktop and mobile, login continuation, checkout and ticket history."""
import os
from pathlib import Path
from secrets import token_hex
from playwright.sync_api import sync_playwright
from check import BASE

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    page=browser.new_page(viewport={'width':1440,'height':1010})
    page.set_default_timeout(15000)
    errors=[]
    page.on("pageerror",lambda exc:errors.append(str(exc)))
    page.goto(BASE+'/?mode=practice')
    feed=page.request.get(BASE+'/api/cinema').json()
    assert feed['training'] and feed['provider']=='sandbox'
    def capture(name):
        if os.getenv('SCREEN_DIR'):
            page.wait_for_load_state("networkidle")
            page.evaluate('''async () => {
                await document.fonts.ready;
                await Promise.all(Array.from(document.querySelectorAll('img[loading="eager"]'),
                    img => img.decode().catch(()=>{})));
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            }''')
            page.screenshot(path=str(Path(os.environ['SCREEN_DIR'])/(name+'.png')))
    page.locator('.posterCard').first.wait_for()
    capture('Cinema')
    page.click('#nextFilm')
    assert page.inner_text('#featureContent h1')=='Dune: Part Two'
    page.click('#featureContent .secondary')
    assert page.inner_text('.filmDetail h2')=='Dune: Part Two'
    page.click('#closeBox')
    page.wait_for_selector('#lineup[aria-busy=false]')
    page.select_option('#showDate','2')
    page.wait_for_selector('#lineup[aria-busy=false]')
    assert 'Tomorrow' not in page.inner_text('#dateName')
    page.select_option('#language', 'English')
    page.select_option('#genre', 'Sci-Fi')
    assert page.locator('.movie').count()==3
    page.locator('.saveMovie').first.click()
    page.click('#onlySaved')
    assert page.locator('.movie').count()==1
    page.select_option('#location','chennai')
    page.wait_for_selector('#lineup[data-city=chennai]')
    page.reload()
    page.wait_for_selector('#lineup[data-city=chennai]')
    page.click('#onlySaved')
    assert page.locator('.movieTitle').inner_text()=='Dune: Part Two'
    page.locator('.saveMovie').click()
    page.locator('.empty button').click()
    page.wait_for_selector('#lineup[aria-busy=false]')
    page.set_viewport_size({'width':390,'height':844})
    assert page.evaluate('document.body.scrollWidth<=innerWidth')
    capture('MobileCinema')
    page.click('#filterFilms')
    page.fill('#filterFilms','vikram')
    page.locator('.posterCard').click()
    page.locator('.cinemaSeats button:enabled').first.click()
    password=token_hex(16)
    page.click('#switch')
    page.fill('input[name=username]','visitor_'+token_hex(4))
    page.fill('input[name=password]',password)
    page.click('#submitAccount')
    page.click('#continue')
    page.locator('.cinemaSeats button:enabled').first.click()
    page.get_by_text('Pay ₹299 · Sandbox').wait_for()
    assert page.eval_on_selector('#box','d=>d.scrollWidth<=d.clientWidth')
    capture('Checkout')
    page.get_by_text('Pay ₹299 · Sandbox').click()
    page.locator('.pass').wait_for()
    page.reload()
    page.locator('.posterCard').first.wait_for()
    page.click('#tickets')
    page.get_by_text('confirmed · paid',exact=False).wait_for()
    page.click('#closeBox')
    page.click('#askGuide')
    page.fill('#question', 'Find a Tamil film under ₹300')
    page.locator('#question').press('Enter')
    page.locator('.guideMatch').wait_for(timeout=60000)
    assert page.inner_text('.guideMatch b')=='Vikram'
    if os.getenv('WITH_MODEL'):
        assert page.inner_text('.guideMatch small').lower()=='ai pick'
    capture('Guide')
    page.click('#answer button')
    page.locator('.pass').wait_for()
    page.click('#closeBox')
    page.click('#hideGuide')
    page.click('#shop')
    page.locator('.guide').first.wait_for()
    assert page.eval_on_selector('#store','d=>d.scrollWidth<=d.clientWidth')
    page.click('#dismiss')
    page.click('#travel')
    page.get_by_text('Ooty',exact=True).filter(visible=True).first.click()
    assert 'Ooty' in page.input_value('#message')
    page.click('#profile')
    page.click('#account summary')
    page.fill('#remove input',password)
    page.click('#remove button')
    page.locator('#login').wait_for()
    assert not errors,errors
    print('PASS · cinema, filters, watchlist, login, seat, payment, tickets, AI guide, shop, travel and deletion')
    browser.close()
