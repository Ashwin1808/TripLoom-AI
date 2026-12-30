"""Optional end-to-end browser checks. Requires Playwright and Chromium."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM"))
    for width in (1280, 390):
        page = browser.new_page(viewport={"width": width, "height": 880})
        page.set_default_timeout(5000)
        page.goto(os.getenv("BASE_URL", "http://127.0.0.1:8080"))
        assert page.evaluate("document.body.scrollWidth <= innerWidth")
        page.locator(".card").first.click()
        page.locator("#result").wait_for()
        page.get_by_text("Make it free").click()
        page.wait_for_function('document.querySelector("#summary").textContent.includes("$0 of")')
        page.locator("#save").click()
        page.reload()
        page.locator("#saved").click()
        assert page.locator("article").count() == 3
        assert page.evaluate("document.body.scrollWidth <= innerWidth")
        page.get_by_text("New trip").click()
        page.locator("#message").fill("Rome 2 days food $40")
        page.locator("#message").press("Enter")
        page.get_by_text("Rome · 2 days").wait_for()
        assert page.locator("article").count() == 2
        page.close()
        print(width, "passed")
    browser.close()
