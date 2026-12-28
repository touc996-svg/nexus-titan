"""Bounded trainable NumPy networks. No model downloads, GPU or external AI.
All trainable parameters are initialized locally; gradients are explicitly implemented.
"""
import hashlib, json, math, os, platform, resource, sys, time
from pathlib import Path
import numpy as np

VERSION="titan.numpy.v2"
def insist(condition, reason):
    if not condition: raise ValueError(reason)
def canonical(value):
    return json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False)
def digest(value): return hashlib.sha256(canonical(value).encode()).hexdigest()
def integer(x, lo, hi): return type(x) is int and lo<=x<=hi
def number(x,lo,hi): return type(x) in (float,int) and math.isfinite(x) and lo<=x<=hi
def exact(obj, keys): return isinstance(obj,dict) and set(obj)==set(keys)
def normal_text(s): return " ".join(s.casefold().split())
def validate(cfg):
    insist(exact(cfg,["engine","architecture","dataset","training"]),"invalid_config")
    a,d,t=cfg["architecture"],cfg["dataset"],cfg["training"]
    insist(cfg["engine"]==VERSION,"invalid_engine")
    insist(isinstance(a,dict) and a.get("kind") in ("mlp","cnn","transformer"),"invalid_architecture")
    k=a["kind"]
    if k=="mlp":
        insist(exact(a,["kind","inputs","hidden","classes","activation"]) and integer(a["inputs"],1,32) and isinstance(a["hidden"],list) and 1<=len(a["hidden"])<=3 and all(integer(x,2,32) for x in a["hidden"]) and integer(a["classes"],2,6) and a["activation"] in ("relu","tanh"),"invalid_mlp")
    if k=="cnn":
        insist(exact(a,["kind","height","width","filters","kernel","classes"]) and integer(a["height"],4,12) and integer(a["width"],4,12) and integer(a["filters"],2,8) and integer(a["kernel"],2,4) and a["kernel"]<=min(a["height"],a["width"]) and integer(a["classes"],2,6),"invalid_cnn")
    if k=="transformer":
        insist(exact(a,["kind","context","width","heads","ff"]) and integer(a["context"],4,24) and integer(a["width"],8,32) and integer(a["heads"],1,4) and a["width"]%a["heads"]==0 and integer(a["ff"],8,64),"invalid_transformer")
    insist(exact(d,["name","license","provenance","authorized","synthetic","train","validation","holdout"]) and d["authorized"] is True and type(d["synthetic"]) is bool and all(isinstance(d[z],str) and 2<=len(d[z])<=300 for z in ("name","license","provenance")),"dataset_authorization")
    insist(isinstance(t,dict) and set(["seed","epochs","learningRate","batchSize","patience"])<=set(t)<=set(["seed","epochs","learningRate","batchSize","patience","lrDecay","gradientClipNorm"]) and integer(t["seed"],1,2**31-1) and integer(t["epochs"],1,150) and number(t["learningRate"],.0001,.1) and integer(t["batchSize"],1,32) and integer(t["patience"],1,40),"invalid_training")
    insist(number(t.get("lrDecay",1),.5,1) and number(t.get("gradientClipNorm",5),.01,5),"invalid_training_schedule")
    seen=set()
    for split in ("train","validation","holdout"):
        data=d[split]; insist(isinstance(data,list) and (8 if split=="train" else 4)<=len(data)<=256,"invalid_split_size")
        for row in data:
            if k=="transformer":
                insist(isinstance(row,str) and 2<=len(row)<=96 and len(normal_text(row))>=2,"invalid_text")
                key=digest(normal_text(row))
            else:
                insist(exact(row,["x","y"]) and integer(row["y"],0,a["classes"]-1),"invalid_sample")
                shape=(a["inputs"],) if k=="mlp" else (a["height"],a["width"])
                try: x=np.asarray(row["x"],dtype=float)
                except (ValueError,TypeError): raise ValueError("invalid_tensor")
                insist(x.shape==shape and np.isfinite(x).all() and np.abs(x).max()<=10,"invalid_tensor")
                key=digest(x.tolist())
            insist(key not in seen,"duplicate_or_contaminated_split");seen.add(key)
        if k!="transformer": insist(len(set(r["y"] for r in data))==a["classes"],"missing_class")
    return cfg

class Tokenizer:
    specials=["<pad>","<unk>","<bos>","<eos>"]
    def __init__(self, texts=None, vocabulary=None):
        self.vocab=vocabulary if vocabulary is not None else self.specials+sorted(set("".join(texts)))
        insist(self.vocab[:4]==self.specials and len(set(self.vocab))==len(self.vocab) and len(self.vocab)<=128,"invalid_vocabulary")
        self.index={c:i for i,c in enumerate(self.vocab)}
    def encode(self,text): return [2]+[self.index.get(ch,1) for ch in text]+[3]
    def decode(self,ids): return "".join(self.vocab[i] if i>=4 else ("�" if i==1 else "") for i in ids)

def softmax(x):
    e=np.exp(x-np.max(x,axis=-1,keepdims=True));return e/e.sum(axis=-1,keepdims=True)
def cross_entropy(logits,y,mask=None):
    probs=softmax(logits);flat=probs.reshape(-1,probs.shape[-1]); yy=y.reshape(-1)
    keep=np.ones(len(yy),dtype=bool) if mask is None else mask.reshape(-1).astype(bool)
    idx=np.arange(len(yy)); n=int(keep.sum()); insist(n>0,"empty_targets")
    loss=-np.log(np.maximum(flat[idx,yy],1e-15))[keep].mean()
    acc=(flat.argmax(axis=1)[keep]==yy[keep]).mean()
    grad=flat.copy();grad[idx,yy]-=1;grad[~keep]=0;grad/=n
    return float(loss),float(acc),grad.reshape(logits.shape),n

class Network:
    def __init__(self,a,rng,vocab=0,weights=None):
        self.a=a; self.p={}
        def weight(n,shape,fan): self.p[n]=rng.normal(0,math.sqrt(1/fan),shape)
        def bias(n,shape): self.p[n]=np.zeros(shape)
        k=a["kind"]
        if k=="mlp":
            dims=[a["inputs"],*a["hidden"],a["classes"]]
            for i,(n,m) in enumerate(zip(dims,dims[1:])):weight(f"w{i}",(n,m),n);bias(f"b{i}",(m,))
        elif k=="cnn":
            h,w,f,q=a["height"],a["width"],a["filters"],a["kernel"]
            weight("conv",(f,q,q),q*q);bias("cb",(f,)); n=(h-q+1)*(w-q+1)*f
            weight("out",(n,a["classes"]),n);bias("ob",(a["classes"],))
        else:
            d=a["width"];f=a["ff"];c=a["context"]
            weight("emb",(vocab,d),d);weight("pos",(c,d),d)
            for name in ("q","k","v","o"):weight(name,(d,d),d)
            weight("f1",(d,f),d);bias("b1",(f,));weight("f2",(f,d),f);bias("b2",(d,))
            weight("out",(d,vocab),d);bias("ob",(vocab,))
        if weights is not None:
            insist(set(weights)==set(self.p),"checkpoint_keys")
            for n,p in self.p.items():
                w=np.asarray(weights[n],dtype=float);insist(w.shape==p.shape and np.isfinite(w).all(),"checkpoint_shape");self.p[n]=w.copy()
    def forward(self,x):
        p,a=self.p,self.a;k=a["kind"]
        if k=="mlp":
            h=x; inputs=[]; activations=[]
            for i in range(len(a["hidden"])+1):
                inputs.append(h);z=h@p[f"w{i}"]+p[f"b{i}"]
                if i<len(a["hidden"]):
                    h=np.maximum(z,0) if a["activation"]=="relu" else np.tanh(z);activations.append(h)
                else:return z,(inputs,activations)
        if k=="cnn":
            q=a["kernel"]; patches=np.lib.stride_tricks.sliding_window_view(x,(q,q),axis=(1,2))
            z=np.einsum("bxyij,fij->bxyf",patches,p["conv"])+p["cb"];h=np.maximum(z,0);flat=h.reshape(len(x),-1)
            return flat@p["out"]+p["ob"],(patches,h,flat)
        b,l=x.shape;d=a["width"];heads=a["heads"];hd=d//heads
        emb=p["emb"][x]+p["pos"][:l]
        def split(z):return z.reshape(b,l,heads,hd).transpose(0,2,1,3)
        q,k1,v=[split(emb@p[name]) for name in ("q","k","v")]
        mask=np.triu(np.ones((l,l),dtype=bool),1)
        scores=q@k1.transpose(0,1,3,2)/math.sqrt(hd);scores=np.where(mask,-1e9,scores);att=softmax(scores)
        context=(att@v).transpose(0,2,1,3).reshape(b,l,d)
        r=emb+context@p["o"];h=np.tanh(r@p["f1"]+p["b1"]);u=r+h@p["f2"]+p["b2"]
        return u@p["out"]+p["ob"],(x,emb,q,k1,v,att,context,r,h,u)
    def backward(self,g,c):
        a,p=self.a,self.p;k=a["kind"];gr={}
        if k=="mlp":
            inputs,activations=c
            for i in reversed(range(len(a["hidden"])+1)):
                gr[f"w{i}"]=inputs[i].T@g;gr[f"b{i}"]=g.sum(axis=0)
                if i:
                    g=g@p[f"w{i}"].T;h=activations[i-1];g*=((h>0) if a["activation"]=="relu" else 1-h*h)
            return gr
        if k=="cnn":
            patches,h,flat=c;gr["out"]=flat.T@g;gr["ob"]=g.sum(axis=0)
            dz=(g@p["out"].T).reshape(h.shape)*(h>0)
            gr["conv"]=np.einsum("bxyij,bxyf->fij",patches,dz);gr["cb"]=dz.sum(axis=(0,1,2));return gr
        x,emb,q,k1,v,att,context,r,h,u=c;b,l=x.shape;d=a["width"];heads=a["heads"];hd=d//heads
        def matgrad(left,right):return left.reshape(-1,left.shape[-1]).T@right.reshape(-1,right.shape[-1])
        gr["out"]=matgrad(u,g);gr["ob"]=g.sum(axis=(0,1));du=g@p["out"].T
        gr["f2"]=matgrad(h,du);gr["b2"]=du.sum(axis=(0,1));dh=(du@p["f2"].T)*(1-h*h)
        gr["f1"]=matgrad(r,dh);gr["b1"]=dh.sum(axis=(0,1));dr=du+dh@p["f1"].T
        gr["o"]=matgrad(context,dr);dc=(dr@p["o"].T).reshape(b,l,heads,hd).transpose(0,2,1,3)
        datt=dc@v.transpose(0,1,3,2);dv=att.transpose(0,1,3,2)@dc
        ds=att*(datt-(datt*att).sum(axis=-1,keepdims=True));ds/=math.sqrt(hd)
        dq=ds@k1;dk=ds.transpose(0,1,3,2)@q
        de=dr.copy()
        for name,g1 in (("q",dq),("k",dk),("v",dv)):
            g1=g1.transpose(0,2,1,3).reshape(b,l,d);gr[name]=matgrad(emb,g1);de+=g1@p[name].T
        gr["emb"]=np.zeros_like(p["emb"]);np.add.at(gr["emb"],x,de)
        gr["pos"]=np.zeros_like(p["pos"]);gr["pos"][:l]=de.sum(axis=0)
        return gr
    def export(self):return {k:v.tolist() for k,v in self.p.items()}

def batch_data(a,data,tokenizer):
    if a["kind"]!="transformer":return np.array([r["x"] for r in data],dtype=float),np.array([r["y"] for r in data],dtype=int),None
    # Use disjoint source documents; all next-token targets, bounded context windows.
    c=a["context"];xs=[];ys=[]
    for text in data:
        ids=tokenizer.encode(text)
        for start in range(0,len(ids)-1,c):
            part=ids[start:start+c+1];x=part[:-1];y=part[1:]
            xs.append(x+[0]*(c-len(x)));ys.append(y+[0]*(c-len(y)))
    y=np.asarray(ys);return np.asarray(xs),y,y!=0

def evaluate(net,batch):
    x,y,mask=batch
    total=loss=acc=0;confusion=None if net.a["kind"]=="transformer" else np.zeros((net.a["classes"],net.a["classes"]),dtype=int)
    for start in range(0,len(x),32):
        logits,_=net.forward(x[start:start+32]);truth=y[start:start+32];l,a,_,n=cross_entropy(logits,truth,None if mask is None else mask[start:start+32]);loss+=l*n;acc+=a*n;total+=n
        if confusion is not None:np.add.at(confusion,(truth,logits.argmax(axis=-1)),1)
    out={"loss":loss/total,"accuracy":acc/total,"targets":total}
    if confusion is None:out["perplexity"]=math.exp(min(30,loss/total))
    else:
        tp=confusion.diagonal();precision=np.divide(tp,confusion.sum(axis=0),out=np.zeros_like(tp,dtype=float),where=confusion.sum(axis=0)!=0);recall=np.divide(tp,confusion.sum(axis=1),out=np.zeros_like(tp,dtype=float),where=confusion.sum(axis=1)!=0);f1=np.divide(2*precision*recall,precision+recall,out=np.zeros_like(precision),where=precision+recall!=0)
        out.update({"macroPrecision":float(precision.mean()),"macroRecall":float(recall.mean()),"macroF1":float(f1.mean()),"confusion":confusion.tolist()})
    return out

def quantize(params):
    out={}
    for name,value in params.items():
        scale=float(np.max(np.abs(value)))/127 or 1
        out[name]={"scale":scale,"values":np.clip(np.rint(value/scale),-127,127).astype(int).tolist()}
    return out

def dequantize(q):return {n:(np.asarray(v["values"])*v["scale"]).tolist() for n,v in q.items()}

def epoch_rate(t,epoch):
    insist(integer(epoch,1,150),"invalid_epoch")
    return max(1e-6,t["learningRate"]*t.get("lrDecay",1)**(epoch-1))

def gradient_clip(gr,limit):
    insist(number(limit,.01,5) and all(np.isfinite(v).all() for v in gr.values()),"nonfinite_gradient")
    norm=math.sqrt(sum(float((v*v).sum()) for v in gr.values()))
    insist(math.isfinite(norm),"nonfinite_gradient")
    scale=min(1,limit/max(norm,1e-12))
    return scale,norm,norm*scale

def train(config,resume=None,emit=None):
    cfg=validate(config);a,d,t=cfg["architecture"],cfg["dataset"],cfg["training"]
    start=time.perf_counter();cpu=time.process_time()
    vocab=Tokenizer(d["train"]) if a["kind"]=="transformer" else None
    trainset,valset,holdset=[batch_data(a,d[s],vocab) for s in ("train","validation","holdout")]
    rng=np.random.default_rng(t["seed"]);net=Network(a,rng,len(vocab.vocab) if vocab else 0)
    initial=evaluate(net,valset);mom={n:np.zeros_like(p) for n,p in net.p.items()};vel={n:np.zeros_like(p) for n,p in net.p.items()}
    best=None;best_loss=float("inf");stale=0;steps=0;first=0;history=[]
    if resume:
        insist(resume["configDigest"]==digest(cfg),"checkpoint_config_mismatch")
        net=Network(a,rng,len(vocab.vocab) if vocab else 0,resume["weights"])
        mom={n:np.asarray(v) for n,v in resume["mom"].items()};vel={n:np.asarray(v) for n,v in resume["vel"].items()}
        steps=resume["steps"];first=resume["epoch"];history=resume["history"];best=resume["best"];best_loss=resume["bestLoss"];stale=resume["stale"];rng.bit_generator.state=resume["rng"];initial=resume["initial"]
        insist(0<=first<=t["epochs"],"invalid_checkpoint_epoch")
    x,y,mask=trainset
    for epoch in range(first+1,t["epochs"]+1):
        rate=epoch_rate(t,epoch);max_before=0;max_after=0;clipped=0
        for ix in np.array_split(rng.permutation(len(x)),math.ceil(len(x)/t["batchSize"])):
            logits,cache=net.forward(x[ix]);_,_,g,_=cross_entropy(logits,y[ix],None if mask is None else mask[ix]);gr=net.backward(g,cache);steps+=1
            clip,norm,after=gradient_clip(gr,t.get("gradientClipNorm",5));max_before=max(max_before,norm);max_after=max(max_after,after);clipped+=int(clip<1)
            for n,p in net.p.items():
                g=gr[n]*clip;mom[n]=.9*mom[n]+.1*g;vel[n]=.999*vel[n]+.001*g*g
                p-=rate*(mom[n]/(1-.9**steps))/(np.sqrt(vel[n]/(1-.999**steps))+1e-8)
                insist(np.isfinite(p).all(),"nonfinite_weights")
        validation=evaluate(net,valset);history.append({"epoch":epoch,"train":evaluate(net,trainset),"validation":validation,"learningRate":rate,"gradientClip":{"limit":t.get("gradientClipNorm",5),"maxBefore":max_before,"maxAfter":max_after,"clippedBatches":clipped},"optimizerSteps":steps,"elapsedMs":(time.perf_counter()-start)*1000,"peakRssKiB":resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/(1024 if platform.system()=="Darwin" else 1)})
        if validation["loss"]<best_loss-1e-9:best_loss=validation["loss"];best={"epoch":epoch,"weights":net.export()};stale=0
        else:stale+=1
        # Emit recoverable full optimizer/RNG state only periodically and at final/early stop.
        if emit and (epoch%5==0 or epoch==t["epochs"] or stale>=t["patience"]):
            emit({"configDigest":digest(cfg),"epoch":epoch,"steps":steps,"weights":net.export(),"mom":{n:v.tolist() for n,v in mom.items()},"vel":{n:v.tolist() for n,v in vel.items()},"rng":rng.bit_generator.state,"history":history,"best":best,"bestLoss":best_loss,"stale":stale,"initial":initial})
        if stale>=t["patience"]:break
    insist(best is not None,"missing_best_checkpoint")
    chosen=Network(a,rng,len(vocab.vocab) if vocab else 0,best["weights"])
    q=quantize(chosen.p);edge=Network(a,rng,len(vocab.vocab) if vocab else 0,dequantize(q))
    hold=evaluate(chosen,holdset);qhold=evaluate(edge,holdset);initial_hold=evaluate(Network(a,np.random.default_rng(t["seed"]),len(vocab.vocab) if vocab else 0),holdset)
    # Majority classifier or unigram next-token baseline learned only from training labels.
    labels=y.reshape(-1) if mask is None else y[mask];targets=holdset[1].reshape(-1) if holdset[2] is None else holdset[1][holdset[2]]
    freq=np.bincount(labels,minlength=(len(vocab.vocab) if vocab else a["classes"]))+1
    baseline=float((targets==freq.argmax()).mean());baseline_loss=float(-np.log(freq[targets]/freq.sum()).mean())
    artifact={"format":"titan.numpy.model.v2","architecture":a,"weights":best["weights"],"quantized":q,"vocabulary":vocab.vocab if vocab else None}
    return {"artifact":artifact,"manifest":{"engine":VERSION,"datasetFingerprint":digest(d),"splitFingerprints":{s:digest(d[s]) for s in ("train","validation","holdout")},"dataset":{"name":d["name"],"license":d["license"],"provenance":d["provenance"],"synthetic":d["synthetic"]},"architecture":a,"trainingParameters":t,"dependencies":{"python":platform.python_version(),"numpy":np.__version__},"hardware":{"machine":platform.machine(),"system":platform.system(),"device":"CPU","gpuUsed":False},"checkpoint":{"epoch":best["epoch"],"sha256":digest(best["weights"]),"resumedEpoch":first},"parameterCount":sum(int(v.size) for v in chosen.p.values()),"methodology":"Exact normalized document/feature duplicate rejection. Training-only vocabulary. Validation-only checkpoint selection; holdout never enters optimizer. Synthetic label/sequence generation is not external evaluation.","results":{"initialValidation":initial,"initialHoldout":initial_hold,"history":history,"holdout":hold,"quantizedHoldout":qhold,"baselineAccuracy":baseline,"baselineLoss":baseline_loss,"elapsedMs":(time.perf_counter()-start)*1000,"cpuMs":(time.process_time()-cpu)*1000,"peakRssKiB":resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/(1024 if platform.system()=="Darwin" else 1),"artifactBytes":len(canonical(artifact).encode()),"externalComputeInvocations":0},"limitations":["CPU-only NumPy; no GPU or Apple Metal claim.","Small networks and self-supervised character LM; no frontier/general reasoning claim.","Quantized weights dequantized for CPU computation; no integer-kernel acceleration.","Duplicate check is exact normalized sample-level, not semantic contamination detection."]}}

def predict(artifact,raw,quantized=False):
    a=artifact["architecture"];vocab=Tokenizer(vocabulary=artifact["vocabulary"]) if a["kind"]=="transformer" else None
    net=Network(a,np.random.default_rng(1),len(vocab.vocab) if vocab else 0,dequantize(artifact["quantized"]) if quantized else artifact["weights"])
    start=time.perf_counter()
    if vocab:
        insist(exact(raw,["prompt","maxNewTokens"]) and isinstance(raw["prompt"],str) and len(raw["prompt"])<=96 and integer(raw["maxNewTokens"],1,48),"invalid_generation_input")
        ids=vocab.encode(raw["prompt"])[:-1];generated=[]
        for _ in range(raw["maxNewTokens"]):
            logits,_=net.forward(np.asarray([ids[-a["context"]:]]));rank=logits[0,-1].copy();rank[:3]=-1e9;n=int(rank.argmax());ids.append(n);generated.append(n)
            if n==3:break
        return {"text":vocab.decode(generated),"generatedTokens":len(generated),"method":"greedy causal decoding","latencyMs":(time.perf_counter()-start)*1000,"quantized":quantized}
    x=np.asarray(raw,dtype=float);shape=(a["inputs"],) if a["kind"]=="mlp" else (a["height"],a["width"])
    insist(x.shape==shape and np.isfinite(x).all() and np.abs(x).max()<=10,"invalid_inference_tensor")
    logits,_=net.forward(x[None]);p=softmax(logits)[0]
    return {"class":int(p.argmax()),"probability":float(p.max()),"probabilities":p.tolist(),"latencyMs":(time.perf_counter()-start)*1000,"quantized":quantized}

def attention(artifact,prompt):
    a=artifact["architecture"];insist(a["kind"]=="transformer","transformer_required")
    insist(isinstance(prompt,str) and 1<=len(prompt)<=96,"invalid_prompt")
    vocab=Tokenizer(vocabulary=artifact["vocabulary"]);ids=vocab.encode(prompt)[:-1][-a["context"]:]
    network=Network(a,np.random.default_rng(1),len(vocab.vocab),artifact["weights"])
    _,cache=network.forward(np.asarray([ids]));matrix=cache[5][0]
    return {"tokens":[vocab.vocab[i] for i in ids],"heads":matrix.tolist(),"scope":"Actual learned causal self-attention probabilities for this supplied prompt; not a causal explanation."}

def main():
    raw=json.load(sys.stdin); op=raw["op"]
    if op=="validate": validate(raw["config"]);out={"valid":True}
    elif op=="train":
        def emit(cp):print(canonical({"type":"checkpoint","checkpoint":cp}),flush=True)
        out=train(raw["config"],raw.get("resume"),emit)
    elif op=="predict":out=predict(raw["artifact"],raw["input"],raw.get("quantized",False))
    elif op=="attention":out=attention(raw["artifact"],raw["prompt"])
    else: raise ValueError("invalid_op")
    print(canonical({"type":"result","result":out}),flush=True)

if __name__=="__main__":
    try:main()
    except (ValueError,KeyError,TypeError,OverflowError) as exc:
        print(canonical({"type":"error","error":str(exc)[:120]}),flush=True);sys.exit(2)
