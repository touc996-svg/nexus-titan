"""Original narrow-vocabulary acoustic template learner. Not general speech recognition."""
import io,json,sys,wave
from pathlib import Path
import numpy as np

def pcm16(wav):
    with wave.open(io.BytesIO(wav)) as f:
        if f.getnchannels()!=1 or f.getsampwidth()!=2:raise ValueError('wav format')
        rate=f.getframerate();a=np.frombuffer(f.readframes(f.getnframes()),dtype='<i2').astype(float)
    return np.interp(np.arange(int(len(a)*16000/rate))*rate/16000,np.arange(len(a)),a).astype('<i2').tobytes()

def features(raw):
    a=np.frombuffer(raw,dtype='<i2').astype(np.float64)/32768
    indices=np.flatnonzero(np.abs(a)>.025)
    if len(indices)==0 or len(a)<4800 or indices[-1]-indices[0]<2400:return None
    a=a[max(0,indices[0]-80):min(len(a),indices[-1]+81)]
    if len(a)<400:return None
    frames=np.array([a[i:i+400] for i in range(0,len(a)-399,160)])*np.hanning(400)
    power=np.abs(np.fft.rfft(frames,n=512))**2
    bins=np.array_split(power[:,3:200],24,axis=1)
    spec=np.log1p(np.stack([x.mean(1) for x in bins],1)*300)
    norm=np.linalg.norm(spec,axis=1,keepdims=True);spec=spec/np.maximum(norm,1e-8)
    return np.stack([np.interp(np.linspace(0,len(spec)-1,24),np.arange(len(spec)),spec[:,j]) for j in range(24)],1)

class Model:
    def __init__(self,path):
        p=Path(path)
        if p.stat().st_size>2_000_000:raise ValueError('model size')
        with np.load(p,allow_pickle=False) as data:self.x,self.y=data['features'],data['labels']
        if self.x.ndim!=3 or self.x.shape[1:]!=(24,24) or len(self.x)!=len(self.y) or not np.isfinite(self.x).all():raise ValueError('invalid model')
    def predict(self,raw):
        f=features(raw)
        if f is None:return ''
        distances=np.mean((self.x-f)**2,axis=(1,2));i=int(np.argmin(distances))
        return str(self.y[i]) if distances[i]<.015 else ''

class Recognizer:
    def __init__(self,model):self.model=model;self.raw=bytearray()
    def AcceptWaveform(self,a):self.raw.extend(a);return False
    def PartialResult(self):return json.dumps({'partial':self.model.predict(self.raw)})
    def FinalResult(self):return json.dumps({'text':self.model.predict(self.raw)})

def train(manifest,output):
    rows=json.loads(Path(manifest).read_text());f=[];labels=[]
    for r in rows:
        x=features(pcm16(Path(r['file']).read_bytes()))
        if x is None:raise ValueError('silent training fixture')
        f.append(x);labels.append(r['text'])
    np.savez_compressed(output,features=np.stack(f),labels=np.array(labels))
    print(json.dumps({'trainingExamples':len(f),'labels':sorted(set(labels)),'scope':'synthetic speech acoustic templates, no human voice quality claim'}))

if __name__=='__main__':
    if sys.argv[1]=='train':train(sys.argv[2],sys.argv[3])
    elif sys.argv[1]=='pcm':Path(sys.argv[3]).write_bytes(pcm16(Path(sys.argv[2]).read_bytes()))
