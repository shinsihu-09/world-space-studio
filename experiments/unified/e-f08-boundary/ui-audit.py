"""Chromium desktop/tablet/phone viewport audit; not physical devices."""
import functools, http.server, json, pathlib, threading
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
            page.wait_for_function("document.querySelectorAll('.patch').length===6")
            assert page.locator("#scenario option").count()==12
            for case in r["records"]:
                page.select_option("#scenario",case["name"]+"|"+case["regime"])
                for day in (0,45,90):
                    page.locator("#day").evaluate("(x,d)=>{x.value=d;x.dispatchEvent(new Event('input'))}",day)
                    d=case["series"][day]
                    assert page.locator("#date").inner_text()==str(day)+"일"
                    assert page.locator("#patches .patch").count()==6
                    assert page.locator("#summary").inner_text().endswith("누적 이동 "+str(d["moves"]))
                    for i,patch in enumerate(d["patches"]):
                        t=page.locator(".patch").nth(i).inner_text()
                        assert patch["id"] in t and "초식 "+str(patch["herbivore"])+" | 포식 "+str(patch["predator"]) in t
                        assert patch["densityUnit"] in t
                    # Compare all C/N/P displayed boundary values to JS formatting of reference report.
                    expected=page.evaluate("(d)=>d.map(p=>p.from+' → '+p.to+': '+p.CNPkg.map(x=>x.toPrecision(6)).join(' / '))",d["boundaryKg"])
                    assert page.locator("#boundary p").all_inner_texts()==expected
                    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            assert not errors,errors
            page.select_option("#scenario","land-pulse|connected")
            page.screenshot(path=str(root/f"lab-{w}.png"),full_page=True)
            page.close()
            print(w,h,"PASS: 12 scenarios x 3 days")
        browser.close()
finally:
    server.shutdown()
    server.server_close()
