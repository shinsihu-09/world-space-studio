import json,pathlib,html
p=pathlib.Path("f08-response-evidence")
d=json.loads((p/"diagnostic.json").read_text());r=json.loads((p/"inventory.json").read_text())
summary={"bounds":d["bounds"],"results":[{k:v for k,v in x.items() if k not in ("series","final")} for x in d["results"]],"files":[{k:x.get(k) for k in ("record","name","status","bytes","error")} for x in r]}
page='''<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px system-ui;max-width:950px;margin:auto;padding:16px;background:#f5f8fa;color:#203944}section{background:white;padding:16px;border:1px solid #cfdbdf;border-radius:10px;margin-bottom:12px}table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:.85rem}td,th{border:1px solid #cedbdf;padding:6px;overflow-wrap:anywhere}select{font:inherit;max-width:100%}h1{font-size:1.4rem}</style><section><h1>F08 생산·섭식 제약 진단</h1><p>기존 합성 모형의 계산 제한 분석 · 실제 생존 검증 아님</p><label>초기 밀도 <select id="density"><option>low</option><option>median</option><option>high</option><option>legacy</option></select></label><p id="threshold"></p><table><thead><tr><th>조건</th><th>광자 상한</th><th>생물량 상한</th><th>영양분 상한</th></tr></thead><tbody id="caps"></tbody></table></section><section><h2>원자료 접근 결과</h2><table><thead><tr><th>파일</th><th>상태</th><th>크기</th></tr></thead><tbody id="files"></tbody></table></section><script>const R=DATA,S=document.getElementById("density");function row(a){const r=document.createElement("tr");for(const x of a){let t=document.createElement("td");t.textContent=x;r.append(t)}return r}document.getElementById("threshold").textContent="유지대사 손익분기 먹이 농도: 초식 "+R.bounds.herb.toExponential(3)+" / 포식 "+R.bounds.pred.toExponential(3)+" kgC/m³";function draw(){document.getElementById("caps").replaceChildren(...R.results.filter(x=>x.density===S.value).map(x=>row([x.scenario,x.capBinding,x.biomassBinding,x.nutrientBinding])))}S.onchange=draw;draw();document.getElementById("files").replaceChildren(...R.files.map(x=>row([x.name,x.status,x.bytes??"—"])))</script></html>'''
(p/"report.html").write_text(page.replace("DATA",json.dumps(summary,separators=(",",":"))),encoding="utf-8")
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 b=pw.chromium.launch(args=["--no-sandbox"])
 for w,h in [(1280,800),(820,1180),(390,844)]:
  page=b.new_page(viewport={"width":w,"height":h});errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
  page.set_content((p/"report.html").read_text());page.select_option("#density","legacy")
  assert page.locator("#caps tr").count()==2 and page.locator("#files tr").count()==7 and not errors
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
  page.screenshot(path=str(p/f"ui-{w}.png"),full_page=True);page.close();print(w,h,"PASS")
 b.close()
