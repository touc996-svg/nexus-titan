"""Reproduce synthetic CC0 skip-gram artifact and hardware/dependency manifest."""
import hashlib,json,os,platform,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root))
import numpy as np
from ml.semantic import train
source=root/'datasets/semantic-demo/corpus.json'
out=root/'evidence/v3-batch02'
out.mkdir(exist_ok=True)
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def write(p,data):p.write_text(json.dumps(data,indent=2,allow_nan=False)+'\n')
config=json.loads(source.read_text())
model=train(config)
artifact=out/'semantic-weights.json';write(artifact,model)
write(out/'semantic-manifest.json',{'dataset':str(source.relative_to(root)),'datasetSha256':digest(source),'license':'CC0-1.0 synthetic','architecture':'skip-gram full softmax, paired trainable embedding and output matrices','parameters':2*len(model['vocabulary'])*config['dimensions'],'seed':config['seed'],'hyperparameters':{'epochs':config['epochs'],'dimensions':config['dimensions'],'batchSize':128,'learningRate':.8,'contextWindow':2},'dependencies':{'python':platform.python_version(),'numpy':np.__version__},'hardware':{'platform':platform.platform(),'machine':platform.machine(),'cpuCount':os.cpu_count(),'device':'CPU'},'artifact':str(artifact.relative_to(root)),'artifactSha256':digest(artifact),'observed':model['training'],'evaluation':'training context prediction cross entropy; separate HTTP semantic fixture tests, not independent holdout','limitations':'No independent semantic generalization benchmark, no GPU, no pretrained model, no production privacy certification. Runtime measurement varies.'})
print(json.dumps(model['training']))
