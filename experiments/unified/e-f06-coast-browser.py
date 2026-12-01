from playwright.sync_api import sync_playwright,expect
with sync_playwright() as p:
    b=p.chromium.launch(headless=True,args=['--no-sandbox'])
    page=b.new_page(viewport={'width':1280,'height':900})
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:8001/world-space-studio/unified.html',wait_until='domcontentloaded')
    page.locator('#uStart').click(timeout=35000)
    expect(page.locator('#uTime')).to_have_text('0초',timeout=120000)
    page.locator('#group-observe').click()
    page.locator('#eCoastPreset').select_option('storm')
    page.locator('#eCoastTrial').click()
    expect(page.locator('#eCoastStatus')).to_contain_text('24시간 연결 수지 통과',timeout=120000)
    expect(page.locator('#uTime')).to_have_text('0초')
    expect(page.locator('#eCoastResults')).to_contain_text('열 잔차')
    for w,h in [(1280,900),(768,1024),(390,844)]:
        page.set_viewport_size({'width':w,'height':h})
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.locator('#eCoastResults').scroll_into_view_if_needed()
        page.screenshot(path=f'e-f06-coast-{w}x{h}.png',full_page=True)
    assert not errors,errors
    print('E_F06_COAST_UI_PASS')
    b.close()
