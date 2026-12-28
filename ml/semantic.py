"""Original small skip-gram model: deterministic full-softmax SGD, no model download."""
import json,sys,re,unicodedata
from collections import Counter
import numpy as np
def tokens(text):
    return re.findall(r"[^\W_]+",unicodedata.normalize("NFKC",text).lower(),flags=re.UNICODE)
def train(data):
    import time
    started=time.perf_counter()
    docs=data["documents"]
    seed=data["seed"]; dims=data["dimensions"]; epochs=data["epochs"]
    if not 4<=dims<=32 or not 2<=epochs<=30 or not 0<=seed<=2**32-1: raise ValueError("semantic_config")
    texts=[tokens(x["text"]) for x in docs]
    total=sum(map(len,texts))
    if not 20<=total<=12000: raise ValueError("semantic_corpus_size")
    counts=Counter(w for t in texts for w in t)
    vocab=sorted(counts,key=lambda w:(-counts[w],w))[:256]
    if len(vocab)<4: raise ValueError("semantic_vocabulary")
    idx={w:i for i,w in enumerate(vocab)}
    pairs=[]
    for words in texts:
        for i,w in enumerate(words):
            if w not in idx:continue
            for j in range(max(0,i-2),min(len(words),i+3)):
                if j!=i and words[j] in idx:pairs.append((idx[w],idx[words[j]]))
    if not 20<=len(pairs)<=48000:raise ValueError("semantic_pairs")
    rng=np.random.default_rng(seed)
    arr=np.array(pairs,dtype=np.int64)
    # Distinct context pair types are not an independent language evaluation. Loss is training-only.
    n=len(vocab); a=rng.normal(0,.2,(n,dims)); b=rng.normal(0,.2,(dims,n))
    def objective(x,y):
        logits=a[x]@b
        logits-=logits.max(axis=1,keepdims=True)
        p=np.exp(logits);p/=p.sum(axis=1,keepdims=True)
        loss=-np.log(np.maximum(p[np.arange(len(y)),y],1e-15)).mean()
        return p,float(loss)
    def eval_loss():
        return float(np.mean([objective(q[:,0],q[:,1])[1]*len(q) for q in np.array_split(arr,max(1,(len(arr)+255)//256))])*max(1,(len(arr)+255)//256)/len(arr))
    baseline=eval_loss(); history=[]
    for epoch in range(epochs):
        order=rng.permutation(len(arr))
        for start in range(0,len(arr),128):
            batch=arr[order[start:start+128]]
            x,y=batch[:,0],batch[:,1]
            p,_=objective(x,y);p[np.arange(len(y)),y]-=1;p/=len(y)
            da=p@b.T;db=a[x].T@p
            np.add.at(a,x,-.8*da);b-=.8*db
        history.append(eval_loss())
    if not np.isfinite(a).all() or not np.isfinite(b).all() or not history[-1]<baseline:raise ValueError("semantic_training_not_improved")
    return {"format":"titan.skipgram.v1","vocabulary":vocab,"weights":a.tolist(),"outputWeights":b.tolist(),"training":{"seed":seed,"dimensions":dims,"epochs":epochs,"tokens":total,"pairs":len(arr),"initialLoss":baseline,"loss":history[-1],"history":history,"durationMs":(time.perf_counter()-started)*1000,"scope":"original random initialization and supervised context prediction; training loss only, no independent semantic generalization claim"}}
if __name__=="__main__":
    try: print(json.dumps({"result":train(json.load(sys.stdin))},allow_nan=False))
    except (ValueError,KeyError,TypeError) as e: print(json.dumps({"error":str(e)}));sys.exit(1)
