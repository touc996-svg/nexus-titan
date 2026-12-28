"""Explicit local GPU training of a small original MLP; portable offline inference only."""
import argparse, json, os, platform, time
from pathlib import Path
import numpy as np
from .engine import validate, insist, canonical, digest, quantize, predict, epoch_rate

def train_gpu(config, device):
    cfg = validate(config)
    a, d, t = cfg['architecture'], cfg['dataset'], cfg['training']
    insist(a['kind'] == 'mlp', 'gpu_mlp_only')
    insist(device in ('mps', 'cuda'), 'explicit_gpu_required')
    insist(os.getenv('PYTORCH_ENABLE_MPS_FALLBACK', '0') == '0', 'cpu_fallback_forbidden')
    try:
        import torch
    except ModuleNotFoundError as exc:
        raise ValueError("pytorch_not_installed") from exc
    available = torch.backends.mps.is_available() if device == 'mps' else torch.cuda.is_available()
    insist(available, 'requested_gpu_unavailable')
    torch.manual_seed(t['seed'])
    start = time.perf_counter()
    layers = []
    dims = [a['inputs'], *a['hidden'], a['classes']]
    for i, (left, right) in enumerate(zip(dims, dims[1:])):
        layers.append(torch.nn.Linear(left, right))
        if i < len(dims)-2:
            layers.append(torch.nn.ReLU() if a['activation'] == 'relu' else torch.nn.Tanh())
    model = torch.nn.Sequential(*layers).to(device)
    opt = torch.optim.Adam(model.parameters(), lr=t['learningRate'])
    def batch(name):
        return (torch.tensor([r['x'] for r in d[name]], dtype=torch.float32, device=device),
                torch.tensor([r['y'] for r in d[name]], dtype=torch.long, device=device))
    x, y = batch('train')
    valx, valy = batch('validation')
    def evaluate(bx, by):
        with torch.no_grad():
            logits = model(bx)
            insist(logits.device.type == device, 'unexpected_execution_device')
            return {'loss': float(torch.nn.functional.cross_entropy(logits, by).item()),
                    'accuracy': float((logits.argmax(1)==by).float().mean().item())}
    def weights():
        result = {}
        for i, layer in enumerate(m for m in model if isinstance(m, torch.nn.Linear)):
            insist(layer.weight.device.type == device and layer.bias.device.type == device, 'unexpected_parameter_device')
            result[f'w{i}'] = layer.weight.detach().cpu().numpy().T.tolist()
            result[f'b{i}'] = layer.bias.detach().cpu().numpy().tolist()
        return result
    initial = evaluate(valx, valy)
    initial_digest = digest(weights())
    rng = np.random.default_rng(t['seed'])
    best_loss, best, best_epoch, stale, steps = float('inf'), None, 0, 0, 0
    history = []
    for epoch in range(1, t['epochs']+1):
        rate=epoch_rate(t,epoch)
        for group in opt.param_groups: group["lr"]=rate
        max_before=0.;max_after=0.;clipped=0
        for indices in np.array_split(rng.permutation(len(x)), int(np.ceil(len(x)/t['batchSize']))):
            ix = torch.tensor(indices, device=device)
            opt.zero_grad(set_to_none=True)
            loss = torch.nn.functional.cross_entropy(model(x[ix]), y[ix])
            insist(bool(torch.isfinite(loss).item()), 'nonfinite_loss')
            loss.backward()
            limit=t.get("gradientClipNorm",5)
            norm=float(torch.nn.utils.clip_grad_norm_(model.parameters(), limit, error_if_nonfinite=True).item())
            max_before=max(max_before,norm);max_after=max(max_after,min(norm,limit));clipped+=int(norm>limit)
            opt.step()
            steps += 1
        val = evaluate(valx, valy)
        history.append({'epoch':epoch,'validation':val,'optimizerSteps':steps,'learningRate':rate,'gradientClip':{'limit':t.get('gradientClipNorm',5),'maxBefore':max_before,'maxAfter':max_after,'clippedBatches':clipped}})
        if val['loss'] < best_loss:
            best_loss, best, best_epoch, stale = val['loss'], weights(), epoch, 0
        else:
            stale += 1
        if stale >= t['patience']:
            break
    insist(best is not None and all(np.isfinite(v).all() for v in best.values()), 'invalid_checkpoint')
    artifact = {'format':'titan.numpy.model.v2','architecture':a,'weights':best,
                'quantized':quantize({n:np.asarray(v) for n,v in best.items()}),'vocabulary':None}
    # Holdout is read only after selection. Compare exported CPU inference against the GPU.
    with torch.no_grad():
        for i, layer in enumerate(m for m in model if isinstance(m, torch.nn.Linear)):
            layer.weight.copy_(torch.tensor(best[f'w{i}'], device=device).T)
            layer.bias.copy_(torch.tensor(best[f'b{i}'], device=device))
        hx, hy = batch('holdout')
        hold = evaluate(hx, hy)
        expected = torch.softmax(model(hx),dim=-1).cpu().numpy()
    observed = np.asarray([predict(artifact,r['x'])['probabilities'] for r in d['holdout']])
    delta = float(np.abs(expected-observed).max())
    insist(delta < 1e-4, 'portable_inference_mismatch')
    return {'artifact':artifact,'manifest':{'engine':'titan.torch.original-mlp.v1','device':device,
            'hardware':torch.cuda.get_device_name(0) if device=='cuda' else platform.machine(),
            'torch':torch.__version__,'datasetDigest':digest(d),'configDigest':digest(cfg),
            'initialWeightsDigest':initial_digest,'checkpointDigest':digest(best),
            'artifactDigest':digest(artifact),'initialValidation':initial,'history':history,
            'bestEpoch':best_epoch,'holdout':hold,'portableProbabilityMaxDelta':delta,
            'elapsedMs':(time.perf_counter()-start)*1000,
            'scope':'local original GPU MLP; offline export; no model-registry or generalization claim'}}

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--config',required=True,type=Path)
    p.add_argument('--device',required=True,choices=['mps','cuda'])
    p.add_argument('--out',required=True,type=Path)
    args=p.parse_args()
    insist(os.getenv('TITAN_GPU_TRAIN_CONFIRM')=='YES_LOCAL_GPU_ONLY','confirmation_required')
    insist(args.config.stat().st_size<=2*1024*1024,'config_size')
    result=train_gpu(json.loads(args.config.read_text()),args.device)
    # Exclusive output; no overwrite or import into a live registry.
    fd=os.open(args.out,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,'w') as f:
        f.write(canonical(result)+'\n')
    print(canonical(result['manifest']))

if __name__=='__main__':
    main()
