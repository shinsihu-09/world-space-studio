import pathlib,json
from playwright.sync_api import sync_playwright
p=pathlib.Path('f08-couple-evidence')
r=json.loads((p/'report.json').read_text())
data=json.dumps(r,separators=(',',':'))
html="""<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font:16px system-ui;max-width:960px;margin:auto;padding:16px;background:#f4f8f5;color:#16382c}section{background:white;border:1px solid #d2dfd3;border-radius:10px;padding:16px;margin-bottom:12px}select,input{max-width:100%;font:inherit}label{display:block;margin:10px 0}svg{width:100%;height:auto}dl{display:grid;grid-template-columns:1fr 1fr;gap:8px}dd{margin:0;overflow-wrap:anywhere}</style><section><h1>F08 생장률–물질수지 연결</h1><p>RFU 기반 순생장률을 탄소 변화로 가정하는 격리 시험. 호흡은 합성 입력. 실제 탄소 생산·산소 예측이 아닙니다.</p><label>시나리오 <select id="case"></select></label><label>일차 <input id="day" type="range" min="1" max="90" value="1"><span id="date"></span></label><p id="status"></p></section><section><h2>용존 질소 변화 (µmol/L)</h2><svg viewBox="0 0 600 220"><path d="M35 10V200H595" fill="none" stroke="#aaa"/><polyline id="curve" stroke="#23794b" stroke-width="2" fill="none"/><circle id="dot" r="4" fill="#b76a20"/></svg><dl id="metrics"></dl></section><script>const R=DATA,c=document.querySelector('#case'),d=document.querySelector('#day');for(const [i,s] of R.cases.entries()){const o=document.createElement('option');o.value=i;o.textContent=s.species+' / N '+s.n+' / 광량 '+s.light+' / C '+s.biomass;c.append(o)}function draw(reset=false){const s=R.cases[+c.value];d.max=Math.max(1,s.days);if(reset)d.value=d.max;const i=+d.value-1,x=s.series[i],xx=j=>35+j*560/Math.max(1,s.days-1),yy=v=>200-185*v/52;document.querySelector('#status').textContent=s.reason?'범위 이탈 중단: '+s.reason+' / '+s.days+'일':'90일 완료';document.querySelector('#date').textContent=x?x.day+'일':'실행 없음';document.querySelector('#curve').setAttribute('points',s.series.map((v,j)=>xx(j)+','+yy(v.nextNitrogenUMolL)).join(' '));const dot=document.querySelector('#dot');dot.style.display=x?'':'none';if(x){dot.setAttribute('cx',xx(i));dot.setAttribute('cy',yy(x.nextNitrogenUMolL))}const m=document.querySelector('#metrics');m.replaceChildren();if(!x)return;for(const [k,v] of [['생물량 C kg/m³',x.biomassC],['순생장률 day⁻¹',x.netRate],['입력 질소 µmol/L',x.nitrogenUMolL],['다음 질소 µmol/L',x.nextNitrogenUMolL],['호흡 가정 day⁻¹',x.respirationRate],['탄소 잔차 kg/m³',x.residual.C],['질소 잔차 kg/m³',x.residual.N],['인 잔차 kg/m³',x.residual.P],['산소','미산정'],['총광합성','미산정']]){const a=document.createElement('dt'),b=document.createElement('dd');a.textContent=k;b.textContent=typeof v==='number'?v.toExponential(7):v;m.append(a,b)}}c.onchange=()=>draw(true);d.oninput=()=>draw();draw(true)</script></html>"""
(p/'lab.html').write_text(html.replace('DATA',data),encoding='utf-8')
with sync_playwright() as pw:
 b=pw.chromium.launch(args=['--no-sandbox'])
 for w,h in [(1280,800),(820,1180),(390,844)]:
  page=b.new_page(viewport={'width':w,'height':h});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content((p/'lab.html').read_text());assert page.locator('#case option').count()==72
  for index in [next(i for i,s in enumerate(r['cases']) if s['reason']),next(i for i,s in enumerate(r['cases']) if not s['reason'])]:
   page.select_option('#case',str(index));s=r['cases'][index]
   assert ('중단' in page.locator('#status').inner_text())==bool(s['reason'])
   assert page.locator('#date').inner_text()==str(s['days'])+'일'
   assert page.locator('#metrics dd').count()==10
   assert abs(float(page.locator('#metrics dd').nth(3).inner_text())-s['series'][-1]['nextNitrogenUMolL'])<1e-5
   assert page.locator('#metrics dd').nth(8).inner_text()=='미산정'
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth') and not errors
  page.screenshot(path=str(p/f'ui-{w}.png'),full_page=True);page.close();print(w,h,'PASS')
 b.close()
