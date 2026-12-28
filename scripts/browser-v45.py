"""Real Chromium acceptance of V4.5 model lifecycle and measured operations. Disposable SQLite only."""
import os, subprocess, tempfile, secrets, json
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
out=root/'evidence/v45'
out.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    env={**os.environ,'TITAN_DB_BACKEND':'sqlite','TITAN_DB':str(Path(tmp)/'titan.sqlite'),'TITAN_KEY':secrets.token_hex(32),'TITAN_TENANT':'browser-fixture','TITAN_USERNAME':'manager','TITAN_PASSWORD':secrets.token_hex(16),'TITAN_HOST':'127.0.0.1','TITAN_INLINE_WORKER':'1','TITAN_REQUIRE_MFA':'0','NODE_ENV':'test','PORT':'0','TITAN_OLLAMA_URL':'','TITAN_GEMINI_EXTERNAL_AUTHORIZED':'NO'}
    subprocess.run(['node','scripts/bootstrap.mjs'],cwd=root,env=env,check=True,capture_output=True)
    server=subprocess.Popen(['node','src/server.mjs'],cwd=root,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    try:
        port=int(server.stdout.readline().strip().split()[-1])
        with sync_playwright() as p:
            browser=p.chromium.launch(headless=True,**({'executable_path':os.environ['TITAN_CHROMIUM']} if os.getenv('TITAN_CHROMIUM') else {}))
            page=browser.new_page(viewport={'width':1440,'height':900})
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto(f'http://127.0.0.1:{port}')
            for field,value in [('tenant','browser-fixture'),('username','manager'),('password',env['TITAN_PASSWORD'])]:
                page.locator(f'#login-form [name={field}]').fill(value)
            page.get_by_role('button',name='Sign in',exact=True).click()
            nav=page.locator('#navigation')
            expect(page.get_by_role('heading',name='Global Command Center')).to_be_visible()
            nav.get_by_role('button',name='Cognitive Reasoning Laboratory').click()
            page.locator('#research-op').select_option('TITAN-0323')
            page.get_by_role('button',name='Run calculation',exact=True).click()
            expect(page.locator('#research-output')).to_contain_text('Holdout accuracy')
            page.once('dialog',lambda d:d.accept('V45 browser model'))
            page.get_by_role('button',name='Queue model for registry',exact=True).click()
            expect(page.get_by_role('heading',name='Model Training Laboratory')).to_be_visible()
            expect(page.locator('#training-jobs')).to_contain_text('completed',timeout=30000)
            nav.get_by_role('button',name='Neural Architect').click()
            page.locator('#models .record').filter(has_text='V45 browser model').get_by_role('button',name='Open').click()
            expect(page.locator('#model-detail')).to_contain_text('draft')
            page.locator('[data-op=review]').click()
            expect(page.locator('#model-detail')).to_contain_text('reviewed')
            page.locator('[data-op=publish]').click()
            expect(page.locator('#model-detail')).to_contain_text('published')
            expect(page.locator('#quantized')).to_be_disabled()
            page.locator('#features').fill('[2,1]')
            page.locator('[data-op=predict]').click()
            expect(page.locator('#prediction')).to_contain_text('Predicted class')
            expect(page.locator('#prediction')).to_contain_text('Observed latency')
            expect(page.locator('#status')).to_have_text('Ready')
            page.once('dialog',lambda d:d.accept())
            with page.expect_download() as download:
                page.locator('#download').click()
            portable=json.loads(Path(download.value.path()).read_text())
            assert portable['artifact']['format']=='titan.automl.model.v1' and len(portable['artifactSha256'])==64
            nav.get_by_role('button',name='Cloud & DevOps Center').click()
            expect(page.locator('#operations-output')).to_contain_text('Measured latency histogram')
            expect(page.locator('#operations-output')).to_contain_text('query passed')
            for width,height in [(1440,900),(820,1000),(390,844)]:
                page.set_viewport_size({'width':width,'height':height})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),f'overflow {width}'
                page.screenshot(path=str(out/f'operations-{width}.png'),full_page=True)
            assert not errors,errors
            browser.close()
            print('PASS: original AutoML queued training, review, publication, pinned inference, portable export and measured DevOps center across three viewports.')
    finally:
        server.terminate()
        server.wait(timeout=10)
