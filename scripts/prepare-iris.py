"""Recreate TITAN's non-synthetic split from scikit-learn's bundled Fisher Iris data."""
import json
from pathlib import Path
import numpy as np
from sklearn.datasets import load_iris
from sklearn import __version__
x,y=load_iris(return_X_y=True)
seen=set();groups=[[],[],[]]
for row,label in zip(x,y):
    key=tuple(float(v) for v in row)
    if key in seen:continue
    seen.add(key);groups[int(label)].append({'x':list(key),'y':int(label)})
rng=np.random.default_rng(7123);splits={k:[] for k in ('train','validation','holdout')}
for g in groups:
    g=[g[i] for i in rng.permutation(len(g))]
    for k,rows in zip(splits,(g[:30],g[30:40],g[40:])):splits[k].extend(rows)
cfg={'engine':'titan.numpy.v2','architecture':{'kind':'mlp','inputs':4,'hidden':[12,8],'classes':3,'activation':'tanh'},'dataset':{'name':'Fisher Iris (deduplicated stratified split)','license':'CC BY 4.0','provenance':f'R.A. Fisher (1936), UCI DOI 10.24432/C56C76; scikit-learn {__version__} bundled corrected Iris; exact feature duplicates removed; fixed split seed 7123','authorized':True,'synthetic':False,**splits},'training':{'seed':2021,'epochs':120,'learningRate':0.02,'batchSize':16,'patience':25}}
Path('datasets/iris.json').write_text(json.dumps(cfg,indent=2)+'\n')
print({k:len(v) for k,v in splits.items()})
