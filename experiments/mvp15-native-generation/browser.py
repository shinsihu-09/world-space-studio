from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(headless=True)
 for w,h in [(1440,900),(820,1180),(390,844)]:
  page=b.new_page(viewport={"width":w,"height":h})
  errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
  page.goto(Path("experiments/mvp15-native-generation/index.html").resolve().as_uri())
  page.locator("#file").set_input_files("native-generation-evidence/result.json")
  page.wait_for_function("document.querySelector('#status').textContent==='검증 결과 표시'")
  assert page.locator("section").count()>0
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
  assert not errors
  page.screenshot(path=f"native-generation-evidence/ui-{w}.png",full_page=True)
  page.locator("#file").set_input_files({"name":"bad.json","mimeType":"application/json","buffer":b"{}"})
  page.wait_for_function("document.querySelector('#status').textContent==='입력 오류'")
  assert page.locator("section").count()==0
  page.close()
 b.close()
print("NATIVE_GENERATION_UI_3_VIEWPORT_PASS")
