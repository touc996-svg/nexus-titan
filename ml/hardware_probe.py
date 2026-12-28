"""Local compute compatibility probe, no training, network access, downloads or paid resources."""
import json, platform
def probe():
    report={"cpu":{"available":False},"gpu":{"mps":{"available":False},"cuda":{"available":False}}}
    try:
        import numpy as np
        sample=np.array([[1.,2.],[3.,4.]]) @ np.array([2.,1.])
        report["cpu"]={"available":sample.tolist()==[4.,10.],"numpy":np.__version__,"observed":sample.tolist(),"machine":platform.machine()}
    except Exception:
        report["cpu"]["reason"]="numpy_cpu_probe_failed"
    try:
        import torch
        report["torchVersion"]=str(torch.__version__)
        report["gpu"]["mps"]={"available":bool(torch.backends.mps.is_available()),"built":bool(torch.backends.mps.is_built())}
        report["gpu"]["cuda"]={"available":bool(torch.cuda.is_available()),"deviceCount":int(torch.cuda.device_count())}
    except Exception:
        for kind in report["gpu"].values():kind["reason"]="torch_unavailable_or_probe_failed"
    return report
if __name__=="__main__":
    print(json.dumps(probe(),allow_nan=False))
