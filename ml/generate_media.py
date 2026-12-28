"""Local, opt-in Diffusers generation with preinstalled authorized model files.
Model classes are fixed. No network downloads; no remote model code.
Requires an operator-installed compatible torch/diffusers/imageio-ffmpeg stack."""
import hashlib, json, os, sys, time
from pathlib import Path

def main():
    os.environ["HF_HUB_OFFLINE"]="1"
    os.environ["TRANSFORMERS_OFFLINE"]="1"
    request=json.load(sys.stdin)
    kind=request["kind"]; device=request["device"]
    if kind not in ("image","video") or device not in ("cpu","mps","cuda"): raise ValueError("unsupported_kind_or_device")
    model=Path(request["model"]).resolve(strict=True)
    if not model.is_dir(): raise ValueError("local_model_required")
    import torch
    if device=="cuda" and not torch.cuda.is_available(): raise ValueError("cuda_unavailable")
    if device=="mps" and (not torch.backends.mps.is_available() or os.getenv("PYTORCH_ENABLE_MPS_FALLBACK","0")!="0"): raise ValueError("mps_unavailable")
    started=time.monotonic()
    options=dict(local_files_only=True,use_safetensors=True,torch_dtype=torch.float32)
    prompt=request["prompt"]; seed=request["seed"]; output=Path(request["output"])
    generator=torch.Generator(device="cpu").manual_seed(seed)
    if kind=="image":
        from diffusers import StableDiffusionPipeline
        pipeline=StableDiffusionPipeline.from_pretrained(str(model),**options).to(device)
        result=pipeline(prompt,num_inference_steps=16,width=512,height=512,generator=generator)
        if result.nsfw_content_detected and any(result.nsfw_content_detected): raise ValueError("generation_safety_rejected")
        image=result.images[0];image.save(output,format="PNG")
        from PIL import Image
        with Image.open(output) as im: im.verify()
        mime="image/png"
    else:
        from diffusers import TextToVideoSDPipeline
        from diffusers.utils import export_to_video
        pipeline=TextToVideoSDPipeline.from_pretrained(str(model),**options).to(device)
        result=pipeline(prompt,num_frames=8,height=256,width=256,num_inference_steps=16,generator=generator)
        export_to_video(result.frames[0],str(output),fps=4)
        # A real decoder must read the generated video before accepting the artifact.
        import imageio.v3 as iio
        frames=list(iio.imiter(output,plugin="FFMPEG"))
        if len(frames)!=8 or any(f.shape[:2]!=(256,256) for f in frames): raise ValueError("video_decode")
        mime="video/mp4"
    length=output.stat().st_size
    if not 1<=length<=4*1024*1024: raise ValueError("artifact_size")
    print(json.dumps({"mime":mime,"bytes":length,"sha256":hashlib.sha256(output.read_bytes()).hexdigest(),"elapsedMs":(time.monotonic()-started)*1000,"device":device,"seed":seed}))
if __name__=="__main__":
    try: main()
    except Exception: sys.exit("Local media generation failed; check private model, dependencies and hardware.")
