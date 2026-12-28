"""Small original class-conditional Gaussian latent video generator, trained on authorized synthetic shapes.
Not a text-to-image foundation model. Only prompts 'circle' and 'square' are accepted.
"""
import hashlib, json, sys, time, subprocess
from pathlib import Path
import numpy as np
from PIL import Image

def train(directory):
    out=Path(directory);out.mkdir(parents=True,exist_ok=False)
    rng=np.random.default_rng(214)
    yy,xx=np.mgrid[:16,:16]
    data={}
    for label in ('circle','square'):
        rows=[]
        for _ in range(64):
            x,y=rng.uniform(4,11,2);dx,dy=rng.uniform(-.5,.5,2);radius=rng.uniform(1.8,3.2)
            frames=[]
            for t in range(8):
                a,b=np.abs(xx-(x+t*dx)),np.abs(yy-(y+t*dy))
                mask=a*a+b*b<=radius*radius if label=='circle' else np.maximum(a,b)<=radius
                frames.append(mask.astype(np.float32)*.8+.1)
            rows.append(np.asarray(frames).ravel())
        rows=np.asarray(rows);mean=rows.mean(0);_,singular,basis=np.linalg.svd(rows-mean,full_matrices=False)
        data[label+'_mean']=mean;data[label+'_basis']=basis[:12];data[label+'_scale']=singular[:12]/np.sqrt(len(rows)-1)
    np.savez_compressed(out/'model.npz',**data)
    print(json.dumps({'engine':'titan.synthetic.gaussian.v1','trainingExamples':128,'dataset':'generated authorized synthetic shape sequences','rank':12,'sha256':hashlib.sha256((out/'model.npz').read_bytes()).hexdigest()}))

def generate(request):
    started=time.monotonic()
    if request['device']!='cpu' or request['prompt'].strip().lower() not in ('circle','square'):raise ValueError('synthetic_model_class_or_device')
    path=Path(request['model']).resolve(strict=True)/'model.npz'
    if path.stat().st_size>1_000_000:raise ValueError('artifact_size')
    label=request['prompt'].strip().lower();rng=np.random.default_rng(request['seed'])
    with np.load(path,allow_pickle=False) as m:
        mean,basis,scale=(m[label+'_mean'],m[label+'_basis'],m[label+'_scale'])
        if mean.shape!=(2048,) or basis.shape!=(12,2048) or scale.shape!=(12,) or not all(np.isfinite(v).all() for v in (mean,basis,scale)):raise ValueError('model_shape')
        z=rng.normal(size=12)*scale
        frames=np.uint8(np.clip((mean+z@basis).reshape(8,16,16),0,1)*255)
    output=Path(request['output']);kind=request['kind']
    if kind=='image':
        Image.fromarray(frames[0]).resize((128,128)).save(output,format='PNG')
        with Image.open(output) as im:im.verify()
        mime='image/png'
    elif kind=='video':
        pixels=b''.join(Image.fromarray(f).resize((128,128)).tobytes() for f in frames)
        subprocess.run(['ffmpeg','-v','error','-f','rawvideo','-pixel_format','gray','-video_size','128x128','-framerate','4','-i','pipe:0','-an','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',str(output)],input=pixels,check=True,timeout=20,capture_output=True)
        decoded=subprocess.run(['ffmpeg','-v','error','-i',str(output),'-f','rawvideo','-pix_fmt','gray','pipe:1'],check=True,timeout=20,capture_output=True).stdout
        if len(decoded)!=8*128*128 or decoded[:128*128]==decoded[-128*128:]:raise ValueError('video_decode_or_motion')
        mime='video/mp4'
    else:raise ValueError('kind')
    data=output.read_bytes()
    if not 0<len(data)<=4*1024*1024:raise ValueError('media_size')
    print(json.dumps({'mime':mime,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest(),'elapsedMs':(time.monotonic()-started)*1000,'device':'cpu','seed':request['seed'],'engine':'titan.synthetic.gaussian.v1','modelDigest':hashlib.sha256(path.read_bytes()).hexdigest(),'scope':'Small original trained class-conditional latent model; synthetic shapes only'}))

if __name__=='__main__':
    if len(sys.argv)==3 and sys.argv[1]=='train':train(sys.argv[2])
    elif len(sys.argv)==1:generate(json.load(sys.stdin))
    else:raise SystemExit('Usage: synthetic_media.py train NEW_MODEL_DIR')
