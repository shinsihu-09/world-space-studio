from playwright.sync_api import sync_playwright,expect
import json,pathlib,statistics,time,os
def rss_tree(root):
    # Linux /proc, sum resident pages of browser descendants, not physical unique memory.
    entries={}
    for p in pathlib.Path('/proc').glob('[0-9]*/stat'):
        try:
            s=p.read_text().rsplit(')',1)[1].split();entries[int(p.parent.name)]=(int(s[1]),int(s[21])*os.sysconf('SC_PAGE_SIZE'))
        except (OSError,ValueError,IndexError):pass
    ids={root}
    while True:
        nxt=ids|{pid for pid,(ppid,rss) in entries.items() if ppid in ids}
        if nxt==ids:break
        ids=nxt
    return sum(entries.get(pid,(0,0))[1] for pid in ids if pid!=root)
def pct(a,p):return sorted(a)[max(0,int(__import__('math').ceil(len(a)*p))-1)]
with sync_playwright() as p:
    b=p.chromium.launch(headless=True,args=['--no-sandbox'])
    results={}
    for mode in ['full','optimized']:
        page=b.new_page(viewport={'width':1280,'height':900})
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto('http://127.0.0.1:8001/world-space-studio/unified.html',wait_until='domcontentloaded')
        expect(page.locator('#uStart')).to_be_enabled(timeout=35000)
        page.locator('#uStart').click()
        expect(page.locator('#uTime')).to_have_text('0초',timeout=120000)
        page.locator('#group-run').click()
        page.locator('#uTransportOptimize').set_checked(mode=='optimized')
        page.locator('#uRenderCadence').select_option('3' if mode=='optimized' else '1')
        page.locator('#uRunDelay').select_option(index=0)
        page.evaluate("""()=>{window.f03Frames=[];window.f03Steps=[];window.f03Measure=true;const time=document.querySelector('#uTime'),compute=document.querySelector('#uCompute');let last=time.textContent;window.f03Observer=new MutationObserver(()=>{const t=time.textContent;if(t!==last&&/^[0-9]+초$/.test(t)){last=t;window.f03Steps.push({time:t,ms:Number(compute.textContent)})}});window.f03Observer.observe(time,{childList:true,characterData:true,subtree:true});const f=t=>{if(window.f03Measure){window.f03Frames.push(t);requestAnimationFrame(f)}};requestAnimationFrame(f)}""")
        start=time.perf_counter();samples=[]
        for k in range(1,5):
            page.locator('#uRun').click()
            expect(page.locator('#uTime')).to_have_text(str(180*k)+'초',timeout=120000)
            expect(page.locator('#uRunState')).to_contain_text('정지',timeout=10000)
            samples.append(rss_tree(os.getpid()))
        wall=(time.perf_counter()-start)*1000
        report=page.evaluate("""()=>{window.f03Measure=false;window.f03Observer.disconnect();const a=window.f03Frames;return {steps:window.f03Steps,rafCount:a.length,rafFps:a.length>1?(a.length-1)*1000/(a.at(-1)-a[0]):null}}""")
        assert len(report['steps'])==12,report
        times=[s['ms'] for s in report['steps']]
        report.update({'wallMs':wall,'computeP50Ms':pct(times,.5),'computeP95Ms':pct(times,.95),'sampledProcessTreeRssBytes':max(samples)})
        page.locator('#tab-0').click()
        page.locator('#uPerfDetails summary').click()
        expect(page.locator('#uPerfStatus')).to_contain_text('모형 720초 / 표시 720초')
        if mode=='optimized':
            expect(page.locator('#uPerfStatus')).to_contain_text('격자 재사용')
            for w,h in [(1280,900),(768,1024),(390,844)]:
                page.set_viewport_size({'width':w,'height':h})
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                page.locator('#uPerfStatus').scroll_into_view_if_needed()
                page.screenshot(path=f'f03-{w}x{h}.png',full_page=True)
        assert not errors,errors
        results[mode]=report
        page.close()
    report={**results,'scope':'same source, same initial state and 12 native steps in fresh pages; headless Chromium RAF callback rate, not GPU presentation FPS; process-tree RSS sampled after 3-step groups includes Playwright driver and browser descendants, shared pages may be double counted'}
    pathlib.Path('f03-evidence').mkdir(exist_ok=True)
    pathlib.Path('f03-evidence/browser-report.json').write_text(json.dumps(report))
    print('F03_MATCHED_BROWSER_PASS',json.dumps(report))
    b.close()
