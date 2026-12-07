import pathlib,json
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).parent
report=json.loads((root/"result.json").read_text())
with sync_playwright() as p:
    b=p.chromium.launch(args=["--no-sandbox"])
    for w,h in [(1280,800),(820,1180),(390,844)]:
        page=b.new_page(viewport={"width":w,"height":h});errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
        page.set_content((root/"lab.html").read_text())
        assert page.locator("#scenario option").count()==8
        for idx,window in [(0,0),(1,0),(7,1)]:
            page.select_option("#scenario",str(idx));page.select_option("#window",str(window))
            v=report["results"][idx]["windows"][window]["oldNShare"]
            expected="—" if v is None else f"{v*100:.2f}%"
            assert page.locator("#cards div").count()==6 and page.locator("#cards div").nth(3).inner_text().endswith(expected)
        assert not errors and page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.screenshot(path=f"e-f07-origin-{w}.png",full_page=True);page.close();print(w,h,"PASS")
    b.close()
