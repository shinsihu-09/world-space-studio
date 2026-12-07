from playwright.sync_api import sync_playwright
import pathlib,sys,json
p=pathlib.Path(sys.argv[1]);html=(p/'report.html').read_text();out=[]
with sync_playwright() as play:
    browser=play.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    for name,w,h in [('desktop',1280,800),('tablet',820,1180),('mobile',390,844)]:
        page=browser.new_page(viewport={'width':w,'height':h});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html,wait_until='load');assert page.locator('#year').input_value()=='2001';assert page.locator('body').get_attribute('data-days')=='365';assert '2001년' in page.locator('#stats').inner_text();page.select_option('#year','2000');assert page.locator('body').get_attribute('data-days')=='366';page.select_option('#layer','pond');assert 'mm' in page.locator('#stats').inner_text();assert page.locator('#chart path').count()>=7;assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');assert not errors;page.select_option('#year','2013');page.screenshot(path=str(p/f'ui-{name}.png'),full_page=True);out.append({'viewport':[w,h],'daysLeapYear':366,'layerSelection':True,'overflow':False,'jsErrors':errors});page.close()
    browser.close()
(p/'ui-results.json').write_text(json.dumps(out,indent=2));print(out)
