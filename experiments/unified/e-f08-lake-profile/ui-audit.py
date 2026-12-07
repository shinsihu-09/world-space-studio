from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(args=["--no-sandbox"])
 for w,h in [(1280,800),(820,1180),(390,844)]:
  page=b.new_page(viewport={"width":w,"height":h});errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
  page.set_content(Path("f08-profile-evidence/report.html").read_text())
  assert page.locator("#day option").count()==9 and page.locator("#inventory tr").count()==4
  page.select_option("#day","8");assert page.locator("#bars rect").count()==3 and not errors and page.evaluate("document.documentElement.scrollWidth<=innerWidth")
  page.screenshot(path=f"f08-profile-evidence/ui-{w}.png",full_page=True);page.close();print(w,h,"PASS")
 b.close()
