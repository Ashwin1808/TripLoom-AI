"""Local desktop and mobile, login continuation, checkout and ticket history."""
import os
from pathlib import Path
from secrets import token_hex
from playwright.sync_api import sync_playwright
from check import BASE

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    page=browser.new_page(viewport={'width':1360,'height':940})
    page.set_default_timeout(15000)
    errors=[]
    page.on("pageerror",lambda exc:errors.append(str(exc)))
    page.goto(BASE)
    feed=page.request.get(BASE+'/api/cinema').json()
    assert feed['training'] and feed['provider']=='sandbox'
    def capture(name):
        if os.getenv('SCREEN_DIR'):
            page.screenshot(path=str(Path(os.environ['SCREEN_DIR'])/(name+'.png')))
    page.locator('.posterCard').first.wait_for()
    capture('Cinema')
    page.select_option('#location','chennai')
    page.get_by_text('Films in Chennai').wait_for()
    page.set_viewport_size({'width':390,'height':844})
    assert page.evaluate('document.body.scrollWidth<=innerWidth')
    capture('MobileCinema')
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
    page.click('#travel')
    page.get_by_text('Ooty',exact=True).filter(visible=True).first.click()
    assert 'Ooty' in page.input_value('#message')
    page.click('#profile')
    page.click('#account summary')
    page.fill('#remove input',password)
    page.click('#remove button')
    page.locator('#login').wait_for()
    assert not errors,errors
    print('PASS · responsive cinema, city and title search, sign-in continuation, seat, payment, reload, travel and deletion')
    browser.close()
