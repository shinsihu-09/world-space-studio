"""Pinned public Zenodo observations; no scoring, no model calibration."""
import hashlib, json, pathlib, urllib.request, urllib.parse, csv, html, sys, io
import openpyxl
from inventory import inventory, selftest
OUT=pathlib.Path("f07-zenodo-evidence")
PINS=[
(8132465,"Data_for_dryad.xlsx","9fa44a05c330ac62c8b3a145f86f3afe"),
(8132465,"README.md","49c4c88e88bb4f4349c5f8694a71fab8"),
(5004574,"Temporal dynamics of nutrient uptake-dataset-Zhang, Liu and Li-FE-2016.xlsx","60d8fb076bee2368faa56d3fb322a759")]
def validate(b,md5):
    if hashlib.md5(b).hexdigest()!=md5: raise ValueError("published MD5 mismatch")
    return hashlib.sha256(b).hexdigest()
def acquire(record,name,md5):
    folder=OUT/str(record);folder.mkdir(parents=True,exist_ok=True)
    rec={"record":record,"name":name,"expectedMD5":md5,"status":"BLOCKED"}
    url=f"https://zenodo.org/records/{record}/files/{urllib.parse.quote(name,safe='')}?download=1"
    rec["url"]=url
    try:
        with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"WorldSpaceStudio research data inventory/1.0"}),timeout=45) as r:
            b=r.read(10*1024*1024+1)
        if len(b)>10*1024*1024: raise ValueError("size limit")
        rec["sha256"]=validate(b,md5);rec["bytes"]=len(b)
        (folder/name).write_bytes(b)
        if name.endswith(".xlsx"):
            rec["inventory"]=inventory(name,b)
            w=openpyxl.load_workbook(io.BytesIO(b),data_only=True,read_only=True)
            try:
                for i,s in enumerate(w):
                    with (folder/f"{i:02d}-sheet.csv").open("w",encoding="utf-8",newline="") as f:
                        writer=csv.writer(f);writer.writerows(s.iter_rows(values_only=True))
            finally:w.close()
        else:rec["documentation"]=b.decode("utf-8")
        rec["status"]="VERIFIED_RAW"
    except Exception as e:rec["error"]=str(e)
    return rec
def main():
    selftest()
    assert validate(b"a",hashlib.md5(b"a").hexdigest())==hashlib.sha256(b"a").hexdigest()
    try:validate(b"b",hashlib.md5(b"a").hexdigest())
    except ValueError:pass
    else:raise AssertionError("tampered bytes accepted")
    print("two checksum tests PASS")
    OUT.mkdir(exist_ok=True)
    records=[acquire(*p) for p in PINS]
    report={"scope":"two distinct CC0 studies; raw data and schema only, no scientific acceptance","license":"CC0-1.0 as displayed on versioned record pages","files":records}
    (OUT/"report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
    rows="".join("<tr><td>"+str(x["record"])+"</td><td>"+html.escape(x["name"])+"</td><td>"+x["status"]+"</td><td>"+str(x.get("bytes","—"))+"</td></tr>" for x in records)
    (OUT/"report.html").write_text('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px system-ui;margin:1rem}table{width:100%;border-collapse:collapse;table-layout:fixed;overflow-wrap:anywhere}td,th{padding:.4rem;border:1px solid #888}</style><h1>F07 observation acquisition</h1><p>Raw observations only; model acceptance blocked.</p><table><tr><th>Record</th><th>File</th><th>Status</th><th>Bytes</th></tr>'+rows+'</table>',encoding="utf-8")
    print(json.dumps(records,ensure_ascii=False))
if __name__=="__main__":main()
