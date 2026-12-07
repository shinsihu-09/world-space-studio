import pathlib,json
from playwright.sync_api import sync_playwright
p=pathlib.Path('f08-recycle-evidence')
r=json.loads((p/'report.json').read_text())
# Reduce duplicated metadata, preserve exact plotted values.
data=json.dumps({'cases':[{**{k:c[k] for k in ['species','n','light','biomass','recycleRate','previousDays','counts']},'series':[{k:x.get(k) for k in ['day','mode','biomassC','detritusC','nextNitrogenUMolL','recycled','netRate','potentialIncorporationRate','residual']} for x in c['series']]} for c in r['cases']]},separators=(',',':'))
html="""<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px system-ui;max-width:960px;margin:auto;padding:16px;background:#f4f8f5;color:#183a2b}section{background:white;border:1px solid #d5dfd5;border-radius:10px;margin-bottom:12px;padding:16px}select,input{font:inherit;max-width:100%}label{display:block;margin:12px 0}svg{width:100%;height:auto}dl{display:grid;grid-template-columns:1fr 1fr;gap:8px}dd{margin:0;overflow-wrap:anywhere}</style><section><h1>F08 영양분 재순환 연구</h1><p>검증 범위 밖에서는 별도 합성 과정 모형을 사용합니다. 분해·호흡 계수는 가정이며 실제 생태계 검증이 아닙니다.</p><label>조건 <select id="case"></select></label><label>유기물 무기화 <select id="recycle"><option value="0">꺼짐</option><option value="1">0.05/day (가정)</option></select></label><label>일차 <input id="day" type="range" min="1" max="90" value="90"><span id="date"></span></label><p id="status"></p></section><section><h2>용존 질소 (µmol/L)</h2><svg viewBox="0 0 600 220"><path d="M35 10V200H595" fill="none" stroke="#aaa"/><polyline id="curve" stroke="#23794b" stroke-width="2" fill="none"/><circle id="dot" r="4" fill="#bd7020"/></svg><p id="scale"></p><dl id="metrics"></dl></section><script>const R=DATA,c=document.querySelector('#case'),r=document.querySelector('#recycle'),d=document.querySelector('#day');for(let i=0;i<R.cases.length;i+=2){const s=R.cases[i],o=document.createElement('option');o.value=i/2;o.textContent=s.species+' / N '+s.n+' / L '+s.light+' / C '+s.biomass;c.append(o)}function draw(){const s=R.cases[+c.value*2+ +r.value],i=+d.value-1,x=s.series[i],hi=Math.max(52,...s.series.map(v=>v.nextNitrogenUMolL)),xx=j=>35+j*560/89,yy=v=>200-185*v/hi;document.querySelector('#date').textContent=x.day+'일';document.querySelector('#status').textContent='기존 엄격 모형 '+s.previousDays+'일 / 현재 연구 모드 '+x.mode;document.querySelector('#scale').textContent='세로축 0–'+hi.toFixed(3);document.querySelector('#curve').setAttribute('points',s.series.map((v,j)=>xx(j)+','+yy(v.nextNitrogenUMolL)).join(' '));document.querySelector('#dot').setAttribute('cx',xx(i));document.querySelector('#dot').setAttribute('cy',yy(x.nextNitrogenUMolL));const m=document.querySelector('#metrics');m.replaceChildren();for(const [k,v] of [['생물량 C kg/m³',x.biomassC],['쇄설물 C kg/m³',x.detritusC],['용존 질소 µmol/L',x.nextNitrogenUMolL],['환원 질소 kg/m³/step',x.recycled.N],['RFU 순생장률 day⁻¹',x.netRate],['합성 편입률 day⁻¹',x.potentialIncorporationRate],['탄소 잔차',x.residual.C],['질소 잔차',x.residual.N],['인 잔차',x.residual.P],['총광합성·산소','미산정']]){const a=document.createElement('dt'),b=document.createElement('dd');a.textContent=k;b.textContent=typeof v==='number'?v.toExponential(7):v??'해당 없음';m.append(a,b)}}c.onchange=r.onchange=d.oninput=draw;draw()</script></html>"""
(p/'lab.html').write_text(html.replace('DATA',data),encoding='utf-8')
with sync_playwright() as pw:
 b=pw.chromium.launch(args=['--no-sandbox'])
 for w,h in [(1280,800),(820,1180),(390,844)]:
  page=b.new_page(viewport={'width':w,'height':h});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content((p/'lab.html').read_text());assert page.locator('#case option').count()==72
  j=next(i for i,c in enumerate(r['cases']) if i%2==1 and any(x['mode'].startswith('synthetic') for x in c['series']))
  page.select_option('#case',str(j//2));page.select_option('#recycle','1')
  s=r['cases'][j];day=next(x['day'] for x in s['series'] if x['mode'].startswith('synthetic'))
  page.locator('#day').evaluate('(x,v)=>{x.value=v;x.dispatchEvent(new Event("input"))}',day)
  assert page.locator('#date').inner_text()==str(day)+'일' and 'synthetic' in page.locator('#status').inner_text()
  assert page.locator('#metrics dd').nth(4).inner_text()=='해당 없음' and page.locator('#metrics dd').count()==10
  page.select_option('#recycle','0')
  assert abs(float(page.locator('#metrics dd').nth(2).inner_text())-r['cases'][j-1]['series'][day-1]['nextNitrogenUMolL'])<1e-5
  assert page.locator('#metrics dd').nth(9).inner_text()=='미산정' and page.evaluate('document.documentElement.scrollWidth<=innerWidth') and not errors
  page.screenshot(path=str(p/f'ui-{w}.png'),full_page=True);page.close();print(w,h,'PASS')
 b.close()
