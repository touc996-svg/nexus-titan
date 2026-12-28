"""Actual Chromium V5 consolidation workflows. Synthetic isolated data only; no mocked responses."""
import os, subprocess, tempfile, secrets, json, time, hmac, hashlib, base64, struct
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
def code(step):
    secret=base64.b32decode('JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP')
    digest=hmac.new(secret,struct.pack('>Q',step),hashlib.sha1).digest()
    offset=digest[-1]&15
    return f'{(struct.unpack(">I",digest[offset:offset+4])[0]&0x7fffffff)%1000000:06d}'
root=Path(__file__).resolve().parents[1]
out=root/'evidence/v5-final/browser'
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
            nav.get_by_role('button',name='Enterprise Access Control').click()
            page.locator('#v5-password').fill(env['TITAN_PASSWORD'])
            page.locator('#v5-totp').fill(code(int(time.time()//30)))
            page.get_by_role('button',name='Verify administrator').click()
            expect(page.locator('#v5-step-state')).to_contain_text('Verified until')
            nav.get_by_role('button',name='MLOps Command Center').click()
            expect(page.locator('#v5-champion option')).to_have_count(3)
            page.locator('#v5-champion').select_option(index=1)
            page.locator('#v5-challenger').select_option(index=2)
            page.locator('#v5-source').fill('Synthetic independent sign boundary')
            page.locator('#v5-license').fill('CC0 synthetic')
            page.locator('#v5-rows').fill('\n'.join(f'{(1 if i%2 else -1)*(2.1+i*.031)},0.17,{i%2}' for i in range(12)))
            page.locator('#v5-rights').check()
            page.get_by_role('button',name='Evaluate both models').click()
            expect(page.locator('#v5-evaluation-result')).to_contain_text('100.0%')
            page.locator('#v5-name').fill('Browser deployment')
            page.get_by_role('button',name='Submit for approval').click()
            expect(page.locator('#v5-approvals')).to_contain_text('pending')
            page.locator('#v5-approvals').get_by_role('button',name='approve',exact=True).click()
            expect(page.locator('#v5-approvals')).to_contain_text('approved')
            page.locator('#v5-deployment').select_option(index=1)
            expect(page.locator('#status')).to_have_text('Ready')
            page.locator('#v5-features').fill('2.2,0.1')
            page.get_by_role('button',name='Run governed inference').click()
            expect(page.locator('#v5-prediction')).to_contain_text('Predicted label')
            page.locator('#v5-label').select_option('1')
            page.get_by_role('button',name='Record label feedback').click()
            expect(page.locator('#v5-monitor-output')).to_contain_text('Feedback accuracy')
            page.locator('#v5-policy-form').locator('..').evaluate('(d)=>d.open=true')
            page.locator('#v5-policy-features').check()
            page.get_by_role('button',name='Arm safety policy').click()
            expect(page.locator('#v5-policy-output')).to_contain_text('armed')
            page.locator('#v5-policy-cancel').click()
            expect(page.locator('#v5-policy-output')).to_contain_text('cancelled')
            for width,height in [(1440,900),(820,1000),(390,844)]:
                page.set_viewport_size({'width':width,'height':height})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),f'overflow {width}'
                page.screenshot(path=str(out/f'mlops-{width}.png'),full_page=True)
            page.set_viewport_size({'width':1440,'height':900})
            nav.get_by_role('button',name='Agent Workflow Studio').click()
            page.locator('#agent-parallel-example').click()
            page.get_by_role('button',name='Create draft',exact=True).click()
            page.get_by_role('button',name='Approve & publish',exact=True).click()
            page.locator('#agent-run').click()
            for attempt in range(30):
                if 'bounded parallel pure-tool graph' in page.locator('#agent-run-detail').inner_text():break
                page.wait_for_timeout(400)
                page.locator('#agent-refresh').click()
                expect(page.locator('#status')).to_have_text('Ready')
            expect(page.locator('#agent-run-detail')).to_contain_text('bounded parallel pure-tool graph',timeout=2000)
            page.screenshot(path=str(out/'parallel-agents-1440.png'),full_page=True)
            nav.get_by_role('button',name='Agent Mission Control').click()
            page.locator('#v5-agent').select_option(label='Browser scheduled synthesis · v1')
            page.get_by_role('button',name='Approve & schedule').click()
            expect(page.locator('#v5-schedules')).to_contain_text('Browser scheduled synthesis')
            nav.get_by_role('button',name='Cloud & DevOps Center').click()
            expect(page.locator('#v5-ops-output')).to_contain_text('Authenticated HTTP responses')
            expect(page.locator('#v5-ops-output')).to_contain_text('Actual worker observations')
            page.screenshot(path=str(out/'observability-1440.png'),full_page=True)
            assert not errors,errors
            browser.close()
            print('PASS: real Chromium MLOps policy arm/cancel, parallel conditional agent run, preserved V5 workflow and three viewport widths.')
    finally:
        server.terminate()
        server.wait(timeout=30)
