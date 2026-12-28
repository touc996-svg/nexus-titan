"""Actual Chromium governed CPU queue, generated report and delegation controls. Synthetic isolated data only."""
import os, subprocess, tempfile, secrets, json, time, hmac, hashlib, base64, struct
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
def code(step):
    secret=base64.b32decode('JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP')
    digest=hmac.new(secret,struct.pack('>Q',step),hashlib.sha1).digest()
    offset=digest[-1]&15
    return f'{(struct.unpack(">I",digest[offset:offset+4])[0]&0x7fffffff)%1000000:06d}'
root=Path(__file__).resolve().parents[1]
out=root/'evidence/priority-final/browser'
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

            nav.get_by_role('button',name='Cloud & DevOps Center').click()
            page.locator('#compute-fixture').click()
            expect(page.locator('#compute-admission-output')).to_contain_text('Synthetic dense configuration loaded')
            page.locator('#compute-estimate').click()
            expect(page.locator('#compute-admission-output')).to_contain_text('Work units')
            page.locator('#compute-consent').check()
            page.locator('#compute-submit').click()
            expect(page.locator('#compute-admission-output')).to_contain_text('Queued job')
            for width,height in [(1440,900),(820,1000),(390,844)]:
                page.set_viewport_size({'width':width,'height':height})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),f'overflow {width}'
                page.screenshot(path=str(out/f'compute-{width}.png'),full_page=True)
            page.set_viewport_size({'width':1440,'height':900})
            nav.get_by_role('button',name='Model Evaluation Center').click()
            expect(page.locator('#report-model option')).not_to_have_count(1)
            page.locator('#report-model').select_option(index=1)
            page.locator('#report-confirm').check()
            page.locator('#report-create').click()
            expect(page.locator('#report-output')).to_contain_text('SHA-256')
            with page.expect_download() as dl:
                page.locator('#report-download').click()
            assert dl.value.suggested_filename=='titan-measured-report.png'
            page.locator('#report-delete').click()
            expect(page.locator('#report-output')).to_contain_text('Live report deleted')
            nav.get_by_role('button',name='Agent Workflow Studio').click()
            page.locator('#agent-decompose').click()
            expect(page.locator('#agent-delegations-output')).to_contain_text('Draft prepared')
            assert 'scenario1' in page.locator('#agent-config').input_value()
            assert not errors,errors
            browser.close()
            print('PASS: actual Chromium budgeted CPU workload, report download and deletion, scenario decomposition and responsive layout.')
    finally:
        server.terminate()
        server.wait(timeout=30)
