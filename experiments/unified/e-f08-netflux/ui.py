import pathlib,json
from playwright.sync_api import sync_playwright
p=pathlib.Path("f08-netflux-evidence")
r=json.loads((p/"report.json").read_text())
html="""<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px system-ui;max-width:900px;margin:auto;padding:16px;color:#17362b;background:#f4f8f5}section{background:white;padding:16px;margin:12px 0;border:1px solid #d5dfd5;border-radius:8px}select,input{max-width:100%;font:inherit}label{display:block;margin:12px 0}dl{display:grid;grid-template-columns:1fr 1fr;gap:8px}dd{margin:0;overflow-wrap:anywhere}svg{width:100%;height:auto}</style><section><h1>F08 생물량 물질수지</h1><p>합성 시나리오 · 고정 C:N:P 가정 · 호흡은 독립 입력 · 총광합성량/산소 미산정</p><label>시나리오 <select id="case"></select></label><label>날짜 <input id="day" type="range" min="1" max="90" value="90"><span id="date"></span></label></section><section><h2>탄소 생물량 (kg C/m³)</h2><svg viewBox="0 0 600 220"><path d="M35 10V200H595" fill="none" stroke="#aaa"/><polyline id="curve" fill="none" stroke="#23794b" stroke-width="2"/><circle id="dot" r="4" fill="#bc7020"/></svg><p id="scale"></p><dl id="metrics"></dl></section><script>const R=DATA,c=document.querySelector('#case'),d=document.querySelector('#day');for(const [i,s] of R.cases.entries()){const o=document.createElement('option');o.value=i;o.textContent=s.species+' / 순생장 '+s.rate+' / 호흡 '+s.respirationRate;c.append(o)}function draw(){const s=R.cases[+c.value],i=+d.value-1,x=s.series[i],hi=Math.max(...s.series.map(v=>v.biomassC),1e-12),xx=j=>35+j*560/89,yy=v=>200-185*v/hi;document.querySelector('#date').textContent=x.day+'일';document.querySelector('#curve').setAttribute('points',s.series.map((v,j)=>xx(j)+','+yy(v.biomassC)).join(' '));document.querySelector('#dot').setAttribute('cx',xx(i));document.querySelector('#dot').setAttribute('cy',yy(x.biomassC));document.querySelector('#scale').textContent='세로축 0–'+hi.toExponential(3);const m=document.querySelector('#metrics');m.replaceChildren();for(const [label,value] of [['생물량 C',x.biomassC],['목표 순변화 C',x.netTargetC],['실제 순변화 C',x.netActualC],['편입 C (장부)',x.incorporationC],['호흡 C (입력 기반)',x.respirationC],['미분류 유기물 손실 C',x.unresolvedOrganicLossC],['C 잔차',x.residual.C],['N 잔차',x.residual.N],['P 잔차',x.residual.P],['질소 µmol/L',x.nitrogenInputUMolL],['총광합성량','미산정'],['산소','미산정']]){const a=document.createElement('dt'),b=document.createElement('dd');a.textContent=label;b.textContent=typeof value==='number'?value.toExponential(6):value;m.append(a,b)}}c.onchange=d.oninput=draw;draw()</script></html>"""
(p/"lab.html").write_text(html.replace("DATA",json.dumps(r,separators=(",",":"))),encoding="utf-8")
with sync_playwright() as pw:
 b=pw.chromium.launch(args=["--no-sandbox"])
 for w,h in [(1280,800),(820,1180),(390,844)]:
  page=b.new_page(viewport={"width":w,"height":h});errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
  page.set_content((p/"lab.html").read_text())
  assert page.locator("#case option").count()==36
  page.select_option("#case","35");page.locator("#day").evaluate("(x)=>{x.value=45;x.dispatchEvent(new Event('input'))}")
  assert page.locator("#date").inner_text()=="45일"
  assert page.locator("#metrics dd").count()==12
  assert abs(float(page.locator("#metrics dd").nth(0).inner_text())-r["cases"][35]["series"][44]["biomassC"])<1e-10
  assert page.locator("#metrics dd").nth(10).inner_text()=="미산정"
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth") and not errors
  page.screenshot(path=str(p/f"ui-{w}.png"),full_page=True);page.close();print(w,h,"PASS")
 b.close()
