import functools,http.server,json,pathlib,threading
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parent
r=json.loads((root/"report.json").read_text())
server=http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
    with sync_playwright() as p:
        b=p.chromium.launch(args=["--no-sandbox"])
        for w,h in [(1280,800),(820,1180),(390,844)]:
            page=b.new_page(viewport={"width":w,"height":h})
            errors=[]
            page.on("pageerror",lambda e:errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{server.server_port}/lab.html")
            page.wait_for_function("document.querySelectorAll('#metrics .metric').length===6")
            for i,c in enumerate(r["cases"]):
                page.select_option("#case",str(i))
                for j,d in enumerate(c["series"]):
                    page.locator("#hour").evaluate("(x,d)=>{x.value=d;x.dispatchEvent(new Event('input'))}",j)
                    assert page.locator("#time").inner_text()==str(d["hour"])+"시간"
                    expected=page.evaluate("(x)=>x.toPrecision(6)",sum(d["cumulativeRainM3"]))
                    assert page.locator("#metrics .metric").nth(0).inner_text()=="강수 유입 (m³): "+expected
                    assert page.locator("#network .patch").count()==6
                    assert page.locator("#curves polyline").count()==6
                    mapping=r["trials"][0]["map"]
                    for k,pch in enumerate(d["actual"]["patches"]):
                        txt=page.locator("#network .patch").nth(k).inner_text()
                        assert mapping["ids"][k] in txt and pch["id"] in txt
                        mm=page.evaluate("(x)=>(x[0]*1000/x[1]).toPrecision(6)",[d["cumulativeRainM3"][k],mapping["areas"][k]])
                        assert "강수 "+mm+" mm" in txt
                    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            assert not errors,errors
            page.select_option("#case","5")
            page.locator("#hour").evaluate("x=>{x.value=x.max;x.dispatchEvent(new Event('input'))}")
            page.screenshot(path=str(root/f"lab-{w}.png"),full_page=True)
            print(w,h,"PASS",sum(len(c["series"]) for c in r["cases"]),"states")
            page.close()
        b.close()
finally:
    server.shutdown()
    server.server_close()
