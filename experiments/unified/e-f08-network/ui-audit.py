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
            assert page.locator("#scenario option").count()==8
            for case in r["records"]:
                page.select_option("#scenario",case["c"])
                page.select_option("#regime",case["r"])
                page.select_option("#connected",str(case["connected"]).lower())
                for day in (0,45,90):
                    page.locator("#day").evaluate("(x,d)=>{x.value=d;x.dispatchEvent(new Event('input'))}",day)
                    d=case["series"][day]
                    assert page.locator("#date").inner_text()==str(day)+"일"
                    for index,label,key in [(0,"초식","herb"),(1,"포식","pred")]:
                        assert page.locator("#metrics .metric").nth(index).inner_text()==label+": "+str(d[key])
                    expected=page.evaluate("(x)=>x.toPrecision(6)",d["boundaryCNP"][0])
                    assert page.locator("#metrics .metric").nth(4).inner_text()=="경계 C 이동 (kg): "+expected
                    assert page.locator("#network .patch").count()==6 and page.locator("#network .edge").count()==2
                    for i,pch in enumerate(d["patches"]):
                        txt=page.locator("#network .patch").nth(i).inner_text()
                        assert pch["id"] in txt and ("초식 "+str(pch["herb"])+" | 포식 "+str(pch["pred"])) in txt
                    assert page.locator("#herb").get_attribute("points").count(" ")==90
                    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            assert not errors,errors
            page.select_option("#scenario","baseline")
            page.select_option("#regime","refuge")
            page.select_option("#connected","true")
            page.screenshot(path=str(root/f"lab-{w}.png"),full_page=True)
            page.close()
            print(w,h,"PASS: 32 scenarios x 3 days")
        browser.close()
finally:
    server.shutdown()
    server.server_close()
