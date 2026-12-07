import pathlib,json,html
from playwright.sync_api import sync_playwright
p=pathlib.Path("f08-intake-evidence");r=json.loads((p/"report.json").read_text())
def e(x):return html.escape(str(x))
parts=['<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font:16px system-ui;max-width:900px;margin:auto;padding:16px;color:#18382b;background:#f4f8f5}section{background:white;padding:16px;margin-bottom:12px;border:1px solid #ddd;border-radius:8px;overflow-wrap:anywhere}h2{font-size:1.1rem}details{margin:10px 0}</style><h1>F08 원자료 확보 현황</h1><p>실제 파일·출처 검증과 자료 해석은 별도 단계입니다. 단위 미확인 자료는 계산에 연결하지 않습니다.</p>']
for s in r["sources"]:
 parts.append('<section><h2>'+e(s["source"])+'</h2><p class="status">'+e(s["status"])+'</p><p>확보 파일: '+str(len(s["files"]))+'</p><p>라이선스: '+e(s.get("license","미확인"))+'</p>')
 if s.get("error"):parts.append('<p>'+e(s["errorType"])+': '+e(s["error"])+'</p>')
 for f in s["files"]:
  parts.append('<details><summary>'+e(f["name"])+'</summary><p>SHA-256 '+e(f["transfer"]["sha256"])+'</p>')
  for q in f["inventory"]:
   t=q.get("table",{});parts.append('<p>'+e(q["path"])+' / '+e(t.get("rows","—"))+'행 / '+e(t.get("status","파일"))+'</p>')
  parts.append('</details>')
 parts.append('</section>')
parts.append('</html>');(p/"report.html").write_text("".join(parts),encoding="utf-8")
with sync_playwright() as pw:
 b=pw.chromium.launch(args=["--no-sandbox"])
 for w,h in [(1280,800),(820,1180),(390,844)]:
  page=b.new_page(viewport={"width":w,"height":h});errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
  page.set_content((p/"report.html").read_text());assert page.locator(".status").count()==2
  for i,s in enumerate(r["sources"]):assert page.locator(".status").nth(i).inner_text()==s["status"]
  if page.locator("details").count():page.locator("summary").first.click();assert page.locator("details").first.get_attribute("open") is not None
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth") and not errors
  page.screenshot(path=str(p/f"ui-{w}.png"),full_page=True);page.close();print(w,h,"PASS")
 b.close()
