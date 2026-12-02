"""Read-only legacy XLS scientific input extraction, no model calibration."""
import csv,hashlib,json,pathlib,re,sys,math
import xlrd
src=pathlib.Path("soil-input/source-0.xls");out=pathlib.Path("e-f05-site-soil-extract");out.mkdir(exist_ok=True)
raw=src.read_bytes();assert hashlib.sha256(raw).hexdigest()=="282cc63516773a059cbce821baa06261d93c0ec570fa362bc2ee63a099d8201d"
assert xlrd.__version__=="2.0.2"
book=xlrd.open_workbook(file_contents=raw,on_demand=True)
sheets=[];matches=[];full={}
for s in book.sheets():
 rows=[]
 for r in range(s.nrows):
  cells=[{"col":c+1,"type":s.cell_type(r,c),"value":s.cell_value(r,c)} for c in range(s.ncols) if s.cell_type(r,c) not in (xlrd.XL_CELL_EMPTY,xlrd.XL_CELL_BLANK)]
  rows.append({"row":r+1,"cells":cells})
 hits=[r["row"] for r in rows if any(isinstance(c["value"],str) and re.search(r"durham",c["value"],re.I) for c in r["cells"])]
 around=sorted(set(i for h in hits for i in range(max(1,h-2),min(s.nrows,h+16)+1)))
 sheets.append({"name":s.name,"nrows":s.nrows,"ncols":s.ncols,"header":rows[:10],"hitRows":hits})
 if hits:matches.append({"sheet":s.name,"rows":[rows[i-1] for i in around],"hitRows":hits})
 full[s.name]=rows
assert matches,"Durham not found in parsed cells"
(out/"workbook-cells.json").write_text(json.dumps(full,ensure_ascii=False,allow_nan=False,indent=2))
report={"source":"ftp://ftp.atdd.noaa.gov/pub/wilson/Supplemental_Table_T1.xls","sha256":hashlib.sha256(raw).hexdigest(),"bytes":len(raw),"parser":xlrd.__version__,"sheets":sheets,"matches":matches,"scope":"raw cells including coordinates/types; no inference of units or missing values; no evaluation data"}
(out/"report.json").write_text(json.dumps(report,ensure_ascii=False,allow_nan=False,indent=2))
print("E_F05_SITE_SOIL_EXTRACT",json.dumps({"sheets":sheets,"matches":matches},ensure_ascii=False,allow_nan=False))
