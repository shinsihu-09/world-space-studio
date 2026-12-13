import subprocess, time, urllib.request, json, os
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
port=18765
p=subprocess.Popen(['node',str(root/'diagnostic.mjs')],env={**os.environ,'PORT':str(port)},stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
url=f'http://127.0.0.1:{port}'
try:
    for i in range(50):
        try:
            with urllib.request.urlopen(url+'/api/summary',timeout=1) as r: s=json.load(r)
            break
        except OSError: time.sleep(.1)
    else: raise RuntimeError('server not ready')
    assert (s['population'],s['exact'],s['synthetic'],s['archived'],s['relations'])==(10001,2,9999,1,1)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
        for name,w,h in [('desktop',1440,900),('ipad-portrait',768,1024),('mobile',390,844)]:
            page=browser.new_page(viewport={'width':w,'height':h},is_mobile=name!='desktop',has_touch=name!='desktop');errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto(url);page.get_by_role('status').get_by_text('활성 상세 개인',exact=True).wait_for() if False else page.wait_for_function("document.querySelector('#status').textContent==='활성 상세 개인'")
            assert page.locator('#relations').text_content().find('sibling')>=0
            page.locator('#id').fill('0');page.locator('#id').press('Enter');page.wait_for_function("document.querySelector('#status').textContent.includes('사망 보관')")
            assert 'household-0' in page.locator('#detail').text_content()
            page.screenshot(path=str(root/f'diagnostic-{name}.png'),full_page=True)
            page.locator('#id').fill('1');page.get_by_role('button',name='조회').click();page.wait_for_function("document.querySelector('#status').textContent.includes('합성 집계')")
            page.locator('#id').fill('999999');page.get_by_role('button',name='조회').click();page.wait_for_function("document.querySelector('#status').textContent==='해당 시작 ID 없음'")
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth') and not errors
            assert page.request.post(url+'/api/person?id=0').status==405
            assert page.request.get(url+'/api/person?id=-1').status==400
            print('UI_PASS',name,w,h,'query archive synthetic unknown, read-only, overflow, no JS errors')
            page.close()
        browser.close()
finally:
    p.terminate();p.wait(timeout=5)
