"""Real Chromium integration against a controlled local HTTP fixture.
Uses Chromium synthetic camera/audio only; does not measure physical devices or model quality.
"""
import json, os, secrets, subprocess, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root=Path(__file__).resolve().parents[1]
media_fixture=os.getenv('TITAN_BROWSER_MEDIA_FIXTURE')=='YES_BROWSER_GENERATED_TRACKS'
media_scope='Chromium generated canvas/WebAudio tracks; not device permission or physical hardware acceptance' if media_fixture else 'Chromium virtual devices; not physical hardware acceptance'
calls=[]
models={'qwen2.5:3b':'1'*64,'moondream:latest':'2'*64}
class Peer(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def send_json(self, data):
        self.send_response(200);self.send_header('Content-Type','application/json');self.end_headers()
        try:self.wfile.write(json.dumps(data).encode())
        except (BrokenPipeError,ConnectionResetError):pass
    def do_GET(self):
        if self.path=='/api/tags':self.send_json({'models':[{'name':k,'digest':v} for k,v in models.items()]})
        else:self.send_error(404)
    def do_POST(self):
        data=self.rfile.read(int(self.headers['Content-Length']))
        if self.path=='/v1/audio/transcriptions':
            assert b'RIFF' in data;calls.append(('speech',None))
            self.send_json({'text':'What is in the current view?'});return
        if self.path!='/api/generate':self.send_error(404);return
        body=json.loads(data);calls.append(('vision' if body.get('images') else 'text',body))
        if 'late reply' in body['prompt']:time.sleep(1.5)
        self.send_json({'model':body['model'],'done':True,'eval_count':9,'response':'Controlled fixture response.'})
peer=ThreadingHTTPServer(('127.0.0.1',0),Peer);threading.Thread(target=peer.serve_forever,daemon=True).start()
url='http://127.0.0.1:'+str(peer.server_port)
try:
    with tempfile.TemporaryDirectory() as tmp:
        env={**{k:v for k,v in os.environ.items() if not k.startswith('TITAN_')},'TITAN_PYTHON':os.environ.get('TITAN_PYTHON','python3'),'TITAN_DB_BACKEND':'sqlite','NODE_ENV':'test','TITAN_REQUIRE_MFA':'0','TITAN_DB':str(Path(tmp)/'fixture.sqlite'),'TITAN_KEY':secrets.token_hex(32),'TITAN_TENANT':'browser-fixture','TITAN_USERNAME':'manager','TITAN_PASSWORD':secrets.token_hex(16),'PORT':'0','TITAN_HOST':'127.0.0.1','TITAN_INLINE_WORKER':'1','TITAN_OLLAMA_URL':url,'TITAN_OLLAMA_LOCAL_ONLY':'YES','TITAN_OLLAMA_MODEL':'qwen2.5:3b','TITAN_OLLAMA_VISION_MODEL':'moondream:latest','TITAN_ASR_URL':url,'TITAN_ASR_MODEL':'fixture-speech','TITAN_ASR_LOCAL_ONLY':'YES','TITAN_GEMINI_EXTERNAL_AUTHORIZED':'NO'}
        if os.getenv('TITAN_TTS_ESPEAK_ENTRY'):
            env['TITAN_TTS_ENABLE']='YES_LOCAL_ESPEAK';env['TITAN_TTS_ESPEAK_ENTRY']=os.environ['TITAN_TTS_ESPEAK_ENTRY']
        subprocess.run(['node','scripts/bootstrap.mjs'],cwd=root,env=env,check=True,capture_output=True)
        server=subprocess.Popen(['node','src/server.mjs'],cwd=root,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
        try:
            port=int(server.stdout.readline().strip().split()[-1])
            with sync_playwright() as p:
                browser=p.chromium.launch(headless=True,args=['--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required','--no-sandbox'],**({'executable_path':os.environ['TITAN_CHROMIUM']} if os.getenv('TITAN_CHROMIUM') else {}))
                ctx=browser.new_context(viewport={'width':1440,'height':900},permissions=['camera','microphone'])
                ctx.add_init_script("window.titanTracks=[];const real=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async c=>{const s=await real(c);window.titanTracks.push(...s.getTracks());return s}")
                if media_fixture:
                    # Real canvas/audio MediaStreamTracks in headless Chromium builds without WebRTC devices.
                    # Permission and device behaviors are explicitly separated from native capture.
                    ctx.add_init_script("""window.titanFixtureEnabled=false;window.titanTrackConstraints=[];
                    const nativeGet=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
                    navigator.mediaDevices.getUserMedia=async options=>{
                      if(!window.titanFixtureEnabled)return nativeGet(options);
                      const tracks=[];
                      if(options.video){const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;
                        const c=canvas.getContext('2d');let i=0;const draw=()=>{c.fillStyle='#055f70';c.fillRect(0,0,320,240);c.fillStyle='#fff';c.fillRect(20+i++%120,60,100,100)};draw();
                        const stream=canvas.captureStream(15);setInterval(draw,66);tracks.push(...stream.getVideoTracks());}
                      if(options.audio){const ac=new AudioContext(),dest=ac.createMediaStreamDestination(),osc=ac.createOscillator();osc.frequency.value=440;osc.connect(dest);osc.start();await ac.resume();tracks.push(...dest.stream.getAudioTracks());}
                      window.titanTrackConstraints.push(options);window.titanTracks.push(...tracks);return new MediaStream(tracks);
                    };""")
                if os.getenv('TITAN_TTS_ESPEAK_ENTRY'):
                    ctx.add_init_script("window.titanAudio=[];const OriginalAudio=window.Audio;window.Audio=function(...args){const a=new OriginalAudio(...args);window.titanAudio.push(a);return a}")
                page=ctx.new_page();errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
                page.goto(f'http://127.0.0.1:{port}')
                for field,value in [('tenant','browser-fixture'),('username','manager'),('password',env['TITAN_PASSWORD'])]:page.locator(f'#login-form [name={field}]').fill(value)
                page.get_by_role('button',name='Sign in',exact=True).click()
                page.get_by_role('heading',name='Global Command Center').wait_for()
                nav=page.locator('#navigation')
                api=ctx.request;address=f'http://127.0.0.1:{port}/api/'
                auth={'Authorization':'Bearer '+api.post(address+'login',data={'tenant':'browser-fixture','username':'manager','password':env['TITAN_PASSWORD']}).json()['token']}
                cfg=api.get(address+'fixture?kind=dense',headers=auth).json()
                q=api.post(address+'models',headers=auth,data={'name':'Closeout mission model','input':cfg})
                assert q.status==202
                model=q.json()['modelId'];job=q.json()['jobId']
                for i in range(120):
                    status=api.get(address+'jobs/'+job,headers=auth).json()['status']
                    if status=='completed':break
                    assert status in ('queued','running')
                    time.sleep(.25)
                assert status=='completed'
                assert api.post(address+'models/'+model+'/review',headers=auth,data={}).ok
                assert api.post(address+'models/'+model+'/publish',headers=auth,data={}).ok
                import uuid
                mission=api.post(address+'models/'+model+'/mission',headers=auth,data={'features':[2,.1],'requestId':str(uuid.uuid4())})
                assert mission.status==202
                missionid=mission.json()['jobId']
                nav.get_by_role('button',name='Agent Operations Center').click()
                page.locator('#mission-only').check();page.locator('#mission-refresh').click()
                item=page.locator('#jobs .record').filter(has_text=missionid[:8])
                expect(item).to_be_visible();item.get_by_role('button',name='Open').click()
                expect(page.locator('#job-detail')).to_contain_text('mission · completed',timeout=20000)
                with page.expect_download() as dl: page.locator('#job-detail').get_by_role('button',name='Export execution receipt').click()
                receipt=json.loads(Path(dl.value.path()).read_text());assert receipt['id']==missionid and receipt['status']=='completed' and receipt['steps']
                print(json.dumps({'capabilityId':'TITAN-0100','jobStatus':receipt['status'],'persistedSteps':len(receipt['steps']),'receiptDownloaded':True}))
                nav.get_by_role('button',name='Live Multimodal Intelligence').click()
                page.locator('#turn-mode').select_option('vision')
                expect(page.locator('#chat-run')).to_be_enabled()
                page.locator('#live-file').set_input_files(root/'datasets/multimodal-demo/shapes.png')
                expect(page.locator('#live-media-state')).to_contain_text('Image selected')
                page.locator('#voice-text').fill('What shapes are visible?')
                page.locator('#chat-run').click()
                expect(page.locator('#voice-state')).to_contain_text('explicitly authorize')
                assert not calls
                page.locator('#chat-consent').check();page.locator('#chat-run').click()
                expect(page.locator('#chat-results')).to_contain_text('Visual turn',timeout=15000)
                assert calls[-1][0]=='vision' and calls[-1][1]['prompt']=='What shapes are visible?'
                assert calls[-1][1]['images']
                page.locator('#turn-mode').select_option('text')
                page.locator('#voice-text').fill('What did we just discuss?')
                page.locator('#chat-consent').check();page.locator('#chat-run').click()
                expect(page.locator('#chat-results article')).to_have_count(2)
                assert calls[-1][0]=='text' and 'previous captured frame, not current vision' in calls[-1][1]['prompt']
                print(json.dumps({'capabilityId':'TITAN-0148','actualRequestContainsBoundedPriorContext':True,'scope':'Provider transport fixture'}))
                if os.getenv('TITAN_TTS_ESPEAK_ENTRY'):
                    assert page.evaluate("!window.speechSynthesis || !speechSynthesis.getVoices().some(v=>v.localService)"),'Use a browser without native local voices for optional eSpeak playback acceptance'
                    page.locator('#voice-speak').click()
                    expect(page.locator('#voice-synthesis-status')).to_contain_text('Local eSpeak NG voice playing.',timeout=15000)
                    assert page.evaluate('window.titanAudio.length===1 && !window.titanAudio[0].paused && window.titanAudio[0].duration>0')
                    print(json.dumps({'capabilityId':'TITAN-0145','actualSpeechWaveDecodedAndPlaying':True,'scope':'Real offline eSpeak NG engine and Chromium audio playback; no physical speaker audition'}))
                    page.locator('#voice-interrupt').click()
                    assert page.evaluate('window.titanAudio[0].paused')
                    expect(page.locator('#voice-synthesis-status')).to_contain_text('Playback stopped.')
                    expect(page.locator('#voice-interrupt')).to_be_disabled()
                    print(json.dumps({'capabilityId':'TITAN-0146','playingAudioPaused':True,'controlDisabled':True,'scope':'Actual Chromium HTML audio playback interruption; physical speaker untested'}))
                page.locator('#voice-text').fill('late reply')
                page.locator('#chat-consent').check();page.locator('#chat-run').click()
                expect(page.locator('#voice-state')).to_contain_text('Processing')
                page.locator('#voice-clear').click()
                page.wait_for_timeout(1800)
                expect(page.locator('#chat-results article')).to_have_count(0)
                cdp=ctx.new_cdp_session(page)
                origin=f'http://127.0.0.1:{port}'
                context_id=cdp.send('Target.getTargetInfo')['targetInfo']['browserContextId']
                for perm,button,state,cid in [('camera','#live-camera','#live-media-state','0137'),('microphone','#voice-start','#voice-state','0136')]:
                    cdp.send('Browser.setPermission',{'permission':{'name':perm},'setting':'denied','origin':origin,'browserContextId':context_id})
                    assert page.evaluate('(name)=>navigator.permissions.query({name}).then(p=>p.state)',perm)=='denied'
                    if perm=='microphone':page.locator('#voice-consent').check()
                    page.locator(button).click()
                    expect(page.locator(state)).to_contain_text('unavailable',timeout=15000)
                    cdp.send('Browser.setPermission',{'permission':{'name':perm},'setting':'granted','origin':origin,'browserContextId':context_id})
                    assert page.evaluate('(name)=>navigator.permissions.query({name}).then(p=>p.state)',perm)=='granted'
                    print(json.dumps({'capabilityId':'TITAN-'+cid,'browserPermissionDenied':True,'browserPermissionGranted':True,'unavailableHandled':True,'scope':media_scope}))
                if media_fixture:page.evaluate('window.titanFixtureEnabled=true')
                page.locator('#live-camera').click()
                expect(page.locator('#live-media-state')).to_contain_text('Camera preview active',timeout=15000)
                page.wait_for_function("document.getElementById('live-video').videoWidth>0")
                page.locator('#voice-consent').check();page.locator('#voice-start').click()
                expect(page.locator('#voice-state')).to_contain_text('Listening',timeout=30000)
                assert page.evaluate("window.titanTracks.some(t=>t.kind==='audio'&&t.readyState==='live')")
                print(json.dumps({'capabilityId':'TITAN-0138','audioTrackLive':True,'scope':media_scope}))
                if media_fixture:
                    assert page.evaluate("window.titanTrackConstraints.some(c=>c.audio && c.audio.echoCancellation===true)")
                page.wait_for_timeout(800)
                page.locator('#voice-stop').click()
                assert page.evaluate("window.titanTracks.filter(t=>t.kind==='audio').every(t=>t.readyState==='ended')")
                print(json.dumps({'capabilityId':'TITAN-0139','audioTracksEnded':True,'scope':media_scope}))
                expect(page.locator('#voice-text')).to_have_value('What is in the current view?',timeout=15000)
                page.locator('#voice-echo').uncheck()
                page.locator('#voice-consent').check();page.locator('#voice-start').click()
                expect(page.locator('#voice-state')).to_contain_text('Listening',timeout=30000)
                if media_fixture:
                    assert page.evaluate("window.titanTrackConstraints.some(c=>c.audio && c.audio.echoCancellation===false)")
                    print(json.dumps({'capabilityId':'TITAN-0147','echoConstraintTrueAndFalse':True,'scope':'Browser actual UI constraint forwarding only; not physical echo suppression'}))
                else:
                    expect(page.locator('#voice-device-status')).to_contain_text('echo cancellation: disabled')
                    print(json.dumps({'capabilityId':'TITAN-0147','reportedDisabled':True,'scope':media_scope}))
                page.wait_for_timeout(800);page.locator('#voice-stop').click()
                expect(page.locator('#voice-text')).to_have_value('What is in the current view?',timeout=15000)
                page.locator('#turn-mode').select_option('vision');page.locator('#chat-consent').check();page.locator('#chat-run').click()
                expect(page.locator('#chat-results')).to_contain_text('Visual turn',timeout=15000)
                assert calls[-1][0]=='vision' and calls[-1][1]['prompt']=='What is in the current view?'
                assert calls[-1][1]['images']
                print(json.dumps({'capabilityId':'TITAN-0152','currentFrameSent':True,'scope':media_scope+'; provider transport fixture only'}))
                page.locator('#voice-recover').click()
                expect(page.locator('#voice-state')).to_contain_text('Audio session reset')
                expect(page.locator('#chat-results article')).to_have_count(1)
                expect(page.locator('#voice-consent')).not_to_be_checked()
                print(json.dumps({'capabilityId':'TITAN-0150','resetRetainsTurns':True,'freshConsentRequired':True}))
                page.locator('#voice-clear').click()
                page.locator('#voice-consent').check()
                page.locator('#voice-direct-turn').check()
                page.locator('#voice-start').click()
                expect(page.locator('#voice-state')).to_contain_text('Listening',timeout=30000)
                page.wait_for_timeout(800)
                page.locator('#voice-stop').click()
                expect(page.locator('#chat-results')).to_contain_text('Visual turn',timeout=15000)
                assert calls[-1][0]=='vision'
                expect(page.locator('#voice-direct-turn')).not_to_be_checked()
                for width,height in [(1440,900),(820,1000),(390,844)]:
                    page.set_viewport_size({'width':width,'height':height});page.wait_for_timeout(200)
                    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),f'overflow at {width}'
                    out=root/'evidence/priority-closeout/browser';out.mkdir(parents=True,exist_ok=True)
                    page.screenshot(path=str(out/f'closeout-live-{width}.png'),full_page=True)
                page.set_viewport_size({'width':1440,'height':900})
                nav.get_by_role('button',name='Global Command Center').click()
                assert page.locator('#live-video').evaluate('(v)=>v.srcObject===null')
                expect(page.locator('#chat-results article')).to_have_count(0)
                assert not errors,errors
                print('MEDIA SCOPE: '+media_scope)
                print('PASS: explicit one-turn direct speech-to-vision with consent reset; real Chromium file/vision turn, text follow-up, clear cancellation, simulated microphone-to-camera turn, three viewports and media teardown. Controlled provider responses; no hardware/model accuracy claim.')
                browser.close()
        finally:
            server.terminate();server.wait(timeout=15)
finally:
    peer.shutdown();peer.server_close()
