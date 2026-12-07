from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(args=["--no-sandbox"])
 for w,h in [(1280,800),(820,1180),(390,844)]:
  page=b.new_page(viewport={"width":w,"height":h});errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
  page.set_content(Path("f08-meso-evidence/report.html").read_text())
  page.select_option("#group","PZN")
  assert page.locator("#stats tr").count()==5 and page.locator("#scores tr").count()==3 and page.locator("#dots circle").count()>0
  assert not errors and page.evaluate("document.documentElement.scrollWidth<=innerWidth")
  page.screenshot(path=f"f08-meso-evidence/ui-{w}.png",full_page=True);page.close();print(w,h,"PASS")
 b.close()
