import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {createInterface} from 'node:readline';

const [dependencies,output]=process.argv.slice(2);
fs.mkdirSync(output,{recursive:true});
const require=createRequire(dependencies+'/package.json');
const {chromium}=require('playwright');
const launch=await import(require.resolve('@sparticuz/chromium'));
const executablePath=await launch.default.executablePath(process.env.R04_BROWSER_BIN);
const server=spawn(process.execPath,['experiments/mvp15-p04/resident-server.mjs'],{
  env:{...process.env,R04_PANEL_PORT:'0',R04_PANEL_TEST:'1'},stdio:['ignore','pipe','inherit']
});
let browser;
try{
  const lines=createInterface({input:server.stdout});
  const [{url}]=await Promise.race([
    new Promise((resolve,reject)=>{
      lines.once('line',line=>resolve([JSON.parse(line)]));
      server.once('exit',code=>reject(Error('SERVER_EXIT_'+code)));
    }),
    new Promise((_,reject)=>setTimeout(()=>reject(Error('SERVER_TIMEOUT')),10000).unref())
  ]);
  browser=await chromium.launch({executablePath,args:launch.default.args,headless:true});
  for(const [width,height] of [[1440,900],[820,1180],[390,844]]){
    const context=await browser.newContext({viewport:{width,height},hasTouch:width<1000});
    const page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const revision=async n=>page.waitForFunction(value=>Number(document.querySelector('#revision').textContent)===value,n);
    const launchPanel=async mode=>{
      await page.goto(url+'?'+mode);
      await page.locator('#run:enabled').waitFor();
    };
    const save=async key=>{
      await page.click('#save');
      return page.evaluate(name=>localStorage.getItem(name),key);
    };
    const key='ws.p04.r04.private.1';
    await launchPanel('serial&once');
    await page.click('#run');
    await revision(12);
    const reference=await save('ws.p04.soa.private.1');
    await launchPanel('resident&auto&once');
    await page.click('#run');
    await revision(12);
    assert.match(await page.locator('#route').textContent(),/자동 선택.*순차/);
    assert.equal(await save(key),reference);
    await launchPanel('resident&once');
    await page.click('#run');
    await revision(12);
    assert.equal(await save(key),reference);
    assert.match(await page.locator('#route').textContent(),/상주형 워커.*마지막 커밋 입력 세대 11/);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:output+'/resident-'+width+'.png',fullPage:true});
    await page.click('#run');
    await revision(24);
    await page.click('#load');
    await revision(12);
    assert.equal(await save(key),reference);
    await launchPanel('resident');
    await save(key);
    const original=await page.evaluate(name=>localStorage.getItem(name),key);
    const measureStop=()=>page.evaluate(()=>new Promise(resolve=>{
      document.addEventListener('p04-start',()=>{
        const t=performance.now();
        requestAnimationFrame(()=>requestAnimationFrame(()=>{
          const start=performance.now();
          document.querySelector('#stop').click();
          const handlerMs=performance.now()-start;
          requestAnimationFrame(()=>resolve({handlerMs,framesAndCancelMs:performance.now()-t}));
        }));
      },{once:true});
      document.querySelector('#run').click();
    }));
    const stop=await measureStop();
    await revision(0);
    assert.equal(await save(key),original);
    await launchPanel('serial');
    const serialStop=await measureStop();
    const serialStopRevision=Number(await page.locator('#revision').textContent());
    assert(Number.isSafeInteger(serialStopRevision)&&serialStopRevision%12===0);
    const serialStopped=await save('ws.p04.soa.private.1');
    assert(await page.evaluate(async({raw,revision})=>{
      const B=await import('../w09-recovery/generated/world-p03.mjs');
      const {restore}=await import('../mvp15-p02-soa/out-p03/kernel.mjs');
      const baseline=await restore(await B.save(B.createVillage(100)));
      for(let i=0;i<revision;i+=12)baseline.run(12);
      return raw===await baseline.save();
    },{raw:serialStopped,revision:serialStopRevision}));
    await launchPanel('resident&once&r04-fault');
    await page.click('#run');
    await revision(12);
    assert.match(await page.locator('#route').textContent(),/장애 복구.*순차 전환/);
    assert.equal(await save(key),reference);
    await page.screenshot({path:output+'/fallback-'+width+'.png',fullPage:true});
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({width,height,chromium:browser.version(),stop,serialStop,serialStopRevision,
      exact:true,restore:true,fallback:true,noOverflow:true,pageErrors:errors}));
    await context.close();
  }
}finally{
  await browser?.close();
  server.kill('SIGTERM');
}
