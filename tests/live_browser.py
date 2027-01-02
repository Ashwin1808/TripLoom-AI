"""Opt-in District smoke test. Uses one local test login and never visits checkout."""
import os
from pathlib import Path
from secrets import token_hex

from playwright.sync_api import sync_playwright
from check import BASE

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv("CHROMIUM"))
    page=browser.new_page(viewport=dict(width=1440,height=1030))
    page.set_default_timeout(25000)
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.goto(BASE,wait_until="domcontentloaded")
    assert page.request.get(BASE+'/readyz').json()['hosted'] is False
    def capture(name):
        if os.getenv('SCREEN_DIR'):
            page.evaluate("""async()=>{
              await document.fonts.ready;
              await Promise.all(Array.from(document.querySelectorAll('img[loading="eager"]'),i=>i.decode().catch(()=>{})));
              await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            }""")
            page.screenshot(path=str(Path(os.environ["SCREEN_DIR"])/(name+".png")))
    page.wait_for_selector('#lineup[data-city=chennai] .movie')
    titles=page.locator('.movieTitle').all_text_contents()
    print('Chennai', len(titles), 'films')
    assert len(titles) and page.locator('#location option').count()==14
    assert page.locator('#tickets').is_visible()
    capture("Cinema1440")
    if os.getenv("SCREEN_DIR"):
        print("First row artwork loaded",page.evaluate('Array.from(document.querySelectorAll(".poster")).slice(0,6).filter(p=>p.querySelector("img")?.naturalWidth>0).length'))
    for width in (1100,840,740,580,420,390,340,320):
        page.set_viewport_size(dict(width=width,height=844))
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        if width==390:
            capture("Cinema390")
    page.set_viewport_size(dict(width=1280,height=950))
    film=page.inner_text('#featureContent h1')
    assert page.locator('a[href^="http"]').count()==0
    page.click('#featureContent .primary')
    page.wait_for_selector('button.showLink')
    assert page.locator('#screen a').count()==0
    capture("Showtimes")
    page.set_viewport_size(dict(width=390,height=844))
    assert page.eval_on_selector('#box','x=>x.scrollWidth<=x.clientWidth')
    capture("ShowtimesMobile")
    page.fill('.sessionTools input','no such venue f60x')
    assert not page.locator('.showLink').count()
    page.fill('.sessionTools input','')
    page.click('.sessionTools button')
    evening=page.locator('.showLink').count()>0
    page.click('#closeBox')
    page.click('#askGuide')
    page.fill('#question',film+(' after 6 pm' if evening else ''))
    page.locator('#question').press('Enter')
    page.click('#switch')
    password=token_hex(16)
    page.fill('input[name=username]','live_'+token_hex(4))
    page.fill('input[name=password]',password)
    page.click('#submitAccount')
    page.click('#continue')
    try:
        page.locator('#answer .guideMatch').wait_for(timeout=80000)
        assert page.inner_text('.guideMatch b')==film
        if os.getenv('WITH_MODEL'):
            assert page.inner_text('.guideMatch small').lower()=='ai pick'
        print(page.inner_text('.guideMatch'))
        capture('Guide')
        page.click('#answer button')
        page.wait_for_selector('.showLink.highlight')
        page.click('.showLink.highlight')
        page.wait_for_selector('.cinemaSeats button:enabled')
        capture('SeatMap')
        page.locator('.cinemaSeats button:enabled').first.click()
        page.click('.studioTicket .primary')
        page.wait_for_selector('.studioTicket:has-text("Test receipt")')
        capture('Receipt')
        page.click('#closeBox')
        assert len(page.context.pages)==1
        def ask(text,expected):
            page.fill('#question',text)
            page.locator('#question').press('Enter')
            page.locator('.filmReply').first.wait_for(timeout=70000)
            response=page.locator('.filmReply').first.inner_text()
            print(text,response[:120])
            assert expected in response
        if 'Irandu Vaanam' in titles:
            ask('story line of irandu vaanam movie','Story')
            capture('Story')
            ask('who directed it?','Directed by')
            ask('who is in the cast and how long is it?', 'Runtime')
            ask('Does this movie sound romantic?', '')
            if os.getenv('WITH_MODEL'):
                assert 'AI interpretation' in page.inner_text('#answer')
    finally:
        if page.locator('#box').is_visible():page.click('#closeBox')
        page.click('#hideGuide')
        page.click('#profile')
        page.click('#account summary')
        page.fill('#remove input',password)
        page.click('#remove button')
        page.locator('#login').wait_for()
    page.select_option('#location','bengaluru')
    page.wait_for_selector('#lineup[data-city=bengaluru] .movie')
    other=page.locator('.movieTitle').all_text_contents()
    print('Bengaluru',len(other),'films')
    assert set(other)!=set(titles)
    page.route('**/api/live/films?*',lambda route:route.fulfill(status=503,json={'error':'Source offline'}))
    page.click('#reloadLive')
    page.wait_for_selector('.empty')
    assert not page.locator('.movie').count() and not page.locator('#spotlight').is_visible()
    page.click('#switchFeed')
    page.wait_for_selector('#lineup[data-city=ooty] .movie')
    assert 'Simulated' in page.inner_text('#feedLabel')
    assert not errors,errors
    print('PASS · listings, native reservations, mobile layout, live guide, city change, outage and practice isolation')
    browser.close()
