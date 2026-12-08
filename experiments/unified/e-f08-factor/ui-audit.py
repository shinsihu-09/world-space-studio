import functools,http.server,json,pathlib,threading
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parent
r=json.loads((root/"report.json").read_text())
server=http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(args=["--no-sandbox"])
        for w,h in [(1280,800),(820,1180),(390,844)]:
            page=browser.new_page(viewport={"width":w,"height":h})
            errors=[]
            page.on("pageerror",lambda e:errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{server.server_port}/lab.html")
            page.wait_for_function("document.querySelectorAll('#metrics .metric').length===8")
            assert page.locator("#scenario option").count()==16 and page.locator("#mask option").count()==8
            for case in r["records"]:
                page.select_option("#scenario",case["h"]+"|"+case["c"])
                page.select_option("#mask",str(case["mask"]))
                for day in (0,45,90):
                    page.locator("#day").evaluate("(x,d)=>{x.value=d;x.dispatchEvent(new Event('input'))}",day)
                    d=case["series"][day]
                    assert page.locator("#date").inner_text()==str(day)+"일"
                    assert page.locator("#metrics .metric").nth(1).inner_text()=="초식 후보: "+str(d["herb"])
                    assert page.locator("#metrics .metric").nth(3).inner_text()=="포식 후보: "+str(d["pred"])
                    expected=page.evaluate("(x)=>x===null?'—':x.toPrecision(6)",d["oxygenMgL"])
                    assert page.locator("#metrics .metric").nth(5).inner_text()=="DO 후보 (mg/L): "+expected
                    assert page.locator("#candidate").get_attribute("points").count(" ")==90
                    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            assert not errors,errors
            page.select_option("#scenario","coast|baseline")
            page.select_option("#mask","7")
            page.screenshot(path=str(root/f"lab-{w}.png"),full_page=True)
            page.close()
            print(w,h,"PASS: 128 scenarios x 3 days")
        browser.close()
finally:
    server.shutdown()
    server.server_close()
