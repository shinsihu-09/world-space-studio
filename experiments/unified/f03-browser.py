from playwright.sync_api import sync_playwright,expect
import json, pathlib
with sync_playwright() as p:
    b=p.chromium.launch(headless=True,args=['--no-sandbox'])
    page=b.new_page(viewport={'width':1280,'height':900})
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:8001/world-space-studio/unified.html',wait_until='domcontentloaded')
    expect(page.locator('#uStart')).to_be_enabled(timeout=35000)
    page.locator('#uStart').click()
    expect(page.locator('#uTime')).to_have_text('0초',timeout=120000)
    page.locator('#group-run').click()
    page.locator('#uTransportOptimize').uncheck()
    page.locator('#uRenderCadence').select_option('1')
    def measure(end):
        page.evaluate("""()=>{window.f03Frames=[];window.f03Measure=true;const f=t=>{if(window.f03Measure){window.f03Frames.push(t);requestAnimationFrame(f)}};requestAnimationFrame(f)}""")
        page.locator('#uRun').click()
        expect(page.locator('#uTime')).to_have_text(str(end)+'초',timeout=120000)
        expect(page.locator('#uRunState')).to_contain_text('정지',timeout=10000)
        return page.evaluate("""()=>{window.f03Measure=false;const a=window.f03Frames;return {rafCount:a.length,rafFps:a.length>1?(a.length-1)*1000/(a.at(-1)-a[0]):null}}""")
    baseline=measure(180)
    page.locator('#uTransportOptimize').check()
    page.locator('#uRenderCadence').select_option('3')
    optimized=measure(360)
    page.locator('#tab-0').click()
    page.locator('#uPerfDetails summary').click()
    expect(page.locator('#uPerfStatus')).to_contain_text('모형 360초 / 표시 360초')
    expect(page.locator('#uPerfStatus')).to_contain_text('격자 재사용')
    assert not errors,errors
    for w,h in [(1280,900),(768,1024),(390,844)]:
        page.set_viewport_size({'width':w,'height':h})
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.locator('#uPerfStatus').scroll_into_view_if_needed()
        page.screenshot(path=f'f03-{w}x{h}.png',full_page=True)
    report={'full':baseline,'optimized':optimized,'scope':'headless Chromium RAF responsiveness, consecutive three-step windows; not actual device FPS or matched physical state'}
    pathlib.Path('f03-evidence').mkdir(exist_ok=True)
    pathlib.Path('f03-evidence/browser-report.json').write_text(json.dumps(report))
    print('F03_BROWSER_PASS',json.dumps(report))
    b.close()
