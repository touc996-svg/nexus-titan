"""Actual Chromium priority selection and batch inference. Synthetic isolated data only."""
import os, subprocess, tempfile, secrets, json, time, hmac, hashlib, base64, struct
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
def code(step):
    secret=base64.b32decode('JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP')
    digest=hmac.new(secret,struct.pack('>Q',step),hashlib.sha1).digest()
    offset=digest[-1]&15
    return f'{(struct.unpack(">I",digest[offset:offset+4])[0]&0x7fffffff)%1000000:06d}'
root=Path(__file__).resolve().parents[1]
out=root/'evidence/priority-350/browser'
out.mkdir(parents=True,exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    env={**os.environ,'TITAN_DB_BACKEND':'sqlite','TITAN_DB':str(Path(tmp)/'titan.sqlite'),'TITAN_KEY':secrets.token_hex(32),'TITAN_PASSWORD':secrets.token_hex(16),'TITAN_HOST':'127.0.0.1','TITAN_INLINE_WORKER':'1','TITAN_REQUIRE_MFA':'1','NODE_ENV':'test','PORT':'0','TITAN_OLLAMA_URL':'','TITAN_GEMINI_EXTERNAL_AUTHORIZED':'NO','TITAN_OTLP_HTTP':''}
    codes=json.loads(subprocess.check_output(['node','scripts/seed-browser-v5.mjs'],cwd=root,env=env,text=True))
    server=subprocess.Popen(['node','src/server.mjs'],cwd=root,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    try:
        port=int(server.stdout.readline().strip().split()[-1])
        with sync_playwright() as p:
            browser=p.chromium.launch(headless=True,**({'executable_path':os.environ['TITAN_CHROMIUM']} if os.getenv('TITAN_CHROMIUM') else {}))
            page=browser.new_page(viewport={'width':1440,'height':900})
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.on('dialog',lambda d:d.accept())
            page.goto(f'http://127.0.0.1:{port}')
            for field,value in [('tenant','browser-fixture'),('username','manager'),('password',env['TITAN_PASSWORD']),('totp',code(int(time.time()//30)-1))]:
                page.locator(f'#login-form [name={field}]').fill(value)
            page.get_by_role('button',name='Sign in',exact=True).click()
            nav=page.locator('#navigation')
            expect(page.get_by_role('heading',name='Global Command Center')).to_be_visible()

            nav.get_by_role('button',name='MLOps Command Center').click()
            expect(page.locator('#priority-batch-model option')).to_have_count(3)
            page.locator('#priority-batch-model').select_option(index=1)
            page.locator('#priority-batch-input').fill('2.2,0.1\n-2.2,0.1')
            page.locator('#priority-batch-confirm').check()
            page.get_by_role('button',name='Queue batch').click()
            expect(page.locator('#priority-batches')).to_contain_text(' / 2 processed')
            for _ in range(30):
                if 'completed' in page.locator('#priority-batches').inner_text():break
                page.wait_for_timeout(500)
                page.locator('#priority-batch-refresh').click()
                expect(page.locator('#status')).to_have_text('Ready')
            expect(page.locator('#priority-batches')).to_contain_text('2 / 2 processed')
            page.get_by_role('button',name='Inspect results').click()
            expect(page.locator('#priority-batches')).to_contain_text('Class 1')
            expect(page.locator('#priority-batches')).to_contain_text('Class 0')
            for width,height in [(1440,900),(820,1000),(390,844)]:
                page.set_viewport_size({'width':width,'height':height})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),f'overflow {width}'
                page.screenshot(path=str(out/f'batch-{width}.png'),full_page=True)
            page.set_viewport_size({'width':1440,'height':900})
            nav.get_by_role('button',name='Cloud & DevOps Center').click()
            expect(page.locator('#priority-ops-output')).to_contain_text('Encoded tenant storage')
            page.locator('#priority-slo-check').click()
            expect(page.locator('#priority-ops-output')).to_contain_text('No breach detected.')
            nav.get_by_role('button',name='Capability Directory').click()
            expect(page.locator('#registry-summary')).to_contain_text('350 matches')
            page.locator('#scope-filter').select_option('backlog')
            expect(page.locator('#registry-summary')).to_contain_text('650 matches')
            page.locator('#scope-filter').select_option('')
            expect(page.locator('#registry-summary')).to_contain_text('1000 matches')
            assert not errors,errors
            browser.close()
            print('PASS: actual Chromium batch inference, observed operational controls and 350/650 capability filtering.')
    finally:
        server.terminate()
        server.wait(timeout=30)
