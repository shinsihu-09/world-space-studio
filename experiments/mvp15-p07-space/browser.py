from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(headless=True)
 for width,height in [(1280,900),(768,1024),(390,844)]:
  page=b.new_page(viewport={'width':width,'height':height})
  page.goto(Path('experiments/mvp15-p07-space/index.html').resolve().as_uri())
  page.locator('#file').set_input_files('p07-space-evidence/result.json')
  page.wait_for_function("document.querySelector('#status').textContent==='공간 검증 결과'")
  assert page.locator('#dots circle').count()>=1
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  page.screenshot(path=f'p07-space-evidence/ui-{width}.png',full_page=True)
  page.close()
 b.close()
print('P07_SPACE_UI_3_VIEWPORT_PASS')
