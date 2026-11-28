"""Real browser acceptance on a locally served, allowlisted preview. Requires playwright."""
import json, os, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
url=os.environ.get('PREVIEW_URL','http://127.0.0.1:8000')
with sync_playwright() as p, tempfile.TemporaryDirectory() as tmp:
    browser=p.chromium.launch(headless=True,executable_path=os.environ.get("CHROMIUM_EXECUTABLE") or None)
    try:
        page=browser.new_page(accept_downloads=True,viewport={'width':820,'height':1180})
        errors=[]
        page.on('pageerror',lambda error: errors.append(str(error)))
        response=page.goto(url,wait_until='domcontentloaded',timeout=20000)
        assert response and response.status==200
        expect(page.locator('#status')).to_have_text('계산 완료',timeout=30000)
        expect(page.locator('#cells')).to_have_text('384')
        expect(page.locator('#time')).to_have_text('0초')
        expect(page.locator('#step')).to_be_enabled()
        page.locator('#step').click()
        expect(page.locator('#time')).to_have_text('60초',timeout=30000)
        expect(page.locator('#mass')).to_have_text('통과')
        assert page.locator('#map').evaluate("c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((x,i)=>i%4===3&&x>0)")
        with page.expect_download(timeout=30000) as d:
            page.locator('#save').click()
        dest=Path(tmp)/'cp36.json'; d.value.save_as(dest)
        cp=json.loads(dest.read_text()); assert cp['version']==36
        expect(page.locator('#status')).to_have_text('내보내기 완료')
        page.locator('#level').select_option('2'); page.locator('#reset').click()
        expect(page.locator('#cells')).to_have_text('96',timeout=30000)
        expect(page.locator('#time')).to_have_text('0초')
        assert not errors,errors
        print('PASS: Chromium UI, module Worker, calculation, conservation display, canvas, CP36 export, reset')
    finally:
        browser.close()
