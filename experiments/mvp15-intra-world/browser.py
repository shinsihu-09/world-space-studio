from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(headless=True)
 for w,h in [(1440,900),(820,1180),(390,844)]:
  page=b.new_page(viewport={"width":w,"height":h});errors=[]
  page.on("pageerror",lambda e:errors.append(str(e)))
  page.goto(Path("experiments/mvp15-intra-world/index.html").resolve().as_uri())
  page.locator("#file").set_input_files("intra-audit/report.json")
  page.wait_for_function("document.querySelector('#status').textContent==='검증 통과'")
  assert page.locator("section").count()==2 and page.locator("progress").count()==6
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth") and not errors
  page.screenshot(path=f"intra-audit/ui-{w}.png",full_page=True)
  page.locator("#file").set_input_files({"name":"bad.json","mimeType":"application/json","buffer":b"{}"})
  page.wait_for_function("document.querySelector('#status').textContent==='입력 오류'")
  assert page.locator("section").count()==0
  page.close()
 b.close()
print("INTRA_WORLD_UI_3_PASS")
