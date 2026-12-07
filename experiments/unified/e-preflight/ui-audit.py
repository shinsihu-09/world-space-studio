from pathlib import Path
from playwright.sync_api import sync_playwright
import json
p=Path(__file__).resolve().parent/'results'; src=(p/'report.html').read_text()
results=[]
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
 for name,w,h in [('desktop',1280,800),('tablet',820,1180),('mobile',390,844)]:
  page=b.new_page(viewport={'width':w,'height':h});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(src);page.locator('summary').click();assert page.locator('details').get_attribute('open') is not None;assert page.locator('details a').count()==11;assert page.locator('.stage').count()==5;overflow=page.evaluate('document.documentElement.scrollWidth>innerWidth');assert not overflow and not errors;page.locator('summary').click();page.screenshot(path=str(p/f'ui-{name}.png'),full_page=True);results.append({'viewport':[w,h],'stageCards':5,'archiveLinks':11,'detailsToggle':'PASS','overflow':overflow,'pageErrors':errors});page.close()
 b.close()
(p/'ui-audit.json').write_text(json.dumps(results,indent=2)+'\n');print(json.dumps(results))
