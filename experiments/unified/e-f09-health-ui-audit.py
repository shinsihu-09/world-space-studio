from pathlib import Path
from playwright.sync_api import sync_playwright
import json
base=Path(__file__).parent
report=json.loads((base/'results/report.json').read_text()); html=(base/'results/report.html').read_text(); out=[]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    for name,w,h in [('desktop',1280,800),('tablet',820,1180),('mobile',390,844)]:
        page=browser.new_page(viewport={'width':w,'height':h},is_mobile=name!='desktop',has_touch=name!='desktop'); errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content(html,wait_until='load');page.select_option('#scenario','episode');page.select_option('#seed','2');page.locator('#day').fill('90');row=next(r for r in report['runs'] if r['scenario']=='episode' and r['seed']==2)['rows'][90]
        vals=page.locator('#tiles b').all_text_contents();assert [int(v.replace(',','')) for v in vals]==[row[k] for k in ['S','I','R','dead','animalGC','detritusGC']]
        assert page.locator('#map rect').count()==144;assert page.evaluate('document.documentElement.scrollWidth <= innerWidth');assert page.locator('#map').bounding_box()['width']<=w
        page.screenshot(path=str(base/'results'/f'ui-{name}.png'),full_page=True);page.select_option('#scenario','control'); assert page.locator('#tiles b').nth(1).inner_text()=='0';assert page.locator('#tiles b').nth(3).inner_text()=='0';assert not errors,errors
        out.append(dict(viewport=name,width=w,height=h,interactiveControls=True,noHorizontalOverflow=True,exactCountReadback=True,errors=errors));page.close()
    browser.close()
(base/'results/ui-audit.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out,indent=2))
