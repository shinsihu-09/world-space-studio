from playwright.sync_api import sync_playwright, expect
with sync_playwright() as p:
    b=p.chromium.launch(headless=True,args=['--no-sandbox'])
    for w,h in [(1280,900),(768,1024),(390,844)]:
        page=b.new_page(viewport={'width':w,'height':h})
        page.goto('http://127.0.0.1:8003/experiments/human-h03/')
        expect(page.locator('#status')).to_contain_text('준비 완료')
        page.locator('#n').select_option('10');page.locator('#reset').click()
        page.locator('#stress').click();expect(page.locator('#status')).to_contain_text('계산 정상',timeout=120000)
        expect(page.locator('#macro')).to_contain_text('240')
        page.locator('#firm').select_option('B');expect(page.locator('#firmData')).to_contain_text('대출')
        page.locator('#save').click();expect(page.locator('#status')).to_contain_text('저장 완료')
        page.locator('#reset').click();page.locator('#restore').click();expect(page.locator('#status')).to_contain_text('복원 완료')
        expect(page.locator('#macro')).to_contain_text('240')
        assert page.evaluate("Object.keys(localStorage).every(k=>k==='ws:parallel-h:h03-industry-v1')")
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.screenshot(path=f'h03-{w}x{h}.png',full_page=True);page.close()
    b.close()
    print('H03_BROWSER_PASS')
