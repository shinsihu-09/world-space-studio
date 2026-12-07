from pathlib import Path
import sys,json,os
from playwright.sync_api import sync_playwright,expect
root=Path(__file__).resolve().parent
result=Path(sys.argv[1]).resolve()
assert json.loads(result.read_text())['status']=='PASS'
with sync_playwright() as p:
    b=p.chromium.launch(headless=True,args=['--no-sandbox'],**({'executable_path':os.environ['H2_CHROMIUM']} if os.environ.get('H2_CHROMIUM') else {}))
    for w,h in [(1280,900),(768,1024),(390,844)]:
        page=b.new_page(viewport={'width':w,'height':h})
        errors=[]; page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content((root/'index.html').read_text(),wait_until='load')
        page.locator('#result').set_input_files(str(result))
        expect(page.locator('#status')).to_have_text('측정 결과 로드 완료')
        expect(page.locator('#rows tr')).to_have_count(3)
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),f'overflow {w}'
        page.screenshot(path=f'h2-{w}x{h}.png',full_page=True)
        page.locator('#result').set_input_files({'name':'invalid.json','mimeType':'application/json','buffer':b'{"status":"PASS"}'})
        expect(page.locator('#status')).to_contain_text('거부:')
        expect(page.locator('#rows tr')).to_have_count(0)
        page.locator('#clear').click();expect(page.locator('#status')).to_have_text('측정 파일 대기')
        assert not errors,errors
        page.close()
    b.close()
print('H2_BROWSER_PASS')
