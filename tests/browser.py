"""Run against a local stack with the real model. Deletes its own throwaway account."""
import os
from secrets import token_hex
from playwright.sync_api import sync_playwright

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM"))
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    page.set_default_timeout(9000)
    page.on("pageerror", lambda error: print("Page error", error))
    page.on("console", lambda msg: print(msg.text[:100]) if msg.type=="error" else None)
    page.goto(os.getenv("BASE_URL", "http://127.0.0.1:8080"))
    page.click("#travel")
    page.locator("#disclosure").wait_for()
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    def capture(name):
        if os.getenv("SCREEN_DIR"):
            page.screenshot(path=os.path.join(os.environ["SCREEN_DIR"],name+".png"), full_page=True)
    capture("Home")
    page.locator("#message").fill("Paris 2 days food $45")
    page.locator("#message").press("Enter")
    page.locator("#switch").click()
    password = token_hex(16)
    page.locator("#auth input[name=username]").fill("tester_"+token_hex(5))
    page.locator("#auth input[name=password]").fill(password)
    page.locator("#submitAccount").click()
    page.locator("#continue").click()
    page.get_by_text("Paris · 2 days").wait_for(timeout=105000)
    capture("Itinerary")
    page.get_by_text("Make it free").click()
    page.get_by_text("$0 of $0").wait_for(timeout=105000)
    assert page.locator('#title').inner_text() == 'Paris · 2 days'
    page.set_viewport_size({"width":390,"height":844})
    page.reload()
    page.click("#travel")
    page.locator("#saved").click()
    page.locator(".trip").first.click()
    page.locator("article").first.wait_for()
    assert page.locator("article").count()==2
    assert page.locator("#history p").count()==4
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    capture("Mobile")
    page.locator("#profile").click()
    page.locator("#account summary").click()
    page.locator("#remove input").fill(password)
    page.locator("#remove button").click()
    page.locator("#login").wait_for()
    print("Account, live generation, follow-up, saved history, deletion and both viewports passed.")
    browser.close()
