from pathlib import Path
from playwright.sync_api import sync_playwright
import json,sys,shutil
root=Path(__file__).parent
report=Path(sys.argv[1])
out=Path(sys.argv[2])
out.mkdir(exist_ok=True,parents=True)
data=json.loads(report.read_text())
with sync_playwright() as p:
 b=p.chromium.launch(headless=True)
 for w,h in [(1440,900),(820,1180),(390,844)]:
  page=b.new_page(viewport={'width':w,'height':h},has_touch=w<1000,is_mobile=w<1000)
  errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto((root/'index.html').resolve().as_uri())
  def load(f,state):
   page.locator('#file').set_input_files(f)
   page.wait_for_function("state=>document.querySelector('#status').textContent.includes(state)",arg=state,timeout=4000)
  load(str(report),'동일 호스트')
  for i,case in enumerate(data['cases']):
   button=page.locator('button').nth(i)
   if w<1000:button.tap()
   else:button.focus();button.press('Enter')
   assert button.get_attribute('aria-pressed')=='true'
   assert page.locator('td').count()==12
   assert sum(int(x.replace(',','')) for x in page.locator('td').all_text_contents())==1000000
   assert f"{case['stats']['personActions']:,}" in page.locator('#out').inner_text()
   assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
   page.screenshot(path=str(out/f"{case.get('profile','baseline')}-{case['scenario']}-{w}.png"),full_page=True)
  bad=json.loads(report.read_text());bad['cases'][0]['gain']['total']=10000
  load({'name':'bad.json','mimeType':'application/json','buffer':json.dumps(bad).encode()},'입력 오류')
  assert not page.locator('#out').inner_text().strip()
  if Path('r1-evidence/report.json').exists():
   load('r1-evidence/report.json','검증 자료 표시')
   assert page.locator('section').count()==3
  assert not errors
  print(w,h,'PASS',flush=True)
  page.close()
 b.close()
