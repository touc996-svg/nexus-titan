"""Local stateful Vosk speech adapter. Requires operator-installed vosk and a licensed model.
Never downloads models; never listens outside loopback. No audio/transcript retention."""
import os, json, time, base64, uuid, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

def serve(model, name, port, factory=None):
    if factory is None:
        import vosk
        factory=lambda:vosk.KaldiRecognizer(model,16000)
    sessions, lock = {}, threading.Lock()
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_): pass
        def send_json(self, code, data):
            body=json.dumps(data, allow_nan=False).encode()
            self.send_response(code)
            self.send_header("Content-Type","application/json")
            self.send_header("Cache-Control","no-store")
            self.send_header("Content-Length",str(len(body)))
            self.end_headers()
            try: self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError): pass
        def do_POST(self):
            self.connection.settimeout(6)
            try:
                if self.client_address[0]!="127.0.0.1" or self.headers.get("Origin") or self.headers.get("Sec-Fetch-Site"):
                    return self.send_json(403,{"error":"local_process_only"})
                n=int(self.headers.get("Content-Length","0"))
                if n<1 or n>45000 or self.headers.get("Content-Type")!="application/json":
                    return self.send_json(400,{"error":"invalid_body"})
                body=json.loads(self.rfile.read(n))
                sid=body["id"]
                if str(uuid.UUID(sid))!=sid: raise ValueError("id")
                op=self.path.removeprefix("/v1/stream/")
                with lock:
                    now=time.monotonic()
                    for k in list(sessions):
                        if now-sessions[k]["created"]>45: sessions.pop(k)
                    if op=="cancel":
                        sessions.pop(sid,None); return self.send_json(200,{"cancelled":True})
                    if op=="start":
                        if len(sessions)>=4 or sid in sessions or body.get("model")!=name:
                            return self.send_json(409,{"error":"capacity_or_model"})
                        sessions[sid]={"recognizer":factory(),"parts":[],"seq":0,"bytes":0,"created":now}
                        return self.send_json(200,{"id":sid,"model":name})
                    r=sessions.get(sid)
                    if not r or type(body.get("sequence")) is not int or body["sequence"]!=r["seq"]:
                        return self.send_json(409,{"error":"stream_sequence"})
                    rec=r["recognizer"]; partial=""
                    if op=="chunk":
                        audio=base64.b64decode(body["audio"],validate=True)
                        if len(audio)<320 or len(audio)>32000 or len(audio)%2 or r["bytes"]+len(audio)>480000: raise ValueError("audio")
                        r["bytes"]+=len(audio)
                        if rec.AcceptWaveform(audio): r["parts"].append(json.loads(rec.Result()).get("text",""))
                        else: partial=json.loads(rec.PartialResult()).get("partial","")
                    elif op=="finish":
                        r["parts"].append(json.loads(rec.FinalResult()).get("text",""))
                        sessions.pop(sid)
                    else: return self.send_json(404,{"error":"operation"})
                    text=" ".join([*r["parts"],partial]).strip()
                    if len(text)>4000: sessions.pop(sid,None);raise ValueError("transcript")
                    result={"id":sid,"sequence":r["seq"],"text":text,"final":op=="finish"}
                    r["seq"]+=1
                    return self.send_json(200,result)
            except (ValueError,KeyError,TypeError,TimeoutError): self.send_json(400,{"error":"invalid_stream_request"})
            except Exception: self.send_json(502,{"error":"recognizer_failed"})
    ThreadingHTTPServer(("127.0.0.1",port),Handler).serve_forever()

if __name__=="__main__":
    mode=os.environ.get("TITAN_STREAM_ASR_ENABLE")
    if mode not in ("YES_LOCAL_VOSK","YES_LOCAL_COMMAND_ASR"): raise SystemExit("Explicit local recognition authorization required")
    location=Path(os.environ["TITAN_VOSK_MODEL"] if mode=="YES_LOCAL_VOSK" else os.environ["TITAN_COMMAND_ASR_MODEL"]).resolve(strict=True)
    name=os.environ["TITAN_STREAM_ASR_MODEL"]
    port=int(os.environ.get("TITAN_STREAM_ASR_PORT","11437"))
    if not 1024<=port<=65535: raise SystemExit("Invalid local model or port")
    if mode=="YES_LOCAL_COMMAND_ASR":
        from ml.command_asr import Model,Recognizer
        model=Model(location);serve(model,name,port,lambda:Recognizer(model))
    else:
        if not location.is_dir():raise SystemExit("Invalid Vosk model")
        import vosk
        vosk.SetLogLevel(-1)
        serve(vosk.Model(str(location)),name,port)
