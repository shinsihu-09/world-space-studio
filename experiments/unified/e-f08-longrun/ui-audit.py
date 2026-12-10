import functools,http.server,json,os,pathlib,threading
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parent
r=json.loads((root/"report.json").read_text())
server=http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=os.environ.get("F08_CHROMIUM"),args=["--no-sandbox"])
        for w,h in [(1280,800),(820,1180),(390,844)]:
            page=b.new_page(viewport={"width":w,"height":h})
            errors=[]
            page.on("pageerror",lambda e:errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{server.server_port}/lab.html")
            page.wait_for_function("document.querySelectorAll('#metrics .metric').length===6")
            count=0
            for i,c in enumerate(r["cases"]):
                page.select_option("#case",str(i))
                for j,d in enumerate(c["series"]):
                    page.locator("#hour").evaluate("(x,d)=>{x.value=d;x.dispatchEvent(new Event('input'))}",j)
                    assert page.locator("#time").inner_text()==str(d["hour"])+"시간"
                    assert page.locator("#metrics .metric").nth(0).inner_text()=="초식: "+str(d["herb"])
                    assert page.locator("#metrics .metric").nth(1).inner_text()=="포식: "+str(d["pred"])
                    assert page.locator("#rain .metric").count()==6
                    assert str(c["accepted"]*3)+" / 168시간" in page.locator("#status").inner_text()
                    if c.get("rejected") and c["rejected"].get("violations"):
                        assert "수온 대용 표면 온도" in page.locator("#status").inner_text()
                    assert page.locator("#herb").get_attribute("points").count(" ")==len(c["series"])-1
                    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
                    count+=1
            assert not errors,errors
            page.select_option("#case","5")
            page.screenshot(path=str(root/f"lab-{w}.png"),full_page=True)
            print(w,h,"PASS",count,"states")
            page.close()
        b.close()
finally:
    server.shutdown()
    server.server_close()
