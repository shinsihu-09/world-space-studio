import sys,os
from pathlib import Path
from playwright.sync_api import sync_playwright
html=Path(sys.argv[1]).read_text()
with sync_playwright() as p:
    kw={'headless':True,'args':['--no-sandbox']}
    if os.environ.get('CHROMIUM_PATH'): kw['executable_path']=os.environ['CHROMIUM_PATH']
    b=p.chromium.launch(**kw)
    for w,h in [(1280,900),(768,1024),(390,844)]:
        page=b.new_page(viewport={'width':w,'height':h});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html)
        assert page.locator('h1').inner_text()=='H2-02 정확 모드 비교'
        assert page.locator('tbody tr').count()>0
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert not errors
        page.screenshot(path=f'h2-layout-{w}x{h}.png',full_page=True);page.close()
    b.close()
print('H2_LAYOUT_BROWSER_PASS')
