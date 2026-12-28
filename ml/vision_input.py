"""Decode bounded JPEG/PNG and re-encode without source metadata."""
import base64, io, json, sys
from PIL import Image, ImageOps
Image.MAX_IMAGE_PIXELS=1048576
try:
    raw=sys.stdin.buffer.read(524289)
    if not raw or len(raw)>524288: raise ValueError("size")
    with Image.open(io.BytesIO(raw)) as im:
        if im.format not in ("JPEG","PNG") or getattr(im,"n_frames",1)!=1 or not (1<=im.width<=1024 and 1<=im.height<=1024): raise ValueError("format or dimensions")
        im.load()
        clean=ImageOps.exif_transpose(im).convert("RGB")
        out=io.BytesIO()
        clean.save(out,format="JPEG",quality=82,optimize=True)
        print(json.dumps({"width":clean.width,"height":clean.height,"image":base64.b64encode(out.getvalue()).decode("ascii")}))
except Exception:
    sys.exit(2)
