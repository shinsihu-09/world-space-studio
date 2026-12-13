from playwright.sync_api import sync_playwright
from pathlib import Path
with sync_playwright() as p:
 b=p.chromium.launch(headless=True)
 for width,height in [(1280,900),(768,1024),(390,844)]:
  page=b.new_page(viewport={"width":width,"height":height})
  errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
  page.goto(Path("experiments/mvp15-p07-parallel/gateway.html").resolve().as_uri())
  page.locator("#file").set_input_files("p07-gateway-evidence/result.json")
  page.wait_for_function("document.querySelector('#obs').children.length===9")
  assert page.locator("#cases p").count()==5
  assert page.locator("#social p").count()>0
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
  assert not errors
  page.screenshot(path=f"p07-gateway-evidence/ui-{width}.png",full_page=True)
  page.locator("#file").set_input_files({"name":"bad.json","mimeType":"application/json","buffer":b"{}"})
  page.wait_for_function("document.querySelector('#status').textContent==='입력 오류'")
  assert page.locator("#obs p").count()==0
  page.close()
 b.close()
print("P07_GATEWAY_UI_3_VIEWPORT_PASS")
