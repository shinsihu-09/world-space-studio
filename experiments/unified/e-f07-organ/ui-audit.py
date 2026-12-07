import pathlib, json
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).parent
report=json.loads((root/"result.json").read_text())
with sync_playwright() as p:
    browser=p.chromium.launch(args=["--no-sandbox"])
    for w,h in [(1280,800),(820,1180),(390,844)]:
        page=browser.new_page(viewport={"width":w,"height":h})
        errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
        page.set_content((root/"lab.html").read_text())
        assert page.locator("#scenario option").count()==36
        page.select_option("#scenario","0")
        page.locator("#day").evaluate("(x)=>{x.value=45;x.dispatchEvent(new Event('input'))}")
        assert page.locator("#date").inner_text()=="45일"
        assert page.locator("#metrics div").count()==8
        assert report["results"][0]["series"][45]["shootNReserveShare"] is None
        assert page.locator("#metrics div").nth(5).inner_text().endswith("—")
        page.select_option("#scenario","15")
        expected=report["results"][15]["series"][45]["shootNReserveShare"]
        assert f"{expected*100:.2f}%" in page.locator("#metrics div").nth(5).inner_text()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth") and not errors
        page.screenshot(path=f"e-f07-organ-{w}.png",full_page=True)
        page.close(); print(w,h,"PASS")
    browser.close()
