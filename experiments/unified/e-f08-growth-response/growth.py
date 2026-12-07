"""Retrospective grouped combination holdout, signed net growth only (day^-1)."""
import csv, hashlib, io, itertools, json, math, pathlib, statistics, urllib.request, zipfile
import numpy as np
OUT=pathlib.Path("f08-growth-evidence")
URL="https://zenodo.org/records/14334970/files/Rtables.zip?download=1"
MD5="600f632ecdc3d5fc1c32ca48c8bfa1a0"
SPECIES=["Coelastrum","Cosmarium","Scenedesmus","Staurastrum"]
TEMPS=[10,15,20,25,30]
LIGHT=[36.168,62.04,135.168,182.952,264]
NITROGEN=[5,17,28,40,51.2]
LAMBDA=1.
def require(ok,message):
    if not ok:raise ValueError(message)
def read_data(b):
    require(hashlib.md5(b).hexdigest()==MD5,"published MD5 mismatch")
    with zipfile.ZipFile(io.BytesIO(b)) as z:
        require(z.testzip() is None,"nested CRC")
        raw=z.read("Rtables/growthrates_RFUbased.txt")
    rows=[];ids=set()
    for x in csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))):
        s=x["Species"];t=float(x["Temp"]);l=float(x["light_photons"]);n=float(x["N"]);y=float(x["r"]);tid=int(x["Treatment"]);level=int(x["Nutrients"])
        require(s in SPECIES and t in TEMPS and l in LIGHT and n in NITROGEN and NITROGEN[level-1]==n and 1<=level<=5 and math.isfinite(y),"row schema")
        key=(s,tid);require(key not in ids,"duplicate treatment");ids.add(key)
        i,j,k=TEMPS.index(t),LIGHT.index(l),NITROGEN.index(n)
        rows.append({"species":s,"id":tid,"temp":t,"light":l,"nitrogen":n,"r":y,"split":"test" if (i+2*j+k)%5==0 else "train","combo":[i,j,k]})
    require(len(rows)==460,"row count")
    require(not ({tuple(x["combo"]) for x in rows if x["split"]=="train"} & {tuple(x["combo"]) for x in rows if x["split"]=="test"}),"leakage")
    return rows,hashlib.sha256(raw).hexdigest()
def acquire():
    OUT.mkdir(exist_ok=True)
    with urllib.request.urlopen(urllib.request.Request(URL,headers={"User-Agent":"WorldSpaceStudio research/1.0"}),timeout=40) as f:b=f.read(10_000_001)
    require(len(b)<=10_000_000,"byte limit")
    rows,h=read_data(b)
    (OUT/"Rtables.zip").write_bytes(b)
    return rows,{"url":URL,"md5":MD5,"sha256":hashlib.sha256(b).hexdigest(),"bytes":len(b),"tableSHA256":h}
def base_values(rows,fields):
    return np.array([[x[k] if k=="temp" else math.log(x[k]) for k in fields] for x in rows],dtype=float)
def expand(z):
    n=z.shape[1]
    return np.column_stack([z[:,i] for i in range(n)]+[z[:,i]**2 for i in range(n)]+[z[:,i]*z[:,j] for i in range(n) for j in range(i+1,n)])
def fit(train,kind):
    require(train and all(x["split"]=="train" for x in train),"train only")
    y=np.array([x["r"] for x in train])
    bounds={k:[min(x[k] for x in train),max(x[k] for x in train)] for k in ["temp","light","nitrogen"]}
    result={"kind":kind,"species":train[0]["species"],"bounds":bounds,"n":len(train)}
    require(all(x["species"]==result["species"] for x in train),"mixed species")
    if kind=="mean":return {**result,"intercept":float(y.mean())}
    require(kind in ["noLight","full"],"kind")
    fields=["temp","nitrogen"]+(["light"] if kind=="full" else [])
    X=base_values(train,fields);mu=X.mean(0);sd=X.std(0);require(np.all(sd>0),"zero axis variance")
    F=expand((X-mu)/sd);fm=F.mean(0);fs=F.std(0);require(np.all(fs>0),"zero feature variance")
    A=np.column_stack([np.ones(len(X)),(F-fm)/fs]);require(np.linalg.matrix_rank(A)==A.shape[1],"rank")
    reg=np.diag([0.]+[LAMBDA]*(A.shape[1]-1));coef=np.linalg.solve(A.T@A+reg,A.T@y)
    require(np.all(np.isfinite(coef)),"finite coefficients")
    return {**result,"fields":fields,"baseMean":mu.tolist(),"baseScale":sd.tolist(),"featureMean":fm.tolist(),"featureScale":fs.tolist(),"coef":coef.tolist(),"lambda":LAMBDA}
def predict(m,s,t,l,n):
    require(s==m["species"] and all(isinstance(v,(int,float)) and not isinstance(v,bool) and math.isfinite(v) for v in [t,l,n]),"invalid input/species")
    for k,v in [("temp",t),("light",l),("nitrogen",n)]:
        lo,hi=m["bounds"][k];require(lo<=v<=hi,"out of domain "+k)
    if m["kind"]=="mean":return m["intercept"]
    X=base_values([{"temp":t,"light":l,"nitrogen":n}],m["fields"]);F=expand((X-m["baseMean"])/m["baseScale"]);A=np.column_stack([np.ones(1),(F-m["featureMean"])/m["featureScale"]]);p=float((A@m["coef"])[0]);require(math.isfinite(p),"nonfinite result");return p
def fit_all(rows):
    return {s:{k:fit([x for x in rows if x["species"]==s and x["split"]=="train"],k) for k in ["mean","noLight","full"]} for s in SPECIES}
def score(rows,key):
    err=np.array([x[key]-x["r"] for x in rows]);require(len(err)>0,"empty evaluation")
    return {"n":len(err),"rmse":float(np.sqrt(np.mean(err**2))),"mae":float(np.mean(np.abs(err))),"bias":float(np.mean(err))}
def audit(rows):
    models=fit_all(rows)
    altered=[{**x,"r":x["r"]+999 if x["split"]=="test" else x["r"]} for x in rows]
    require(models==fit_all(altered),"test label leakage")
    restored=json.loads(json.dumps(models,allow_nan=False));require(restored==models,"serialization")
    predictions=[]
    for x in rows:
        values={k:predict(m,x["species"],x["temp"],x["light"],x["nitrogen"]) for k,m in models[x["species"]].items()}
        require(all(values[k]==predict(restored[x["species"]][k],x["species"],x["temp"],x["light"],x["nitrogen"]) for k in values),"restart inference")
        predictions.append({**x,**values})
    train=[x for x in predictions if x["split"]=="train"];test=[x for x in predictions if x["split"]=="test"]
    scores={s:{k:score([x for x in test if s=="all" or x["species"]==s],k) for k in ["mean","noLight","full"]} for s in ["all"]+SPECIES}
    training={s:{k:score([x for x in train if s=="all" or x["species"]==s],k) for k in ["mean","noLight","full"]} for s in ["all"]+SPECIES}
    # Endpoint pairs were predeclared; split may leave no both-endpoint pairs.
    endpoints=0;directions=0
    for s,t,n in itertools.product(SPECIES,TEMPS,NITROGEN):
        low=[x for x in test if (x["species"],x["temp"],x["nitrogen"],x["light"])==(s,t,n,LIGHT[0])]
        high=[x for x in test if (x["species"],x["temp"],x["nitrogen"],x["light"])==(s,t,n,LIGHT[-1])]
        if low and high:
            endpoints+=1;directions+=int((statistics.mean(x["r"] for x in high)-statistics.mean(x["r"] for x in low))*(high[0]["full"]-low[0]["full"])>0)
    curves=[]
    for s,t,n in itertools.product(SPECIES,TEMPS,NITROGEN):
        m=models[s]
        q=[x for x in predictions if (x["species"],x["temp"],x["nitrogen"])==(s,t,n)]
        curves.append({"species":s,"temp":t,"nitrogen":n,"observed":[{k:x[k] for k in ["light","r","split"]} for x in q],"curve":[{"light":l,"full":predict(m["full"],s,t,l,n),"noLight":predict(m["noLight"],s,t,l,n)} for l in LIGHT]})
    tests=["published hash / source schema","environmental group separation","training-only standardization and rank","test label perturbation invariant","JSON serialization/inference exact"]
    def reject(f):
        try:f()
        except ValueError:return
        raise AssertionError("invalid input accepted")
    m=models[SPECIES[0]]["full"]
    reject(lambda:predict(m,"unknown",20,100,17))
    reject(lambda:predict(m,SPECIES[0],31,100,17))
    reject(lambda:predict(m,SPECIES[0],20,0,17))
    reject(lambda:predict(m,SPECIES[0],20,100,float("nan")))
    reject(lambda:fit([test[0]],"full"))
    tests+=["unknown species rejected","out-of-range temperature rejected","zero light outside domain rejected","nonfinite input rejected","test rows rejected by fit"]
    return {"scope":"Retrospective same-study combination holdout; net fluorescence-based growth proxy, not GPP or independent external validation","trainRows":len(train),"testRows":len(test),"trainCombos":len({tuple(x["combo"]) for x in train}),"testCombos":len({tuple(x["combo"]) for x in test}),"scores":scores,"trainingScores":training,"fullBeatsNoLight":scores["all"]["full"]["rmse"]<scores["all"]["noLight"]["rmse"],"pairedEndpointGroups":endpoints,"directionMatches":directions,"tests":tests,"models":models,"predictions":predictions,"curves":curves}
def main():
    rows,source=acquire();r=audit(rows);r["source"]=source
    (OUT/"report.json").write_text(json.dumps(r,indent=2,allow_nan=False))
    (OUT/"models.json").write_text(json.dumps(r["models"],indent=2,allow_nan=False))
    with (OUT/"predictions.csv").open("w",newline="") as f:
        w=csv.DictWriter(f,fieldnames=list(r["predictions"][0]));w.writeheader();w.writerows(r["predictions"])
    print(json.dumps({k:v for k,v in r.items() if k not in ["models","curves","predictions"]},allow_nan=False))
if __name__=="__main__":main()
