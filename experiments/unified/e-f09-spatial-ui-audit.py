from pathlib import Path
from playwright.sync_api import sync_playwright
import json
base=Path(__file__).parent
out=[]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    for name,w,h in [('desktop',1280,800),('tablet',820,1180),('mobile',390,844)]:
        page=browser.new_page(viewport={'width':w,'height':h},is_mobile=name!='desktop',has_touch=name!='desktop')
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content((base/'results/report.html').read_text(),wait_until='load')
        page.select_option('#day','180');page.select_option('#seed','2');page.select_option('#climate','dry')
        expected=json.loads((base/'results/report.json').read_text())
        row=next(x for x in expected['rows'] if x['climate']=='dry' and x['seed']==2 and x['ignition'])
        snap=row['snapshots']['180'];text=f"피해 {sum(snap['burned'])} / 400 구획 · 발화 {sum(snap['active'])}"
        assert page.locator('#status').inner_text()==text
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert page.locator('#map').bounding_box()['width']<=w
        img=base/'results'/f'ui-{name}.png';page.screenshot(path=str(img),full_page=True)
        page.select_option('#climate','wet');assert page.locator('#status').inner_text()=='피해 0 / 400 구획 · 발화 0'
        assert not errors,errors
        out.append({'viewport':name,'width':w,'height':h,'status':text,'noHorizontalOverflow':True,'interactiveControls':True,'pageErrors':errors,'screenshot':img.name})
        page.close()
    browser.close()
(base/'results'/'ui-audit.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(out,ensure_ascii=False,indent=2))
