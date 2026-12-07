from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(args=["--no-sandbox"])
    for w,h in [(1280,800),(820,1180),(390,844)]:
        page=b.new_page(viewport={"width":w,"height":h});errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
        page.set_content(Path("f08-lake-evidence/report.html").read_text())
        assert page.locator("#date option").count()==5
        page.select_option("#depth","2");page.select_option("#date","4")
        assert page.locator("#scores tr").count()==4 and page.locator("#lines polyline").count()==5
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth") and not errors
        page.screenshot(path=f"f08-lake-evidence/ui-{w}.png",full_page=True);page.close();print(w,h,"PASS")
    b.close()
