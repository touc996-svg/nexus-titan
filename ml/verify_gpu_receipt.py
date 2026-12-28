"""Verify supplied local GPU training artifact against tracked configuration; not GPU attestation."""
import json, sys
from pathlib import Path
import numpy as np
from .engine import digest, validate, predict, insist
from .gpu_train import train_gpu

def verify(receipt, config):
    cfg=validate(config)
    art, m=receipt["artifact"], receipt["manifest"]
    insist(m["device"] in ("mps","cuda"), "invalid_device")
    insist(art["architecture"]==cfg["architecture"], "architecture_mismatch")
    insist(digest(art)==m["artifactDigest"] and digest(art["weights"])==m["checkpointDigest"], "artifact_digest_mismatch")
    insist(digest(cfg)==m["configDigest"] and digest(cfg["dataset"])==m["datasetDigest"], "config_digest_mismatch")
    insist(m["initialWeightsDigest"]!=m["checkpointDigest"], "unchanged_weights")
    insist(m["history"] and 1<=m["bestEpoch"]<=len(m["history"]), "history")
    holdout=cfg["dataset"]["holdout"]
    results=[predict(art,r["x"]) for r in holdout]
    accuracy=float(np.mean([v["class"]==r["y"] for v,r in zip(results,holdout)]))
    loss=float(-np.mean([np.log(max(v["probabilities"][r["y"]],1e-12)) for v,r in zip(results,holdout)]))
    insist(abs(accuracy-m["holdout"]["accuracy"])<1e-6 and abs(loss-m["holdout"]["loss"])<1e-5, "portable_holdout_mismatch")
    # Real negative validation before hardware discovery: explicit unsupported device is denied.
    try: train_gpu(config,"cpu")
    except ValueError as e: insist("explicit_gpu_required" in str(e),"unexpected_denial")
    else: raise ValueError("device_denial_missing")
    return {"capabilityId":"TITAN-0371","reportedMacDevice":m["device"],"reportedHardware":m["hardware"],"reportedTorch":m["torch"],"reportedElapsedMs":m["elapsedMs"],"epochs":len(m["history"]),"reportedHoldoutLoss":m["holdout"]["loss"],"observedCpuHoldoutLoss":loss,"observedCpuHoldoutAccuracy":accuracy,"examples":len(holdout),"artifactDigest":m["artifactDigest"],"digestChecks":4,"unsupportedDeviceDenied":True,"scope":"User-supplied Mac MPS receipt; local artifact integrity and CPU holdout replay verified. Not independent GPU attestation or CUDA validation."}

if __name__=="__main__":
    print(json.dumps(verify(json.loads(Path(sys.argv[1]).read_text()),json.loads(Path(sys.argv[2]).read_text())),allow_nan=False))
