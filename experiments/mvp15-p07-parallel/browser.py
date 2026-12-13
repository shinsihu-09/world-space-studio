from playwright.sync_api import sync_playwright
from pathlib import Path
import subprocess
assert 'Noto Sans CJK KR' in subprocess.check_output(['fc-list',':','family'],text=True), 'Korean font missing'
with sync_playwright() as p:
 b=p.chromium.launch(headless=True)
 for width,height in [(1280,900),(768,1024),(390,844)]:
  page=b.new_page(viewport={"width":width,"height":height})
  errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
  page.goto(Path("experiments/mvp15-p07-parallel/index.html").resolve().as_uri())
  page.locator("#file").set_input_files("p07-evidence/result.json")
  page.wait_for_function("document.querySelector('#obs').children.length===9")
  assert page.locator("#belief p").count()==9
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
  assert not errors
  page.screenshot(path=f"p07-evidence/ui-{width}.png",full_page=True)
  page.locator('#file').set_input_files('p07-evidence/feedback.json')
  page.wait_for_function("document.querySelector('#feedback').children.length===3")
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
  assert not errors
  page.screenshot(path=f'p07-evidence/feedback-ui-{width}.png',full_page=True)
  page.locator('#file').set_input_files('p07-evidence/causal.json')
  page.wait_for_function("document.querySelector('#causal').children.length===6")
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
  assert not errors
  page.screenshot(path=f'p07-evidence/causal-ui-{width}.png',full_page=True)
  page.locator('#file').set_input_files('p07-evidence/belief-memory.json')
  page.wait_for_function("document.querySelector('#memory').children.length===6")
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
  assert not errors
  page.screenshot(path=f'p07-evidence/memory-ui-{width}.png',full_page=True)
  page.locator('#file').set_input_files('p07-evidence/fusion.json')
  page.wait_for_function("document.querySelector('#fusion').children.length===6")
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
  assert not errors
  page.screenshot(path=f'p07-evidence/fusion-ui-{width}.png',full_page=True)
  page.locator('#file').set_input_files('p07-evidence/social.json')
  page.wait_for_function("document.querySelector('#social').children.length===6")
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
  assert not errors
  page.screenshot(path=f'p07-evidence/social-ui-{width}.png',full_page=True)
  page.locator('#file').set_input_files('p07-evidence/admission.json')
  page.wait_for_function("document.querySelector('#admission').children.length===5")
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
  assert not errors
  page.screenshot(path=f'p07-evidence/admission-ui-{width}.png',full_page=True)
  page.locator('#file').set_input_files({'name':'invalid.json','mimeType':'application/json','buffer':b'{}'})
  page.wait_for_function("document.querySelector('#status').textContent==='입력 오류'")
  assert page.locator('#obs p').count()==0
  page.close()
 b.close()
print("P07_UI_3_VIEWPORT_PASS")
