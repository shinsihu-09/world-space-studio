from playwright.sync_api import sync_playwright,expect
with sync_playwright() as p:
    b=p.chromium.launch(headless=True,args=['--no-sandbox'])
    page=b.new_page(viewport={'width':1280,'height':900})
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:8001/world-space-studio/unified.html',wait_until='domcontentloaded')
    page.locator('#uStart').click(timeout=35000)
    expect(page.locator('#uTime')).to_have_text('0초',timeout=120000)
    page.locator('#group-observe').click()
    page.locator('#eOceanSeason').select_option('summer')
    page.locator('#eOceanDays').select_option('30')
    page.locator('#eOceanTrial').click()
    expect(page.locator('#eOceanStatus')).to_contain_text('30일 실험 보존 검증 통과',timeout=120000)
    expect(page.locator('#uTime')).to_have_text('0초')
    expect(page.locator('#eOceanResults')).to_contain_text('열 잔차')
    for w,h in [(1280,900),(768,1024),(390,844)]:
        page.set_viewport_size({'width':w,'height':h})
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.locator('#eOceanResults').scroll_into_view_if_needed()
        page.screenshot(path=f'e-f06-ocean-{w}x{h}.png',full_page=True)
    assert not errors,errors
    print('E_F06_OCEAN_UI_PASS')
    b.close()
