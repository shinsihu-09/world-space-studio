import os
from playwright.sync_api import sync_playwright
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import threading,json,sys,pathlib
out=pathlib.Path(sys.argv[1])
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Quiet)
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/experiments/mvp15-p04/'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-gpu'])
 for w,h in [(1440,900),(820,1180),(390,844)]:
  baseline=None
  for mode in ['serial','worker']:
   page=b.new_page(viewport={'width':w,'height':h},has_touch=w<1000)
   errors=[]
   page.on('pageerror',lambda e:errors.append(str(e)))
   page.goto(url+'?once&'+mode)
   page.wait_for_function("!document.querySelector('#run').disabled",timeout=8000)
   page.click('#run')
   page.wait_for_function("document.querySelector('#revision').textContent==='12'",timeout=8000)
   page.click('#save')
   key='ws.p04.soa.private.1'
   saved=page.evaluate('k=>localStorage.getItem(k)',key)
   assert saved and (not baseline or baseline==saved)
   baseline=saved
   page.screenshot(path=str(out/f'{mode}-{w}.png'),full_page=True)
   page.click('#run')
   page.wait_for_function("document.querySelector('#revision').textContent==='24'")
   page.click('#load')
   page.wait_for_function("document.querySelector('#revision').textContent==='12'")
   page.click('#save')
   assert saved==page.evaluate('k=>localStorage.getItem(k)',key)
   page.goto(url+'?'+mode)
   page.wait_for_function("!document.querySelector('#run').disabled")
   times=page.evaluate("""async()=>{
    const $=id=>document.getElementById(id);
    let t,frame,lag,handler;
    const done=new Promise(resolve=>{
     document.addEventListener('p04-start',()=>{
      if($('stop').disabled||t)return;
      t=performance.now();
      requestAnimationFrame(()=>{frame=performance.now()-t});
      setTimeout(()=>{
       const a=performance.now();lag=a-t-8;
       $('stop').click();handler=performance.now()-a;
       requestAnimationFrame(()=>resolve({lag,handler,frame,total:performance.now()-t,revision:$('revision').textContent}))
      },8)
     },{once:true});
    });
    $('run').click();return done
   }""")
   page.wait_for_timeout(150)
   page.click('#save')
   assert page.evaluate("""async key=>{
     const B=await import('../w09-recovery/generated/world-p03.mjs');
     const K=await import('../mvp15-p02-soa/out-p03/kernel.mjs');
     let k=await K.restore(await B.save(B.createVillage(100)));
     const n=Number(document.querySelector('#revision').textContent);
     if(n)k.run(n);return await k.save()===localStorage.getItem(key)
   }""",key)
   assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
   if mode=='worker':
    assert times['revision']=='0'
    beforeFailure=page.evaluate('k=>localStorage.getItem(k)',key)
    page.route('**/ui-worker.mjs',lambda route: route.abort())
    page.click('#run')
    page.wait_for_function("document.querySelector('#route').textContent.includes('실패')",timeout=12000)
    assert page.inner_text('#revision')=='0'
    page.click('#save')
    assert beforeFailure==page.evaluate('k=>localStorage.getItem(k)',key)
    page.screenshot(path=str(out/f'fallback-{w}.png'),full_page=True)
   print(json.dumps(dict(width=w,height=h,mode=mode,chromium=b.version,times=times,errors=errors,exact=True)),flush=True)
   assert not errors
   page.close()
 b.close()
server.shutdown()
