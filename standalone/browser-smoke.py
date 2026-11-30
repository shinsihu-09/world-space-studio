"""Real browser acceptance on a locally served, allowlisted preview. Requires playwright."""
import json, os, re, tempfile, time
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
        # Real public data automatic bootstrap: no file selection, real worker and IDB.
        fresh=browser.new_context(viewport={'width':820,'height':1180})
        ep=fresh.new_page(); ep.goto(url.rstrip('/')+'/earth.html',wait_until='domcontentloaded')
        expect(ep.locator('#earthCells')).to_have_text('49,152',timeout=120000)
        expect(ep.locator('#earthTime')).to_have_text('0초')
        expect(ep.locator('#earthStorage')).to_contain_text('자동 저장됨')
        ep.locator('[data-panel="calc"]').click();ep.locator('#earthStep').click()
        expect(ep.locator('#earthTime')).to_have_text('60초',timeout=120000)
        ep.reload(wait_until='domcontentloaded');expect(ep.locator('#earthTime')).to_have_text('60초',timeout=120000)
        expect(ep.locator('#earthStorage')).to_contain_text('저장본 복원됨')
        # Real Earth adaptive branch: actual UI taps, Worker computation, independent
        # IndexedDB, reload/replay, extension, and unchanged accepted fixed world.
        ep_errors=[]
        ep.on('pageerror',lambda error: ep_errors.append(str(error)))
        fixed_fingerprint="""async()=>{
          const p=await import(new URL('earth-persistence.js',location.href)),r=await p.readEarthRecord();
          const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),v=>v.toString(16).padStart(2,'0')).join('');
          return {token:r.token,current:await hash(r.current),previous:r.previous===null?null:await hash(r.previous)};
        }"""
        branch_summary="""async()=>{
          const p=await import(new URL('engine/w3-adaptive-store.js',location.href)),r=await p.readAdaptiveRecord();
          if(!r)return null;
          const c=r.capsule;
          return {token:r.token,schema:c.schema,parent:c.parent,baseDigest:c.baseDigest,forcingDigest:c.forcingDigest,steps:c.steps,intervals:c.intervals};
        }"""
        fixed_before=ep.evaluate(fixed_fingerprint)
        assert ep.evaluate(branch_summary) is None
        def open_adaptive_tools():
            ep.locator('[data-panel="earth"]').click()
            advanced=ep.locator('#advanced')
            if advanced.get_attribute('open') is None:
                advanced.locator(':scope > summary').click()
            details=advanced.locator('details').filter(has=ep.locator('summary',has_text='적응 격자 실험 저장'))
            if details.get_attribute('open') is None:
                details.locator(':scope > summary').click()
        open_adaptive_tools()
        ep.locator('#adaptiveReplay').click()
        expect(ep.locator('#adaptiveResult')).to_contain_text('저장된 적응 격자 실험이 없습니다',timeout=30000)
        assert ep.evaluate(branch_summary) is None
        # Use only genuine canvas clicks; sample the visible central disk until a
        # level-6 parent is selected (level-7 children cannot be split here).
        expect(ep.locator('#earthGlobe')).to_be_visible()
        globe=ep.locator('#earthGlobe')
        bounds=globe.bounding_box()
        assert bounds and min(bounds['width'],bounds['height'])>100
        scale=min(bounds['width'],bounds['height'])
        found=False
        for dx,dy in [(0,0)]+[(x,y) for y in (-.24,-.12,0,.12,.24) for x in (-.24,-.12,0,.12,.24) if x or y]:
            globe.click(position={'x':bounds['width']/2+dx*scale,'y':bounds['height']/2+dy*scale})
            if ep.locator('#adaptiveStart').is_enabled():
                found=True
                break
        assert found, 'No visible level-6 Earth cell selected'
        parent=ep.locator('#cellInfo').inner_text().split(' · ')[0]
        assert parent.split('/')[1]=='6',parent
        ep.once('dialog',lambda dialog:dialog.accept())
        ep.locator('#adaptiveStart').click()
        expect(ep.locator('#adaptiveResult')).to_contain_text('실험 120초 · 1/3단계',timeout=180000)
        expect(ep.locator('#adaptiveResult')).to_contain_text('49,155셀')
        first=ep.evaluate(branch_summary)
        assert first and first['schema']=='w3-local-replay-v1' and first['parent']==parent and first['steps']==1
        assert first['baseDigest']==fixed_before['current'], 'Branch did not bind the accepted base CP36'
        assert first['intervals'][0]['start']=='60000000' and first['intervals'][0]['end']=='120000000'
        expect(ep.locator('#earthTime')).to_have_text('60초')
        expect(ep.locator('#earthCells')).to_have_text('49,152')
        assert ep.evaluate(fixed_fingerprint)==fixed_before
        ep.reload(wait_until='domcontentloaded')
        expect(ep.locator('#earthTime')).to_have_text('60초',timeout=120000)
        open_adaptive_tools()
        ep.locator('#adaptiveReplay').click()
        expect(ep.locator('#adaptiveResult')).to_contain_text('실험 120초 · 1/3단계',timeout=180000)
        assert ep.evaluate(branch_summary)==first, 'Read-only replay modified the stored branch'
        ep.locator('#adaptiveExtend').click()
        expect(ep.locator('#adaptiveResult')).to_contain_text('실험 180초 · 2/3단계',timeout=180000)
        extended=ep.evaluate(branch_summary)
        assert extended['steps']==2 and extended['token']!=first['token']
        assert extended['parent']==parent and extended['baseDigest']==first['baseDigest']
        assert extended['forcingDigest']==first['forcingDigest'] and extended['intervals'][0]==first['intervals'][0]
        assert extended['intervals'][1]['start']=='120000000' and extended['intervals'][1]['end']=='180000000'
        assert all(abs(i['rainResidualKg'])<=1e-10*max(1,abs(i['rainKg'])) and abs(i['waterResidualM3'])<=1e-3 and i['postings']>0 and len(i['physicalDigest'])==64 for i in extended['intervals'])
        expect(ep.locator('#earthTime')).to_have_text('60초')
        expect(ep.locator('#earthCells')).to_have_text('49,152')
        assert ep.evaluate(fixed_fingerprint)==fixed_before
        assert not ep_errors,ep_errors
        print('PASS actual Earth adaptive browser branch, UI-selected parent, reload/replay, 2 intervals, fixed CP36 unchanged:',parent)
        # Continuous mode: real accepted worker steps and persistent stop.
        ep.locator('[data-panel="calc"]').click()
        expect(ep.locator('#earthAuto')).to_be_enabled()
        ep.locator('#earthAuto').click()
        expect(ep.locator('#earthAuto')).to_have_attribute('aria-pressed','true')
        expect(ep.locator('#earthStep')).to_be_disabled()
        ep.locator('[data-panel="earth"]').click()
        expect(ep.locator('#earthAutoStop')).to_be_visible()
        ep.locator('#globePlus').click()
        # CSP deliberately disallows string eval. Poll genuine visible state in
        # Python; allow later multiples if the next frame arrives before polling.
        deadline=time.monotonic()+180
        while True:
            elapsed=int(''.join(c for c in ep.locator('#earthTime').inner_text() if c.isdigit()) or '0')
            if elapsed>=180:
                break
            assert ep.locator('#earthAuto').get_attribute('aria-pressed')=='true', ep.locator('#earthAutoStatus').inner_text()
            assert time.monotonic()<deadline, (elapsed,ep.locator('#earthStatus').inner_text(),ep.locator('#earthAutoStatus').inner_text(),ep.locator('#earthStorage').inner_text())
            ep.wait_for_timeout(100)
        assert elapsed%60==0
        ep.locator('#earthAutoStop').click()
        ep.locator('[data-panel="calc"]').click()
        expect(ep.locator('#earthAuto')).to_have_attribute('aria-pressed','false')
        expect(ep.locator('#earthStep')).to_be_enabled(timeout=120000)
        expect(ep.locator('#earthStorage')).to_contain_text('자동 저장됨')
        stopped=ep.locator('#earthTime').inner_text()
        stopped_record=ep.evaluate(fixed_fingerprint)
        ep.wait_for_timeout(1000)
        assert ep.locator('#earthTime').inner_text()==stopped
        assert ep.evaluate(fixed_fingerprint)==stopped_record
        ep.reload(wait_until='domcontentloaded')
        expect(ep.locator('#earthTime')).to_have_text(stopped,timeout=120000)
        ep.locator('[data-panel="calc"]').click()
        expect(ep.locator('#earthAuto')).to_have_attribute('aria-pressed','false')
        expect(ep.locator('#earthAuto')).to_be_enabled()
        assert ep.evaluate(fixed_fingerprint)==stopped_record
        assert not ep_errors,ep_errors
        print('PASS actual Earth continuous start, observation zoom, stop, saved reload:',stopped)
        # Deterministic visibility-event simulation in the actual page, while a
        # real Worker request is in flight. No OS background claim is made.
        base_seconds=int(''.join(c for c in stopped if c.isdigit()))
        ep.evaluate("""()=>{
          const button=document.querySelector('#earthAuto');
          if(button.disabled||document.hidden)throw Error('auto not available');
          button.click();
          Object.defineProperty(document,'hidden',{configurable:true,value:true});
          document.dispatchEvent(new Event('visibilitychange'));
        }""")
        expect(ep.locator('#earthAuto')).to_have_attribute('aria-pressed','false')
        expect(ep.locator('#earthTime')).to_have_text(f'{base_seconds+60:,}초',timeout=120000)
        expect(ep.locator('#earthStep')).to_be_enabled(timeout=120000)
        expect(ep.locator('#earthAuto')).to_be_disabled()
        hidden_record=ep.evaluate(fixed_fingerprint)
        ep.wait_for_timeout(1000)
        expect(ep.locator('#earthTime')).to_have_text(f'{base_seconds+60:,}초')
        assert ep.evaluate(fixed_fingerprint)==hidden_record
        ep.evaluate("""()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));}""")
        expect(ep.locator('#earthAuto')).to_be_enabled()
        expect(ep.locator('#earthAuto')).to_have_attribute('aria-pressed','false')
        ep.wait_for_timeout(500)
        assert ep.evaluate(fixed_fingerprint)==hidden_record
        print('PASS Earth auto simulated visibility stop, one in-flight commit, no auto resume')
        # Real same-origin storage conflict. Another tab commits first; the
        # stale worker must stop auto and must not overwrite the newer record.
        other=fresh.new_page()
        other.goto(url.rstrip('/')+'/earth.html',wait_until='domcontentloaded')
        expect(other.locator('#earthTime')).to_have_text(f'{base_seconds+60:,}초',timeout=120000)
        other.locator('[data-panel="calc"]').click()
        other.locator('#earthStep').click()
        expect(other.locator('#earthTime')).to_have_text(f'{base_seconds+120:,}초',timeout=120000)
        expect(other.locator('#earthStorage')).to_contain_text('자동 저장됨')
        winner=other.evaluate(fixed_fingerprint)
        assert winner['token']!=hidden_record['token']
        assert winner['previous']==hidden_record['current']
        other.close()
        ep.bring_to_front()
        expect(ep.locator('#earthAuto')).to_be_enabled()
        ep.locator('#earthAuto').click()
        expect(ep.locator('#earthStorage')).to_contain_text('저장 실패',timeout=120000)
        expect(ep.locator('#earthAuto')).to_have_attribute('aria-pressed','false')
        expect(ep.locator('#earthAuto')).to_be_disabled()
        expect(ep.locator('#earthAutoStatus')).to_contain_text('기기 저장 불가')
        expect(ep.locator('#earthTime')).to_have_text(f'{base_seconds+120:,}초')
        ep.wait_for_timeout(1000)
        expect(ep.locator('#earthTime')).to_have_text(f'{base_seconds+120:,}초')
        assert ep.evaluate(fixed_fingerprint)==winner, 'stale auto overwrote accepted record'
        ep.reload(wait_until='domcontentloaded')
        expect(ep.locator('#earthTime')).to_have_text(f'{base_seconds+120:,}초',timeout=120000)
        ep.locator('[data-panel="calc"]').click()
        expect(ep.locator('#earthAuto')).to_be_enabled()
        expect(ep.locator('#earthAuto')).to_have_attribute('aria-pressed','false')
        assert ep.evaluate(fixed_fingerprint)==winner
        assert not ep_errors,ep_errors
        print('PASS Earth auto stale-tab storage conflict, fail-closed repeat, winner preserved')
        fresh.close()
        # Simulate unavailable public module; manual fallback remains safe.
        context.route('**/earth-public-inputs.js',lambda route:route.abort())
        page.locator('a[href="./earth.html"]').click()
        expect(page.locator('#earthStorage')).to_have_text('실제 지구 저장소 준비됨',timeout=30000)
        expect(page.locator('#earthStatus')).to_contain_text('자동 초기화 실패',timeout=120000)
        page.locator('[data-panel="save"]').click()
        page.locator('[data-tool="save"] > details > summary').filter(has_text='수동 입력 (선택)').click()
        expect(page.locator('#previewMode')).to_be_visible()
        expect(page.locator('#previewMode')).to_contain_text('지형 미리보기')
        expect(page.locator('#earthCells')).to_have_text('—')
        expect(page.locator('#globeLayer')).to_be_disabled()
        expect(page.locator('#earthGlobe')).to_be_visible()
        assert page.evaluate("async()=>{const f=(await import(new URL('earth-preview.js',location.href))).previewFrame();return f.ids.length===6144&&f.preview&&f.depth.every(Number.isNaN)}")
        expect(page.locator('#earthImport')).to_be_disabled()
        expect(page.locator('#inputs li')).to_have_count(5)
        expect(page.locator('#earthStep')).to_be_disabled()
        expect(page.locator('#remeshTrial')).to_be_disabled()
        for id in ['adaptiveStart','adaptiveReplay','adaptiveExtend']: expect(page.locator('#'+id)).to_be_disabled()
        expect(page.locator('#earthExport')).to_be_disabled()
        page.locator('#earthFiles').set_input_files(str(bad))
        expect(page.locator('#earthStatus')).to_contain_text('이름과 크기')
        expect(page.locator('#initialize')).to_be_disabled()
        specs=page.evaluate("async()=> (await import(new URL('earth-model.js',location.href))).EARTH_INPUTS.map(({name,bytes})=>({name,bytes}))")
        bundle_bytes=8+sum(a['bytes'] for a in specs)
        page.locator('#earthBundle').set_input_files({'name':'bad.wsearth','mimeType':'application/octet-stream','buffer':b'bad'})
        expect(page.locator('#initialize')).to_be_disabled()
        page.locator('#earthBundle').set_input_files({'name':'bad.wsearth','mimeType':'application/octet-stream','buffer':b'WSEARTH1'+bytes(bundle_bytes-8)})
        expect(page.locator('#initialize')).to_be_enabled()
        page.locator('#initialize').click()
        expect(page.locator('#earthStatus')).to_contain_text('Invalid input digest',timeout=30000)
        expect(page.locator('#earthStep')).to_be_disabled()
        assert page.evaluate("async()=>{const m=await import(new URL('engine/w2-interval-ledger.js',location.href)),p=await import(new URL('model.js',location.href));const a=p.start(2),b=p.step(a,10),l=m.buildIntervalLedger(a,b);return l.postings>0&&l.end.pools.groundwater.amount===null&&Math.abs(l.checks.water.residual)<=l.checks.water.tolerance}")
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
            page.locator('#advanced > summary').filter(has_text='고급 도구').click()
            page.locator('#fallback').click()
            expect(page.locator('#earthMap')).to_be_visible()
            expect(page.locator('#earthGlobe')).to_be_hidden()
            page.locator('#fallback').click()
            expect(page.locator('#earthGlobe')).to_be_visible()
            page.locator('#advanced > summary').filter(has_text='고급 도구').click()
            page.locator('[data-panel="calc"]').click(); expect(page.locator('#earthStep')).to_be_visible()
            page.locator('[data-panel="save"]').click(); expect(page.locator('#publicInitialize')).to_be_visible()
        page.set_viewport_size({'width':820,'height':1180})
        assert page.evaluate("""async()=>{const t=await import(new URL('engine/w3-remesh-trial.js',location.href)),m=await import(new URL('model.js',location.href));try{t.trialRemesh(m.start(2),'PX/6/0/0');return false}catch(e){return e.message.includes('PROFILE')}}""")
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
        # Full-size mixed-resolution public fixture: rendering workload only, not Earth data.
        # Rebuild GPU buffers after a real WEBGL_lose_context event without restarting the page.
        large=page.evaluate("""async()=>{
          const m=await import(new URL('earth-globe.js',location.href)),core=await import(new URL('engine/world-core.js',location.href));
          const canvas=document.createElement('canvas');canvas.style.width='480px';canvas.style.height='320px';document.body.append(canvas);
          let status='',available=true;const globe=m.createEarthGlobe(canvas,{onStatus:s=>status=s,onAvailability:v=>available=v});if(!globe)throw Error('WebGL unavailable');
          const ids=[];let ordinal=0;for(const f of core.FACE_NAMES)for(let y=0;y<64;y++)for(let x=0;x<64;x++){
            const id=core.createTileId(f,6,x,y);if(ordinal++%3===0)ids.push(...core.getTileChildren(id));else ids.push(id);
          }
          if(ids.length!==49152)throw Error('Incorrect full-size fixture');
          const frame={ids,terrain:Float64Array.from(ids,(_,i)=>500+i%31),depth:new Float64Array(ids.length).fill(.002),rain:new Float64Array(ids.length).fill(.001),soil:new Float64Array(ids.length).fill(.5),change:new Float64Array(ids.length).fill(1e-5)};
          const wait=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          let t=performance.now();if(!globe.update(frame))throw Error('Full-scale frame upload failed');await wait();const firstMs=performance.now()-t;
          const gl=canvas.getContext('webgl'),pixel=new Uint8Array(4);const read=()=>{gl.readPixels(Math.floor(canvas.width/2),Math.floor(canvas.height/2),1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);if(gl.getError()!==gl.NO_ERROR)throw Error('GL error');return Array.from(pixel);};const first=read();if(first[1]<35)throw Error('No globe pixels');
          const times=[];for(const l of m.LAYERS){t=performance.now();globe.setLayer(l,1);await wait();read();times.push(performance.now()-t);}
          const next={...frame,depth:new Float64Array(ids.length).fill(.004)};globe.setLayer('water',100);globe.update(next);await wait();const water=read();if(water[2]<40)throw Error('Water layer missing');
          const ext=gl.getExtension('WEBGL_lose_context');if(!ext)throw Error('Context-loss test extension unavailable');
          const event=(name)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(name+' timeout')),15000);canvas.addEventListener(name,()=>{clearTimeout(timer);resolve();},{once:true});});
          const lost=event('webglcontextlost');ext.loseContext();await lost;if(available)throw Error('Lost context not reported');
          // A new physical frame arriving during graphics loss must be retained for recovery.
          const latest={...next,depth:new Float64Array(ids.length).fill(.009)};globe.update(latest);await new Promise(r=>setTimeout(r,100));const restored=event('webglcontextrestored');ext.restoreContext();await restored;await wait();if(!available||!status.includes('3D 표시'))throw Error('GPU recovery failed');const recovered=read();if(recovered[2]<water[2])throw Error('Latest frame not restored');
          if(frame.depth[0]!==.002||next.depth[0]!==.004||latest.depth[0]!==.009)throw Error('Display mutated input');
          canvas.remove();return {cells:ids.length,firstMs,layerMs:times,contextRecovered:true};
        }""")
        print('PASS full-scale synthetic WebGL, six layers, context loss/recovery:',large)
        # Large browser IDB records (sentinels, not valid CP36) exercise transaction capacity and exact bytes.
        assert page.evaluate("""async()=>{const p=await import(new URL('earth-persistence.js',location.href));const a='A'.repeat(17718039),b='B'.repeat(17208724);const t=await p.commitEarthRecord(null,a,null);const u=await p.commitEarthRecord(t,b,a);const r=await p.readEarthRecord();if(r.token!==u||r.current!==b||r.previous!==a)return false;await p.commitEarthRecord(u,'bad-current','bad-previous');return true;}""")
        print('PASS browser two-generation large record capacity and exact readback: 34926763 characters')
        # Experimental DB is isolated; test CAS using non-world sentinels only.
        assert page.evaluate("""async()=>{const s=await import(new URL('engine/w3-adaptive-store.js',location.href)),p=await import(new URL('earth-persistence.js',location.href));const fixed=JSON.stringify(await p.readEarthRecord());if(await s.readAdaptiveRecord()!==null)return false;const t=await s.commitAdaptiveRecord(null,{sentinel:1});let stale=false;try{await s.commitAdaptiveRecord(null,{sentinel:2})}catch{stale=true}const r=await s.readAdaptiveRecord();return stale&&r.token===t&&r.capsule.sentinel===1&&JSON.stringify(await p.readEarthRecord())===fixed;}""" )
        # Actual IndexedDB transaction tests, with non-CP36 sentinels confined to the test browser.
        assert page.evaluate("""async()=>{const p=await import(new URL('earth-persistence.js',location.href));const before=await p.readEarthRecord();const t=before.token;let stale=false,aborted=false;try{await p.commitEarthRecord(null,'overwrite',null);}catch{stale=true;}const orig=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){orig.apply(this,args);throw Error('injected');};try{await p.commitEarthRecord(t,'overwrite','bad-current');}catch{aborted=true;}finally{IDBObjectStore.prototype.put=orig;}return stale&&aborted&&JSON.stringify(before)===JSON.stringify(await p.readEarthRecord());}""")
        page.reload(wait_until='domcontentloaded')
        expect(page.locator('#earthStorage')).to_contain_text('실제 지구 저장소 복원 실패',timeout=30000)
        expect(page.locator('#earthStep')).to_be_disabled()
        assert page.evaluate("""async()=>{const r=await (await import(new URL('earth-persistence.js',location.href))).readEarthRecord();return r.current==='bad-current'&&r.previous==='bad-previous';}""")
        page.locator('a[href="./index.html"]').click()
        expect(page.locator('#storage')).to_contain_text('기기 저장소 복원 실패',timeout=30000)
        assert page.evaluate("""async () => {const p=await import(new URL('persistence.js',location.href));const r=await p.readRecord();return r.current==='bad-current'&&r.previous==='bad-previous';}""")
        # Opt-in nature workspace uses real manager and separate file checkpoints.
        page.goto(url.rstrip('/')+'/mvp.html',wait_until='domcontentloaded')
        mvp_console=[]
        page.on('console',lambda msg:mvp_console.append(msg.text) if msg.type=='error' else None)
        try:
            expect(page.locator('#mvpStart')).to_be_enabled(timeout=35000)
            expect(page.locator('#mvpStatus')).to_have_text('실험 시작 가능')
            page.locator('#mvpStart').click()
            expect(page.locator('#mvpTime')).to_have_text('0초',timeout=30000)
        except Exception:
            print('MVP09_UI_BOOT',page.locator('#mvpStatus').inner_text(), 'pageErrors:',errors,'console:',mvp_console)
            raise
        page.locator('#mvpStep').click()
        expect(page.locator('#mvpTime')).to_have_text('60초',timeout=30000)
        page.locator('[data-view="environment"]').click()
        expect(page.locator('#mvpPanel')).to_contain_text('토양')
        page.locator('[data-view="ecology"]').click()
        expect(page.locator('#mvpPanel')).to_contain_text('초식동물')
        with page.expect_download(timeout=30000) as d:
            page.locator('#mvpExport').click()
        mvpfile=Path(tmp)/'mvp.json';d.value.save_as(mvpfile)
        page.locator('#mvpRun').click()
        page.locator('#mvpStop').click()
        expect(page.locator('#mvpStep')).to_be_enabled(timeout=30000)
        page.once('dialog',lambda dialog:dialog.accept())
        page.locator('#mvpImport').set_input_files(str(mvpfile))
        expect(page.locator('#mvpTime')).to_have_text('60초',timeout=30000)
        expect(page.locator('#mvpStatus')).to_have_text('복원 완료')
        assert page.evaluate("async()=>{const r=await (await import('./earth-persistence.js')).readEarthRecord();return r.current==='bad-current'&&r.previous==='bad-previous';}")
        # Safe split profile: the synthetic workspace must not offer a broken
        # native startup. Native computation remains covered above in earth.html
        # and in the unchanged 60-step integration test.
        print('PASS MVP synthetic start, step, observations, run-stop, checkpoint and native DB isolation')
        expect(page.locator('#mvpMode')).to_have_count(0)
        expect(page.locator('#mvpEarthLink')).to_have_attribute('href','./earth.html')
        assert page.evaluate("""async()=>{
          const w=new Worker(new URL('mvp-worker.js',location.href),{type:'module'});
          try{return await new Promise((resolve,reject)=>{
            const timer=setTimeout(()=>reject(Error('isolated worker timeout')),30000);
            w.onerror=e=>{clearTimeout(timer);reject(Error(e.message||'worker error'));};
            w.onmessage=({data:m})=>{
              if(m.kind==='boot-error'){clearTimeout(timer);reject(Error(m.error));}
              if(m.kind==='ready')w.postMessage({id:1,kind:'start',mode:'native-external-forcing'});
              if(m.id===1){clearTimeout(timer);resolve(m.error?.includes('MVP_SYNTHETIC_ONLY')===true&&!m.observation);}
            };
          });}finally{w.terminate();}
        }""")
        expect(page.locator('#mvpTime')).to_have_text('60초')
        page.locator('#mvpHumans').select_option('5')
        page.locator('#mvpStart').click()
        expect(page.locator('#mvpTime')).to_have_text('0초',timeout=30000)
        page.locator('[data-view="agents"]').click()
        expect(page.locator('#mvpPanel')).to_contain_text('H5')
        page.locator('#mvpStep').click()
        expect(page.locator('#mvpTime')).to_have_text('60초',timeout=30000)
        expect(page.locator('#mvpPanel')).to_contain_text('승인')
        with page.expect_download(timeout=30000) as human_download:
            page.locator('#mvpExport').click()
        human_file=Path(tmp)/'mvp-humans.json';human_download.value.save_as(human_file)
        page.locator('#mvpImport').set_input_files(str(human_file))
        expect(page.locator('#mvpStatus')).to_have_text('복원 완료',timeout=30000)
        expect(page.locator('#mvpPanel')).to_contain_text('H5')
        print('PASS MVP10 human agents, actions, export and restore')
        page.locator('#mvpHumans').select_option('v10')
        page.locator('#mvpStart').click()
        expect(page.locator('#mvpTime')).to_have_text('0초',timeout=30000)
        page.locator('[data-view="economy"]').click()
        expect(page.locator('#mvpPanel')).to_contain_text('교환 건수')
        page.locator('#mvpStep').click()
        expect(page.locator('#mvpTime')).to_have_text('60초',timeout=30000)
        expect(page.locator('#mvpPanel')).to_contain_text('stock:H1')
        with page.expect_download(timeout=30000) as economy_download:
            page.locator('#mvpExport').click()
        economy_file=Path(tmp)/'mvp-economy.json';economy_download.value.save_as(economy_file)
        page.locator('#mvpImport').set_input_files(str(economy_file))
        expect(page.locator('#mvpStatus')).to_have_text('복원 완료',timeout=30000)
        expect(page.locator('#mvpPanel')).to_contain_text('stock:H1')
        print('PASS MVP11 village production, trade ledger, inventory and checkpoint')
        # Release: actual browser, multi-step run, manual local storage, reload,
        # explicit restore, CAS rejection and previous generation readback.
        page.set_viewport_size({'width':768,'height':1024})
        for key in ['#mvpStep','#mvpRun','#mvpStop','#mvpLocalSave','#mvpExport','#mvpImport']:
            expect(page.locator(key)).to_be_visible()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        # CSP-compatible locator assertion; select 60 intervals to allow time to stop.
        page.locator('#mvpRunLimit').select_option('60')
        page.locator('#mvpRun').click()
        expect(page.locator('#mvpTime')).to_have_text(re.compile(r'^(?:'+'|'.join(str(n) for n in range(240,3661,60))+r')초$'),timeout=30000)
        expect(page.locator('#mvpStop')).to_be_enabled()
        page.locator('#mvpStop').click()
        expect(page.locator('#mvpLocalSave')).to_be_enabled(timeout=30000)
        saved_time=page.locator('#mvpTime').inner_text()
        assert 240 <= int(saved_time[:-1]) < 3660, saved_time
        # Verify that stop prevents further accepted intervals.
        page.wait_for_timeout(400)
        expect(page.locator('#mvpTime')).to_have_text(saved_time)
        page.locator('#mvpLocalSave').click()
        expect(page.locator('#mvpStatus')).to_have_text('기기 저장 완료',timeout=30000)
        expect(page.locator('#mvpStorage')).to_contain_text('기기 저장 토큰')
        page.reload(wait_until='domcontentloaded')
        expect(page.locator('#mvpStart')).to_be_enabled(timeout=35000)
        expect(page.locator('#mvpTime')).to_have_text('—')
        page.locator('#mvpLocalLoad').click()
        expect(page.locator('#mvpStatus')).to_have_text('기기 복원 완료',timeout=30000)
        expect(page.locator('#mvpTime')).to_have_text(saved_time)
        page.locator('[data-view="agents"]').click()
        expect(page.locator('#mvpPanel')).to_contain_text('H10')
        expect(page.locator('#mvpPanel')).to_contain_text('승인')
        page.locator('#mvpStep').click()
        expect(page.locator('#mvpTime')).to_have_text(str(int(saved_time[:-1])+60)+'초',timeout=30000)
        # Simulate another tab using the same accepted slot; no mock record.
        assert page.evaluate("""async()=>{const a=await import('./mvp/world-manager.js');const r=await a.readMvpBrowserSlot();const token=await a.commitMvpBrowserSlot(r.token,r.current);const now=await a.readMvpBrowserSlot();return now.token===token&&now.previous===r.current;}""")
        page.once('dialog',lambda dialog:dialog.accept())
        page.locator('#mvpLocalSave').click()
        expect(page.locator('#mvpStatus')).to_contain_text('SAVE_CONFLICT',timeout=30000)
        expect(page.locator('#mvpTime')).to_have_text(str(int(saved_time[:-1])+60)+'초')
        with page.expect_download(timeout=30000) as fallback_download:
            page.locator('#mvpExport').click()
        fallback_download.value.save_as(Path(tmp)/'mvp-release-fallback.json')
        page.locator('#mvpLocalPrevious').click()
        expect(page.locator('#mvpStatus')).to_contain_text('이전 저장본 복원 완료',timeout=30000)
        expect(page.locator('#mvpTime')).to_have_text(saved_time)
        page.set_viewport_size({'width':390,'height':844})
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        for key in ['#mvpStep','#mvpLocalSave','#mvpExport']:
            expect(page.locator(key)).to_be_visible()
        page.set_viewport_size({'width':1280,'height':900})
        with page.expect_download(timeout=30000) as final_download:
            page.locator('#mvpExport').click()
        final_download.value.save_as(Path(tmp)/'mvp-release-final.json')
        print('PASS MVP12 multi-step run/stop, reload, local restore, stale save rejection, previous generation, file fallback and responsive widths')
        page.locator('#mvpEarthLink').click()
        expect(page.locator('#earthStorage')).to_contain_text('실제 지구 저장소 복원 실패',timeout=30000)
        expect(page.locator('#earthStep')).to_be_disabled()
        assert page.evaluate("async()=>{const r=await (await import('./earth-persistence.js')).readEarthRecord();return r.current==='bad-current'&&r.previous==='bad-previous';}")
        page.locator('a[href="./mvp.html"]').click()
        expect(page.locator('#mvpStart')).to_be_enabled(timeout=35000)
        expect(page.locator('#mvpTime')).to_have_text('—')
        print('PASS MVP split-profile navigation, native start rejection, original native DB unchanged')
        # Registry tools are operated through their visible category.
        tool_groups={"uStart": "file","uBundle": "file","uSave": "file","uRestore": "file","uPrevious": "file","uExport": "file","uImport": "file","uCancelRestore": "file","uReset": "file","uGlobeReset": "observe","uPlus": "observe","uMinus": "observe","uFallback": "observe","uObserve": "observe","uLayer": "environment","uRegionCreate": "region","uAmount": "region","uWithdraw": "region","uReturn": "region","uEcoStart": "region","uVillageStart": "region"}
        def tool(p,id):
            group=tool_groups[id]
            toggle=p.locator('#group-'+group)
            if toggle.get_attribute('aria-expanded')!='true': toggle.click()
            return p.locator('#'+id)
        # U02 negative control: existing route intentionally blocks the public module.
        page.goto(url.rstrip('/')+'/unified.html',wait_until='domcontentloaded')
        expect(page.locator('#uStart')).to_be_enabled(timeout=35000)
        tool(page,'uStart').click()
        expect(page.locator('#uStatus')).to_contain_text('공개 원본 로딩 실패',timeout=30000)
        expect(page.locator('#uTime')).to_have_text('—')
        expect(page.locator('#uStep')).to_be_disabled()
        expect(page.locator('#uBundle')).to_be_enabled()
        # Remove the deliberate fault before positive testing. Fresh document
        # in the SAME context preserves the existing IndexedDB isolation proof.
        context.unroute('**/earth-public-inputs.js')
        page.close()
        page=context.new_page()
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.goto(url.rstrip('/')+'/unified.html',wait_until='domcontentloaded')
        expect(page.locator('#uStart')).to_be_enabled(timeout=35000)
        u02_console=[]
        page.on('console',lambda msg:u02_console.append(msg.text) if msg.type=='error' else None)
        tool(page,'uStart').click()
        try:
            deadline=time.monotonic()+120
            while page.locator('#uTime').inner_text()!='0초':
                u_status=page.locator('#uStatus').inner_text()
                if '실패' in u_status or '거절:' in u_status or 'Worker 오류:' in u_status:
                    raise AssertionError(u_status)
                if time.monotonic()>deadline:
                    raise AssertionError('U02 initialization deadline: '+u_status)
                page.wait_for_timeout(200)
        except Exception:
            print('U02_UI_DIAGNOSTIC',page.locator('#uStatus').inner_text(), 'globe:',page.locator('#uGlobeStatus').inner_text(),'errors:',errors,'console:',u02_console)
            raise
        expect(page.locator('#uCells')).to_have_text('49152')
        for n in [60,120,180]:
            page.locator('#uStep').click()
            expect(page.locator('#uTime')).to_have_text(str(n)+'초',timeout=60000)
            expect(page.locator('#uAudit')).to_contain_text('통과')
        expect(page.locator('#uCompute')).not_to_have_text('—')
        if not page.locator('#uMap').is_visible():
            tool(page,'uFallback').click()
        expect(page.locator('#uMap')).to_be_visible()
        box=page.locator('#uMap').bounding_box()
        page.locator('#uMap').click(position={'x':box['width']*0.625,'y':box['height']*0.5})
        expect(page.locator('#uObserve')).to_be_enabled()
        selected_cell=page.locator('#uSelection').inner_text()
        assert re.fullmatch(r'[PN][XYZ]/\d+/\d+/\d+',selected_cell),selected_cell
        tool(page,'uObserve').click()
        expect(page.locator('#uStatus')).to_have_text('관측 완료',timeout=30000)
        expect(page.locator('#uObservation')).to_contain_text('surfaceElevationM')
        assert page.evaluate("async()=>{const r=await (await import('./earth-persistence.js')).readEarthRecord();return r.current==='bad-current'&&r.previous==='bad-previous';}")
        print('PASS U02 public input, 3 native steps, cell selection, inspection and legacy storage isolation; last step ms:',page.locator('#uCompute').inner_text())
        # U03: choose an actual cell via the existing map, register it, preserve
        # physical time on rejected withdrawal and verify region updates on step.
        tool(page,'uRegionCreate').click()
        expect(page.locator('#uStatus')).to_have_text('지역 등록 완료',timeout=30000)
        expect(page.locator('#uRegionStatus')).to_contain_text(selected_cell)
        expect(page.locator('#uRegionInventory')).to_have_text('지역 재고: 0 m³')
        tool(page,'uAmount').fill('1000000000000000000000000000000')
        tool(page,'uWithdraw').click()
        expect(page.locator('#uStatus')).to_contain_text('SHORTAGE',timeout=30000)
        expect(page.locator('#uTime')).to_have_text('180초')
        expect(page.locator('#uRegionInventory')).to_have_text('지역 재고: 0 m³')
        page.locator('#uStep').click()
        expect(page.locator('#uTime')).to_have_text('240초',timeout=60000)
        expect(page.locator('#uRegionStatus')).to_contain_text(selected_cell)
        expect(page.locator('#uAudit')).to_contain_text('통과')
        print('PASS U03 region registration, rejected withdrawal rollback, continuing native calculation')
        # Select a positive-elevation soil plot on a new isolated memory session.
        # The previous selected region may be ocean; never seed it automatically.
        page.once('dialog',lambda dialog:dialog.accept())
        tool(page,'uReset').click()
        expect(page.locator('#uStart')).to_be_enabled(timeout=35000)
        tool(page,'uStart').click()
        expect(page.locator('#uTime')).to_have_text('0초',timeout=120000)
        page.locator('#uStep').click()
        expect(page.locator('#uTime')).to_have_text('60초',timeout=60000)
        if not page.locator('#uMap').is_visible(): tool(page,'uFallback').click()
        # Choose a real mapped land pixel via the rendered map. Use interior pixels
        # in the existing cube face rectangles; report eligibility explicitly.
        m=page.locator('#uMap')
        pixel=page.evaluate("""()=>{const c=document.querySelector('#uMap'),g=c.getContext('2d'),d=g.getImageData(0,0,c.width,c.height).data,w=c.width/4;for(const [a,b] of [[2,1],[1,1],[3,1],[0,1],[1,0],[1,2]])for(let y=5;y<w-5;y+=3)for(let x=5;x<w-5;x+=3){const xx=Math.floor(a*w+x),yy=Math.floor(b*w+y),k=(yy*c.width+xx)*4;if(d[k]>=110&&d[k+3]===255)return [xx/c.width,yy/c.height];}return null;}""")
        assert pixel is not None
        bounds=m.bounding_box()
        m.click(position={'x':bounds['width']*pixel[0],'y':bounds['height']*pixel[1]})
        tool(page,'uRegionCreate').click()
        expect(page.locator('#uStatus')).to_have_text('지역 등록 완료',timeout=30000)
        page.locator('#tab-1').click()
        expect(page.locator('#uEcoStart')).to_be_enabled()
        tool(page,'uEcoStart').click()
        expect(page.locator('#uStatus')).to_have_text('생태계 활성화 완료',timeout=30000)
        expect(page.locator('#uEcoStatus')).to_contain_text('60초')
        page.locator('#uStep').click()
        expect(page.locator('#uTime')).to_have_text('120초',timeout=60000)
        expect(page.locator('#uEcoStatus')).to_contain_text('120초')
        expect(page.locator('#uEcoBiomass')).to_contain_text('식물')
        expect(page.locator('#uEcoBalance')).not_to_have_text('C/N/P 수지: —')
        print('PASS U04 region ecology activation, single clock, biomass and conservation display')
        page.locator('#tab-2').click()
        tool(page,'uVillageStart').click()
        expect(page.locator('#uStatus')).to_have_text('마을 활성화 완료',timeout=30000)
        expect(page.locator('#uVillageStatus')).to_contain_text('10/10명')
        expect(page.locator('#uWithdraw')).to_be_disabled()
        expect(page.locator('#uReturn')).to_be_disabled()
        page.locator('#uStep').click()
        expect(page.locator('#uTime')).to_have_text('180초',timeout=60000)
        expect(page.locator('#uVillageStatus')).to_contain_text('180초')
        page.locator('#tab-3').click()
        expect(page.locator('#uVillageCounts')).to_contain_text('누적 생산')
        page.locator('#tab-4').click()
        expect(page.locator('#uVillageBalance')).not_to_have_text('물·C/N/P 수지: —')
        print('PASS U05 village activation, single clock, manual water lock, activity and balance display')
        # U06 integrated UI storage round trip.
        tool(page,'uSave').click()
        expect(page.locator('#uStorageStatus')).to_have_text('기기 저장 완료',timeout=120000)
        saved_counts=page.locator('#uVillageCounts').inner_text()
        with page.expect_download() as dl:
            tool(page,'uExport').click()
        exported=dl.value.path()
        page.locator('#uStep').click()
        expect(page.locator('#uTime')).to_have_text('240초',timeout=60000)
        tool(page,'uSave').click()
        expect(page.locator('#uStorageStatus')).to_have_text('기기 저장 완료',timeout=120000)
        page.reload(wait_until='domcontentloaded')
        expect(page.locator('#uRestore')).to_be_enabled(timeout=35000)
        tool(page,'uRestore').click()
        expect(page.locator('#uTime')).to_have_text('240초',timeout=180000)
        page.once('dialog',lambda dialog:dialog.accept())
        tool(page,'uPrevious').click()
        expect(page.locator('#uTime')).to_have_text('180초',timeout=180000)
        expect(page.locator('#uVillageCounts')).to_have_text(saved_counts)
        page.locator('#uStep').click()
        expect(page.locator('#uTime')).to_have_text('240초',timeout=60000)
        page.once('dialog',lambda dialog:dialog.accept())
        tool(page,'uImport').set_input_files(str(exported))
        expect(page.locator('#uTime')).to_have_text('180초',timeout=180000)
        expect(page.locator('#uVillageCounts')).to_have_text(saved_counts)
        print('PASS U06 integrated UI save, reload, previous, continuation and file round trip')
        # U06 candidate storage exercise in an actual Chromium origin. No old
        # database writes and no replacement of the active U05 UI manager.
        result=page.evaluate("""async()=>{const c=await import('./unified-checkpoint.js'),s=await import('./unified-store.js'),old=await import('./earth-persistence.js');const original=await old.readEarthRecord();const m=c.createJournalManager();let id=0,w=null,r=0;const accept=async(kind,extra={})=>{const x=await m.dispatch({kind,requestId:++id,worldId:w,expectedRevision:r,...extra});w=x.snapshot.worldId;r=x.snapshot.revision;return x;};await accept('initialize',{source:'public'});await accept('step');const t=await m.exportCheckpoint(),existing=await s.readUnifiedRecord(),a=await s.commitUnifiedRecord(existing.token,t,existing.current),b=await s.commitUnifiedRecord(a,t,t);let stale=false;try{await s.commitUnifiedRecord(a,t,t);}catch(e){stale=e.message.includes('SAVE_CONFLICT');}const record=await s.readUnifiedRecord(),restored=await s.recoverUnifiedRecord(record),after=await old.readEarthRecord();return {stale,previous:record.previous===t,token:record.token===b,tick:restored.result.snapshot.tick,legacyUnchanged:JSON.stringify(original)===JSON.stringify(after)};}""")
        assert result=={'stale':True,'previous':True,'token':True,'tick':'60000000','legacyUnchanged':True},result
        print('PASS U06 candidate actual IndexedDB CAS, previous generation, replay and legacy DB isolation')
        # U07 responsive and accessible tabs on the restored live world.
        for width,height in [(1280,900),(768,1024),(390,844)]:
            page.set_viewport_size({'width':width,'height':height})
            for i in range(5):
                page.locator('#tab-'+str(i)).click()
                expect(page.locator('#panel-'+str(i))).to_be_visible()
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(width,height,i)
                assert page.locator('#tab-'+str(i)).bounding_box()['height']>=44
            expect(page.locator('#uTime')).to_have_text('180초')
            page.locator('#tab-4').press('Home')
            expect(page.locator('#tab-0')).to_be_focused()
            page.locator('#tab-0').press('ArrowRight')
            expect(page.locator('#tab-1')).to_be_focused()
            expect(page.locator('#panel-1')).to_be_visible()
            tool(page,'uLayer').select_option('water')
            expect(page.locator('#uLayerLegend')).to_contain_text('지표수')
            tool(page,'uLayer').select_option('terrain')
        print('PASS U07 responsive widths 1280/768/390, tabs, keyboard, touch targets and layers')
        expect(page.locator('#uHistoryCount')).to_contain_text('승인 표본 3개')
        page.locator('#uMetric').select_option('alive')
        expect(page.locator('#uChartSummary')).to_contain_text('10.00000',timeout=10000)
        with page.expect_download() as csv_dl:
            page.locator('#uHistoryCSV').click()
        csv_text=csv_dl.value.path().read_text()
        assert '60s-raw' in csv_text and 'alive' in csv_text
        page.locator('#uWindow').select_option('1h')
        page.locator('#uStep').click()
        expect(page.locator('#uTime')).to_have_text('240초',timeout=60000)
        expect(page.locator('#uHistoryCount')).to_contain_text('승인 표본 4개')
        print('PASS U08 restored history, live accepted sample, metric and CSV export')
        # U09: explicit 3D rendering and picking, not just 2D fallback.
        page.set_viewport_size({'width':1280,'height':900})
        if not page.locator('#uGlobe').is_visible(): tool(page,'uFallback').click()
        expect(page.locator('#uGlobe')).to_be_visible(timeout=30000)
        tool(page,'uGlobeReset').click()
        page.wait_for_function("""()=>{const c=document.querySelector('#uGlobe'),g=c.getContext('webgl');if(!g||!c.width||!c.height)return false;const a=new Uint8Array(4),b=new Uint8Array(4);g.readPixels(Math.floor(c.width/2),Math.floor(c.height/2),1,1,g.RGBA,g.UNSIGNED_BYTE,a);g.readPixels(1,1,1,1,g.RGBA,g.UNSIGNED_BYTE,b);return a[3]===255&&a.slice(0,3).some((v,i)=>Math.abs(v-b[i])>5);}""",timeout=30000)
        globe=page.locator('#uGlobe')
        bounds=globe.bounding_box()
        globe.click(position={'x':bounds['width']/2,'y':bounds['height']/2})
        expect(page.locator('#uObserve')).to_be_enabled()
        assert re.fullmatch(r'[PN][XYZ]/\d+/\d+/\d+',page.locator('#uSelection').inner_text())
        tool(page,'uObserve').click()
        expect(page.locator('#uObservation')).to_contain_text('surfaceElevationM',timeout=30000)
        print('PASS U09 real WebGL frame and 3D cell selection')
        # Malformed file cannot replace accepted state.
        bad=Path(tmp)/'unified-corrupt.json';bad.write_text('{bad')
        page.once('dialog',lambda dialog:dialog.accept())
        tool(page,'uImport').set_input_files(str(bad))
        expect(page.locator('#uStorageStatus')).to_contain_text('저장/복원 거절',timeout=30000)
        expect(page.locator('#uTime')).to_have_text('240초')
        expect(page.locator('#uHistoryCount')).to_contain_text('승인 표본 4개')
        # Two actual tabs acquire the same token, then one changes it.
        other=context.new_page();other.goto(url.rstrip('/')+'/unified.html',wait_until='domcontentloaded')
        expect(other.locator('#uRestore')).to_be_enabled(timeout=35000)
        tool(other,'uRestore').click()
        expect(other.locator('#uTime')).to_have_text('60초',timeout=180000)
        page.once('dialog',lambda dialog:dialog.accept())
        tool(page,'uRestore').click()
        expect(page.locator('#uTime')).to_have_text('60초',timeout=180000)
        page.locator('#uStep').click()
        expect(page.locator('#uTime')).to_have_text('120초',timeout=60000)
        tool(page,'uSave').click()
        expect(page.locator('#uStorageStatus')).to_have_text('기기 저장 완료',timeout=120000)
        tool(other,'uSave').click()
        expect(other.locator('#uStorageStatus')).to_contain_text('SAVE_CONFLICT',timeout=120000)
        expect(other.locator('#uTime')).to_have_text('60초')
        other.close()
        # Cancellation after import starts; old accepted state must survive.
        page.once('dialog',lambda dialog:dialog.accept())
        tool(page,'uImport').set_input_files(str(exported))
        expect(page.locator('#uCancelRestore')).to_be_enabled(timeout=10000)
        tool(page,'uCancelRestore').click()
        expect(page.locator('#uStorageStatus')).to_contain_text('CANCELLED',timeout=180000)
        expect(page.locator('#uTime')).to_have_text('120초')
        expect(page.locator('#uHistoryCount')).to_contain_text('승인 표본 2개')
        # Corrupt only the test origin's current generation; previous survives.
        page.evaluate("""async()=>{const s=await import('./unified-store.js'),record=await s.readUnifiedRecord();await new Promise((resolve,reject)=>{const r=indexedDB.open(s.DB,1);r.onsuccess=()=>{const d=r.result,t=d.transaction('worlds','readwrite');t.objectStore('worlds').put({...record,current:'{bad'},'accepted');t.oncomplete=()=>{d.close();resolve();};t.onabort=()=>{d.close();reject(t.error);};};r.onerror=()=>reject(r.error);});}""")
        page.once('dialog',lambda dialog:dialog.accept())
        tool(page,'uRestore').click()
        expect(page.locator('#uStorageStatus')).to_have_text('이전 저장본 복원 완료',timeout=180000)
        expect(page.locator('#uTime')).to_have_text('60초')
        # Restore exported coupled world for screenshot evidence.
        page.once('dialog',lambda dialog:dialog.accept())
        tool(page,'uImport').set_input_files(str(exported))
        expect(page.locator('#uTime')).to_have_text('180초',timeout=180000)
        expect(page.locator('#uHistoryCount')).to_contain_text('승인 표본 3개')
        artifact=Path(os.environ.get('WS_SCREENSHOTS',tmp));artifact.mkdir(parents=True,exist_ok=True)
        for width,height in [(1280,900),(768,1024),(390,844)]:
            page.set_viewport_size({'width':width,'height':height})
            page.locator('#tab-2').click()
            page.locator('#uMetric').select_option('alive')
            expect(page.locator('#uChartSummary')).to_contain_text('10.00000')
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            page.screenshot(path=str(artifact/f'unified-{width}x{height}.png'),full_page=True,animations='disabled')
        print('PASS U09 corrupt import, two-tab conflict, restore cancellation, corrupt-current recovery and responsive screenshots')
        for width,height in [(1280,900),(768,1024),(390,844)]:
            page.set_viewport_size({'width':width,'height':height})
            page.locator('#tab-2').click()
            assert page.evaluate("""()=>{const r=s=>document.querySelector(s).getBoundingClientRect(),t=r('.tool-rail'),p=r('.planet'),i=r('.inspector'),h=r('.history-panel'),c=r('.canvas-stage');return t.right<=p.left+2&&c.width>180&&c.height>100&&p.bottom<=h.top+2&&(innerWidth>=1000?i.left>=p.right-2:i.top>=p.bottom-2)&&document.documentElement.scrollWidth<=innerWidth;}"""),(width,height)
            if width>=600:
                assert page.evaluate('document.documentElement.scrollHeight<=innerHeight+2'),(width,height)
            expect(page.locator('#uPlus')).to_be_enabled()
            expect(page.locator('#uChartSummary')).to_contain_text('10.00000')
            page.screenshot(path=str(artifact/f'editor-{width}x{height}.png'),full_page=True,animations='disabled')
            assert page.evaluate("""()=>{const p=document.querySelector('.history-panel'),c=document.querySelector('#uChart');p.scrollTop=0;const r=p.getBoundingClientRect(),g=c.getBoundingClientRect();return innerWidth<600||g.bottom<=r.bottom+1;}"""),(width,height,'chart clipped')
            if width<600:
                assert page.locator('.command-deck').bounding_box()['height']<330,(width,height,'mobile control deck too tall')
            page.locator('.chart-info summary').click()
            expect(page.locator('#uHistoryMeta')).to_be_visible()
            page.locator('.chart-info summary').click()
        print('PASS V5.1 editor dock layout, viewport bounds, central stage, unclipped chart and compact controls')
        # V5.2 grouped tools, panel preferences, continuous run and home-screen metadata.
        page.set_viewport_size({'width':1280,'height':900})
        page.locator('#group-view').click() if page.locator('#group-view').get_attribute('aria-expanded')!='true' else None
        expect(page.locator('#uViewOptions')).to_be_visible()
        page.locator('#uShowTab1').uncheck()
        expect(page.locator('#tab-1')).to_be_hidden()
        page.locator('#uShowHistory').uncheck()
        expect(page.locator('.history-panel')).to_be_hidden()
        page.locator('#uShowInspector').uncheck()
        expect(page.locator('.inspector')).to_be_hidden()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.reload(wait_until='domcontentloaded')
        expect(page.locator('.history-panel')).to_be_hidden()
        expect(page.locator('.inspector')).to_be_hidden()
        page.locator('#group-view').click()
        expect(page.locator('#uShowTab1')).not_to_be_checked()
        page.locator('#uResetLayout').click()
        expect(page.locator('#tab-1')).to_be_visible()
        expect(page.locator('.history-panel')).to_be_visible()
        expect(page.locator('.inspector')).to_be_visible()
        tool(page,'uImport').set_input_files(str(exported))
        expect(page.locator('#uTime')).to_have_text('180초',timeout=180000)
        page.locator('#group-run').click()
        expect(page.locator('#uTimeWindow')).to_contain_text('2020-07-01 00:03:00 UTC')
        expect(page.locator('#uTimeWindow')).to_contain_text('남은 7197구간')
        expect(page.locator('#uTimeWindow')).to_contain_text('2020-07-06 00:00:00 UTC')
        page.locator('#tab-0').click()
        expect(page.locator('#uTimeMode')).to_contain_text('자료 밖 계산 금지')
        page.locator('#uRunDelay').select_option('500')
        page.locator('#uRun').click()
        expect(page.locator('#uTime')).to_have_text('360초',timeout=120000)
        expect(page.locator('#uRunState')).to_contain_text('정지')
        page.locator('#uAuto').click()
        expect(page.locator('#uRunState')).to_contain_text('자동 진행')
        expect(page.locator('#uTime')).to_have_text('420초',timeout=120000)
        page.locator('#uPause').click()
        expect(page.locator('#uStep')).to_be_enabled(timeout=60000)
        stopped=page.locator('#uTime').inner_text()
        page.wait_for_timeout(1500)
        expect(page.locator('#uTime')).to_have_text(stopped)
        page.locator('#uAuto').click()
        page.evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))")
        expect(page.locator('#uStep')).to_be_enabled(timeout=60000)
        stopped=page.locator('#uTime').inner_text()
        page.evaluate("delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))")
        page.wait_for_timeout(1500)
        expect(page.locator('#uTime')).to_have_text(stopped)
        manifest=page.request.get(url.rstrip('/')+'/unified.webmanifest').json()
        assert manifest['display']=='standalone' and manifest['start_url']=='./unified.html'
        assert page.locator('meta[name="apple-mobile-web-app-capable"]').get_attribute('content')=='yes'
        assert page.request.get(url.rstrip('/')+'/unified-icon.svg').ok
        expect(page.locator('#uRunState')).to_contain_text('정지')
        print('PASS V5.2 registry, persistent panel selection, finite and automatic run/stop, visibility stop/no resume and home-screen metadata')

        assert not errors,errors
        print('PASS: Chromium UI, module Worker, calculation, conservation display, canvas, CP36 export/import, persistence, corrupt-current fallback, stale-tab conflict, reset')
    finally:
        browser.close()
