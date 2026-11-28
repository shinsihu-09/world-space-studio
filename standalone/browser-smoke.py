"""Real browser acceptance on a locally served, allowlisted preview. Requires playwright."""
import json, os, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
url=os.environ.get('PREVIEW_URL','http://127.0.0.1:8000')
with sync_playwright() as p, tempfile.TemporaryDirectory() as tmp:
    browser=p.chromium.launch(headless=True,args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"],executable_path=os.environ.get("CHROMIUM_EXECUTABLE") or None)
    try:
        context=browser.new_context(accept_downloads=True,viewport={'width':820,'height':1180})
        page=context.new_page()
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
        expect(page.locator('#storage')).to_have_text('기기에 자동 저장됨')
        # Inspection must leave active time and persistent bytes untouched.
        before=page.evaluate("async()=>JSON.stringify(await (await import(new URL('persistence.js',location.href))).readRecord())")
        page.locator('#inspectFile').set_input_files(str(dest))
        expect(page.locator('#status')).to_have_text('검사 완료 (세계 변경 없음)',timeout=30000)
        expect(page.locator('#inspection')).to_contain_text('현재 합성 미리보기 호환')
        expect(page.locator('#time')).to_have_text('60초')
        assert page.evaluate("async()=>JSON.stringify(await (await import(new URL('persistence.js',location.href))).readRecord())")==before
        page.reload(wait_until='domcontentloaded')
        expect(page.locator('#time')).to_have_text('60초',timeout=30000)
        expect(page.locator('#storage')).to_have_text('기기 저장본 복원됨')
        # Create another accepted generation and then restore a valid imported file.
        page.locator('#step').click()
        expect(page.locator('#time')).to_have_text('120초',timeout=30000)
        page.locator('#file').set_input_files(str(dest))
        expect(page.locator('#time')).to_have_text('60초',timeout=30000)
        bad=Path(tmp)/'bad.json'; bad.write_text('{bad')
        page.locator('#file').set_input_files(str(bad))
        expect(page.locator('#load')).to_be_enabled(timeout=30000)
        expect(page.locator('#time')).to_have_text('60초')
        expect(page.locator('#status')).not_to_have_text('계산 완료')
        # Concurrent tab cannot overwrite a generation committed by another tab.
        stale=context.new_page(); stale.goto(url,wait_until='domcontentloaded')
        expect(stale.locator('#time')).to_have_text('60초',timeout=30000)
        page.locator('#step').click(); expect(page.locator('#time')).to_have_text('120초',timeout=30000)
        stale.locator('#rain').fill('30'); stale.locator('#step').click(); expect(stale.locator('#time')).to_have_text('120초',timeout=30000)
        expect(stale.locator('#storage')).to_contain_text('다른 탭')
        stale.close()
        # Force failure after a put request: a real IDB transaction must roll back.
        assert page.evaluate("""async () => {
          const p=await import(new URL('persistence.js',location.href));
          const before=await p.readRecord();const orig=IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put=function(...args){orig.apply(this,args);throw Error('injected failure after put');};
          let rejected=false;try{await p.commitRecord(before.token,before.previous,before.current);}catch{rejected=true;}finally{IDBObjectStore.prototype.put=orig;}
          return rejected&&JSON.stringify(await p.readRecord())===JSON.stringify(before);
        }""")
        # Corrupt current record in this test-only browser context, keep previous.
        page.evaluate("""() => new Promise((resolve,reject)=>{
          const q=indexedDB.open('world-space-studio:pages-preview:v1',1);
          q.onerror=()=>reject(q.error);q.onsuccess=()=>{const db=q.result,tx=db.transaction('worlds','readwrite'),s=tx.objectStore('worlds'),g=s.get('accepted');
          g.onsuccess=()=>{const v=g.result;v.current='broken';s.put(v,'accepted');};tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(tx.error);};};})""")
        page.reload(wait_until='domcontentloaded')
        expect(page.locator('#time')).to_have_text('60초',timeout=30000)
        expect(page.locator('#storage')).to_have_text('이전 정상 저장본 복원됨')
        page.locator('#level').select_option('2'); page.locator('#reset').click()
        expect(page.locator('#cells')).to_have_text('96',timeout=30000)
        expect(page.locator('#time')).to_have_text('0초')
        # Both generations corrupt: boot a volatile preview and do not overwrite the damaged record.
        page.evaluate("""() => new Promise((resolve,reject)=>{
          const q=indexedDB.open('world-space-studio:pages-preview:v1',1);
          q.onerror=()=>reject(q.error);q.onsuccess=()=>{const db=q.result,tx=db.transaction('worlds','readwrite'),s=tx.objectStore('worlds'),g=s.get('accepted');g.onsuccess=()=>{const v=g.result;v.current='bad-current';v.previous='bad-previous';s.put(v,'accepted');};tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(tx.error);};};})""")
        page.reload(wait_until='domcontentloaded'); expect(page.locator('#storage')).to_contain_text('기기 저장소 복원 실패',timeout=30000)
        page.locator('#step').click(); expect(page.locator('#time')).to_have_text('60초',timeout=30000)
        expect(page.locator('#storage')).to_contain_text('비활성화')
        assert page.evaluate("""async () => {const p=await import(new URL('persistence.js',location.href));const r=await p.readRecord();return r.current==='bad-current'&&r.previous==='bad-previous';}""")
        # Earth mode is separate. Public CI has no private pinned inputs; only test UI and invalid file rejection.
        page.locator('a[href="./earth.html"]').click()
        expect(page.locator('#earthStorage')).to_have_text('실제 지구 저장소 준비됨',timeout=30000)
        expect(page.locator('#earthStatus')).to_have_text('원본 입력 선택 대기')
        expect(page.locator('#earthImport')).to_be_disabled()
        expect(page.locator('#inputs li')).to_have_count(5)
        expect(page.locator('#earthStep')).to_be_disabled()
        expect(page.locator('#earthExport')).to_be_disabled()
        page.locator('#earthFiles').set_input_files(str(bad))
        expect(page.locator('#earthStatus')).to_contain_text('이름과 크기')
        expect(page.locator('#initialize')).to_be_disabled()
        specs=page.evaluate("async()=> (await import(new URL('earth-model.js',location.href))).EARTH_INPUTS.map(({name,bytes})=>({name,bytes}))")
        page.locator('#earthFiles').set_input_files([{'name':a['name'],'mimeType':'application/json','buffer':bytes(a['bytes'])} for a in specs])
        expect(page.locator('#initialize')).to_be_enabled()
        page.locator('#initialize').click()
        expect(page.locator('#earthStatus')).to_contain_text('Invalid input digest',timeout=30000)
        expect(page.locator('#earthStep')).to_be_disabled()
        expect(page.locator('#earthExport')).to_be_disabled()
        # Fixed viewport: controls on an adjacent panel, never above the globe.
        for w,h in [(1366,768),(820,1180),(390,844),(844,390)]:
            page.set_viewport_size({'width':w,'height':h})
            page.locator('[data-panel="earth"]').click()
            expect(page.locator('#earthGlobe')).to_be_visible()
            assert page.evaluate("""()=>{const g=document.querySelector('.studio-viewport').getBoundingClientRect(),p=document.querySelector('.studio-tools').getBoundingClientRect(),d=document.scrollingElement;return g.width>100&&g.height>50&&(g.right<=p.left+1||g.bottom<=p.top+1)&&d.scrollHeight<=innerHeight+1&&d.scrollWidth<=innerWidth+1}"""), (w,h)
            page.locator('#advanced summary').click()
            page.locator('#fallback').click()
            expect(page.locator('#earthMap')).to_be_visible()
            expect(page.locator('#earthGlobe')).to_be_hidden()
            page.locator('#fallback').click()
            expect(page.locator('#earthGlobe')).to_be_visible()
            page.locator('#advanced summary').click()
            page.locator('[data-panel="calc"]').click(); expect(page.locator('#earthStep')).to_be_visible()
            page.locator('[data-panel="save"]').click(); expect(page.locator('#earthFiles')).to_be_visible()
        page.set_viewport_size({'width':820,'height':1180})
        assert page.evaluate("""async()=>{const m=await import(new URL('earth-observe.js',location.href)),s=await import(new URL('model.js',location.href));const world=s.step(s.start(2),10),id=world.grid.cellIds[0],a=m.observeEarth(world,id),d=m.observeEarth(world,id,'drainage');return a.summary.totalColumns===0&&a.scope.observedWaterTable===false&&d.flowAvailable&&d.path[0]===id&&d.edges.length===4}""")
        # Exercise the actual 3D adapter on a public synthetic fixture, never on private data.
        assert page.evaluate("""async()=>{
          const m=await import(new URL('earth-globe.js',location.href)),core=await import(new URL('engine/world-core.js',location.href));
          const canvas=document.createElement('canvas');canvas.width=480;canvas.height=320;canvas.style.width='480px';canvas.style.height='320px';document.body.append(canvas);
          let status='',selected=null;const globe=m.createEarthGlobe(canvas,{onStatus:s=>status=s,onSelect:s=>selected=s});if(!globe)return false;
          const ids=core.FACE_NAMES.flatMap(f=>Array.from({length:16},(_,i)=>core.createTileId(f,2,i%4,Math.floor(i/4))));
          const frame={ids,terrain:new Float64Array(ids.length).fill(500),depth:new Float64Array(ids.length).fill(.002),rain:new Float64Array(ids.length).fill(.001),soil:new Float64Array(ids.length).fill(.5),change:new Float64Array(ids.length).fill(1e-5)};
          const wait=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          globe.update(frame);await wait();if(!status.includes('3D 표시'))return false;
          const gl=canvas.getContext('webgl'),pixel=new Uint8Array(4);gl.readPixels(Math.floor(canvas.width/2),Math.floor(canvas.height/2),1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);const terrain=Array.from(pixel);if(terrain[1]<35||gl.getError()!==gl.NO_ERROR)return false;
          globe.setLayer('water',100);globe.setRelief(100);globe.korea();await wait();gl.readPixels(Math.floor(canvas.width/2),Math.floor(canvas.height/2),1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);if(pixel[2]<=terrain[2]||gl.getError()!==gl.NO_ERROR)return false;
          const r=canvas.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;const ev=(kind)=>new PointerEvent(kind,{pointerId:1,clientX:x,clientY:y,button:0});canvas.setPointerCapture=()=>{};canvas.dispatchEvent(ev('pointerdown'));canvas.dispatchEvent(ev('pointerup'));
          const good=selected&&selected.id&&selected.lat>35&&selected.lat<36&&selected.lon>127&&selected.lon<129&&selected.terrain===500&&frame.depth[0]===.002&&status.includes('4.6');canvas.remove();return Boolean(good);
        }""")
        # Actual IndexedDB transaction tests, with non-CP36 sentinels confined to the test browser.
        assert page.evaluate("""async()=>{const p=await import(new URL('earth-persistence.js',location.href));const t=await p.commitEarthRecord(null,'bad-current','bad-previous');const before=await p.readEarthRecord();let stale=false,aborted=false;try{await p.commitEarthRecord(null,'overwrite',null);}catch{stale=true;}const orig=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){orig.apply(this,args);throw Error('injected');};try{await p.commitEarthRecord(t,'overwrite','bad-current');}catch{aborted=true;}finally{IDBObjectStore.prototype.put=orig;}return stale&&aborted&&JSON.stringify(before)===JSON.stringify(await p.readEarthRecord());}""")
        page.reload(wait_until='domcontentloaded')
        expect(page.locator('#earthStorage')).to_contain_text('실제 지구 저장소 복원 실패',timeout=30000)
        expect(page.locator('#earthStep')).to_be_disabled()
        assert page.evaluate("""async()=>{const r=await (await import(new URL('earth-persistence.js',location.href))).readEarthRecord();return r.current==='bad-current'&&r.previous==='bad-previous';}""")
        page.locator('a[href="./index.html"]').click()
        expect(page.locator('#storage')).to_contain_text('기기 저장소 복원 실패',timeout=30000)
        assert page.evaluate("""async () => {const p=await import(new URL('persistence.js',location.href));const r=await p.readRecord();return r.current==='bad-current'&&r.previous==='bad-previous';}""")
        assert not errors,errors
        print('PASS: Chromium UI, module Worker, calculation, conservation display, canvas, CP36 export/import, persistence, corrupt-current fallback, stale-tab conflict, reset')
    finally:
        browser.close()
