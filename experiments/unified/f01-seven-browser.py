from playwright.sync_api import sync_playwright,expect
with sync_playwright() as p:
    b=p.chromium.launch(headless=True,args=['--no-sandbox'])
    page=b.new_page(viewport={'width':768,'height':1024})
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:8001/world-space-studio/unified.html',wait_until='domcontentloaded')
    expect(page.locator('#uStart')).to_be_enabled(timeout=35000)
    page.locator('#uStart').click()
    expect(page.locator('#uTime')).to_have_text('0초',timeout=120000)
    page.locator('#group-run').click()
    expect(page.locator('#uTimeWindow')).to_contain_text('남은 10080구간')
    expect(page.locator('#uTimeWindow')).to_contain_text('2020-07-08')
    page.locator('#uRunLimit').select_option('10080')
    page.locator('#uStep').click()
    expect(page.locator('#uTime')).to_have_text('60초',timeout=120000)
    expect(page.locator('#uTimeWindow')).to_contain_text('남은 10079구간')
    for width,height in [(1280,900),(768,1024),(390,844)]:
        page.set_viewport_size({'width':width,'height':height})
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.screenshot(path=f'f01-seven-{width}x{height}.png',full_page=True)
    assert not errors,errors
    print('F01_SEVEN_UI_PASS 3 viewport screenshots, actual one-minute run and source window')
    b.close()
