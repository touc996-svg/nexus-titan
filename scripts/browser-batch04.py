"""Real browser verification of bounded research and planner controls; no provider simulation."""
import os, subprocess, tempfile, secrets
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
root = Path(__file__).resolve().parents[1]
out = root/'evidence/v3-batch04'
out.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    env = {**os.environ,'TITAN_DB':str(Path(tmp)/'titan.sqlite'),'TITAN_KEY':secrets.token_hex(32),'TITAN_TENANT':'browser-fixture','TITAN_USERNAME':'manager','TITAN_PASSWORD':secrets.token_hex(16),'TITAN_HOST':'127.0.0.1','TITAN_INLINE_WORKER':'1','PORT':'0','TITAN_OLLAMA_URL':'','TITAN_OLLAMA_MODEL':'','TITAN_GEMINI_EXTERNAL_AUTHORIZED':'NO'}
    env.pop('TITAN_DATABASE_URL',None)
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
            page.get_by_role('heading',name='Global Command Center').wait_for()
            nav=page.locator('#navigation')
            nav.get_by_role('button',name='Cognitive Reasoning Laboratory').click()
            page.locator('#research-op').select_option('TITAN-0118')
            page.get_by_role('button',name='Run calculation',exact=True).click()
            expect(page.locator('#research-output')).to_contain_text('Constraint satisfiability')
            expect(page.locator('#research-output')).to_contain_text('satisfiable')
            expect(page.locator('#research-output')).to_contain_text('true')
            expect(page.locator('#status')).to_have_text('Ready')
            page.locator('#research-op').select_option('TITAN-0552')
            page.get_by_role('button',name='Run calculation',exact=True).click()
            expect(page.locator('#research-output')).to_contain_text('Irregular sampling alignment')
            expect(page.locator('#research-chart')).to_be_visible()
            for width,height in [(1440,900),(820,1000),(390,844)]:
                page.set_viewport_size({'width':width,'height':height})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),f'overflow {width}'
                page.screenshot(path=str(out/f'research-{width}.png'),full_page=True)
            page.set_viewport_size({'width':1440,'height':900})
            nav.get_by_role('button',name='Agent Workflow Studio').click()
            page.get_by_text('Local model-assisted task ordering',exact=True).click()
            expect(page.locator('#agent-propose')).to_be_enabled()
            original=page.locator('#agent-config').input_value()
            page.locator('#agent-plan-consent').check()
            page.locator('#agent-propose').click()
            expect(page.locator('#agent-plan-result')).to_contain_text('Proposal unavailable')
            assert page.locator('#agent-config').input_value()==original
            assert not page.locator('#agent-plan-consent').is_checked()
            for width,height in [(1440,900),(820,1000),(390,844)]:
                page.set_viewport_size({'width':width,'height':height})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),f'overflow {width}'
                page.screenshot(path=str(out/f'planner-{width}.png'),full_page=True)
            assert not errors, errors
            browser.close()
            print('PASS: Chromium formal calculation, temporal chart, planner unavailable-provider guard, unchanged draft, responsive widths 1440/820/390; no model inference claimed.')
    finally:
        server.terminate()
        server.wait(timeout=10)
