"""Browser test with a local disposable account and a free practice ticket."""
import os
from pathlib import Path
from secrets import token_hex
from playwright.sync_api import sync_playwright
from check import BASE

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    page=browser.new_page(viewport={'width':1280,'height':900})
    page.set_default_timeout(12000)
    page.goto(BASE)
    assert page.request.get(BASE+'/api/walks').json()['training']
    def capture(label):
        if os.getenv('SCREEN_DIR'):
            page.screenshot(path=str(Path(os.environ['SCREEN_DIR'])/(label+'.png')),full_page=True)
    capture('Home')
    password=token_hex(14)
    page.click('#login')
    page.click('#switch')
    page.fill('input[name=username]','visitor_'+token_hex(4))
    page.fill('input[name=password]',password)
    page.click('#submitAccount')
    page.click('#continue')
    page.click('#events')
    page.locator('.seats button:enabled').first.click()
    page.get_by_text('Confirm free reservation').wait_for()
    capture('Seats')
    page.get_by_text('Confirm free reservation').click()
    page.get_by_text('Cancel reservation').wait_for()
    page.reload()
    page.set_viewport_size({'width':390,'height':844})
    page.click('#events')
    page.get_by_text('Cancel reservation').wait_for()
    assert page.evaluate('document.body.scrollWidth<=innerWidth')
    assert page.eval_on_selector('#walks','d=>d.scrollWidth<=d.clientWidth')
    capture('Ticket')
    page.once('dialog',lambda d:d.accept())
    page.get_by_text('Cancel reservation').click()
    page.get_by_text('Hold first available').wait_for()
    page.click('#closeWalks')
    page.click('#profile')
    page.click('#account summary')
    page.fill('#remove input',password)
    page.click('#remove button')
    page.locator('#login').wait_for()
    print('PASS · desktop hold, mobile confirmation after reload, cancellation and deletion')
    browser.close()
