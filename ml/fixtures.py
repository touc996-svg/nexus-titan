"""Deterministic synthetic training fixture generator. Holdout rows are separately generated from independent seeds."""
import json
from pathlib import Path
import numpy as np
def config(kind):
    if kind=="mlp":
        a={"kind":"mlp","inputs":3,"hidden":[12,8],"classes":3,"activation":"tanh"}
        def data(seed,n):
            r=np.random.default_rng(seed);centers=np.array([[1.5,0,0],[-1,1.5,0],[-1,-1.5,1.]])
            return [{"x":(centers[i%3]+r.normal(0,.25,3)).tolist(),"y":i%3} for i in range(n)]
        t={"seed":71,"epochs":40,"learningRate":.025,"batchSize":12,"patience":10}
        sizes=(90,30,30)
    elif kind=="cnn":
        a={"kind":"cnn","height":6,"width":6,"filters":4,"kernel":3,"classes":2}
        def data(seed,n):
            r=np.random.default_rng(seed);out=[]
            for i in range(n):
                ar=r.normal(0,.10,(6,6));p=int(r.integers(1,5));y=i%2
                if y==0:ar[p,:]+=1
                else:ar[:,p]+=1
                out.append({"x":ar.tolist(),"y":y})
            return out
        t={"seed":72,"epochs":35,"learningRate":.015,"batchSize":10,"patience":10};sizes=(80,24,24)
    elif kind=="transformer":
        a={"kind":"transformer","context":16,"width":16,"heads":2,"ff":24}
        # Original synthetic grammar. IDs disjoint, and train-only vocabulary.
        def data(seed,n):
            r=np.random.default_rng(seed);out=[]
            for i in range(n):
                ch="abc"[i%3];other="xyz"[i%3];num=int(r.integers(100000,999999))
                out.append(f"{ch} {other} {ch} {other} {ch} {other} {num}")
            return out
        t={"seed":73,"epochs":45,"learningRate":.008,"batchSize":16,"patience":12};sizes=(72,24,24)
    else:raise ValueError("fixture_kind")
    d={"name":"TITAN synthetic "+kind,"license":"CC0 synthetic fixture","provenance":"Generated in ml/fixtures.py with disjoint fixed seeds 101, 202 and 303; not real-world evaluation","authorized":True,"synthetic":True}
    for split,seed,n in zip(("train","validation","holdout"),(101,202,303),sizes):d[split]=data(seed,n)
    return {"engine":"titan.numpy.v2","architecture":a,"dataset":d,"training":t}
if __name__=="__main__":
    out=Path("datasets");out.mkdir(exist_ok=True)
    for kind in ("mlp","cnn","transformer"):(out/(kind+".json")).write_text(json.dumps(config(kind),indent=2)+"\n")
