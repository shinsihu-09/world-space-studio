import pathlib,json
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).parent
report=json.loads(pathlib.Path("f08-plankton-result.json").read_text())
with sync_playwright() as p:
 b=p.chromium.launch(args=["--no-sandbox"])
 for w,h in [(1280,800),(820,1180),(390,844)]:
  page=b.new_page(viewport={"width":w,"height":h});errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
  page.set_content((root/"lab.html").read_text());assert page.locator("#case option").count()==16
  page.select_option("#case","12");page.locator("#day").evaluate("(x)=>{x.value=45;x.dispatchEvent(new Event('input'))}")
  assert page.locator("#date").inner_text()=="45일" and page.locator("#metrics div").count()==8
  got=float(page.locator("#metrics div").nth(5).inner_text().split(" : ")[1]);assert abs(got-report["cases"][12]["series"][45]["do"])<=.0001*max(1,abs(got))
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth") and not errors
  page.screenshot(path=f"f08-plankton-{w}.png",full_page=True);page.close();print(w,h,"PASS")
 b.close()
