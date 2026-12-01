from playwright.sync_api import sync_playwright, expect
with sync_playwright() as p:
    b=p.chromium.launch(headless=True,args=['--no-sandbox'])
    for w,h in [(1280,900),(768,1024),(390,844)]:
        page=b.new_page(viewport={'width':w,'height':h})
        page.goto('http://127.0.0.1:8003/experiments/human-h09/')
        expect(page.locator('#status')).to_contain_text('준비 완료')
        page.locator('#n').select_option('10');page.locator('#scenario').select_option('creditShock');page.locator('#reset').click()
        page.locator('#hour').click();expect(page.locator('#status')).to_contain_text('계산 정상',timeout=120000)
        expect(page.locator('#world')).to_contain_text('60')
        expect(page.locator('#bank')).to_contain_text('대출 거절')
        page.locator('#save').click();expect(page.locator('#status')).to_contain_text('저장 완료')
        page.locator('#reset').click();page.locator('#restore').click();expect(page.locator('#status')).to_contain_text('복원 완료')
        expect(page.locator('#scenario')).to_have_value('creditShock')
        assert page.evaluate("Object.keys(localStorage).every(k=>k==='ws:parallel-h:h09-v1')")
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.screenshot(path=f'h09-{w}x{h}.png',full_page=True);page.close()
    b.close()
    print('H09_BROWSER_PASS')
