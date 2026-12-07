from pathlib import Path
from playwright.sync_api import sync_playwright
import json
base=Path(__file__).parent
out=[]
r=json.loads((base/'results/report.json').read_text())
row=next(x for x in r['rows'] if x['climate']=='temperate' and x['seed']==2 and x['scenario']=='compound')
s=row['snapshots']['170']
expected=f"토양수 {sum(s['soil'])/400:.2f} mm · 지표수 {sum(s['pond'])/400:.2f} mm · 침수 피해 {sum(s['flooded'])} 구획 · 산불 피해 {sum(s['burned'])} 구획"
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    for name,w,h in [('desktop',1280,800),('tablet',820,1180),('mobile',390,844)]:
        page=browser.new_page(viewport={'width':w,'height':h},is_mobile=name!='desktop',has_touch=name!='desktop')
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content((base/'results/report.html').read_text(),wait_until='load')
        for k,v in [('climate','temperate'),('scenario','compound'),('seed','2'),('day','170'),('layer','pond')]:page.select_option('#'+k,v)
        assert page.locator('#status').inner_text()==expected,(page.locator('#status').inner_text(),expected)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert page.locator('#map').bounding_box()['width']<=w
        before=page.locator('#map').evaluate('(c)=>c.toDataURL()');page.select_option('#layer','living');assert page.locator('#map').evaluate('(c)=>c.toDataURL()')!=before
        page.select_option('#layer','pond');page.screenshot(path=str(base/'results'/f'ui-{name}.png'),full_page=True)
        assert not errors,errors
        out.append({'viewport':name,'width':w,'height':h,'status':expected,'noHorizontalOverflow':True,'interactiveControls':True,'pageErrors':errors})
        page.close()
    browser.close()
(base/'results'/'ui-audit.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(out,ensure_ascii=False,indent=2))
