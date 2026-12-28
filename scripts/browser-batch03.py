"""Actual browser UI source, file analysis, and Nomic integration on a local model host.
Does not fake capture, provider output or hardware. Requires configured installed local peers."""
import os, subprocess, tempfile, secrets
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
if os.getenv('TITAN_MAC_LOCAL_CONFIRM')!='YES_LOCAL_PEERS_ONLY':
    raise SystemExit('Explicitly authorize locally installed model peers only.')
root=Path(__file__).resolve().parents[1]
out=root/'evidence'/'v3-batch03'
out.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    env={**os.environ,'TITAN_DB':str(Path(tmp)/'titan.sqlite'),'TITAN_KEY':secrets.token_hex(32),'TITAN_TENANT':'browser-fixture','TITAN_USERNAME':'manager','TITAN_PASSWORD':secrets.token_hex(16),'TITAN_HOST':'127.0.0.1','TITAN_INLINE_WORKER':'1','PORT':'0','TITAN_GEMINI_EXTERNAL_AUTHORIZED':'NO','TITAN_OLLAMA_LOCAL_ONLY':'YES'}
    for k,v in {'TITAN_OLLAMA_URL':'http://127.0.0.1:11434','TITAN_OLLAMA_MODEL':'qwen2.5:3b','TITAN_OLLAMA_VISION_MODEL':'moondream:latest','TITAN_OLLAMA_EMBED_MODEL':'nomic-embed-text:latest'}.items():
        env.setdefault(k,v)
    subprocess.run(['node','scripts/bootstrap.mjs'],cwd=root,env=env,check=True,capture_output=True)
    server=subprocess.Popen(['node','src/server.mjs'],cwd=root,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    try:
        port=int(server.stdout.readline().strip().split()[-1])
        with sync_playwright() as p:
            browser=p.chromium.launch(headless=True,**({'executable_path':os.environ['TITAN_CHROMIUM']} if os.getenv('TITAN_CHROMIUM') else {}))
            page=browser.new_page(viewport={'width':1440,'height':900});errors=[]
            page.on('pageerror',lambda error:errors.append(str(error)))
            page.goto(f'http://127.0.0.1:{port}')
            for field,value in [('tenant','browser-fixture'),('username','manager'),('password',env['TITAN_PASSWORD'])]:
                page.locator(f'#login-form [name={field}]').fill(value)
            page.get_by_role('button',name='Sign in',exact=True).click()
            page.get_by_role('heading',name='Global Command Center').wait_for()
            nav=page.locator('#navigation')
            nav.get_by_role('button',name='Live Multimodal Intelligence').click()
            page.locator('#live-file').set_input_files(root/'datasets/multimodal-demo/shapes.png')
            expect(page.locator('#live-media-state')).to_contain_text('Image selected')
            page.locator('#vision-run').click()
            expect(page.locator('#live-media-state')).to_contain_text('explicitly authorize')
            page.locator('#vision-consent').check()
            page.locator('#vision-run').click()
            expect(page.locator('#vision-result')).to_contain_text('Analysis of captured frame',timeout=60000)
            for width,height in [(1440,900),(820,1000),(390,844)]:
                page.set_viewport_size({'width':width,'height':height});page.wait_for_timeout(300)
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),f'horizontal overflow {width}'
                page.screenshot(path=str(out/f'live-{width}.png'),full_page=True)
            page.set_viewport_size({'width':1440,'height':900})
            nav.get_by_role('button',name='Knowledge Intelligence',exact=False).click()
            for title,text in [('Automotive','vehicle engine repair mechanic'),('Garden','flower soil gardening plants')]:
                for field,value in [('title',title),('source','Synthetic browser fixture'),('license','CC0'),('text',text)]:
                    page.locator(f'#knowledge-ingest [name={field}]').fill(value)
                page.locator('#knowledge-ingest [name=authorized]').check()
                page.get_by_role('button',name='Ingest document').click()
                expect(page.locator('#status')).to_have_text('Ready')
            nav.get_by_role('button',name='Semantic Research Studio').click()
            page.locator('#nomic-index-consent').check();page.locator('#nomic-build').click()
            expect(page.locator('#nomic-build-result')).to_contain_text('Index committed',timeout=60000)
            expect(page.locator('#status')).to_have_text('Ready')
            page.locator('#nomic-query').fill('vehicle mechanic');page.locator('#nomic-search-consent').check();page.locator('#nomic-search').click()
            expect(page.locator('#nomic-results')).to_contain_text('Automotive',timeout=60000)
            page.screenshot(path=str(out/'nomic-1440.png'),full_page=True)
            assert not errors,errors
            print('Actual local vision and Nomic browser workflow passed. Camera/screen/microphone require separate manual hardware permission checks.')
            browser.close()
    finally:
        server.terminate();server.wait(timeout=10)
