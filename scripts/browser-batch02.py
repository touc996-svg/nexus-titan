"""Real Chromium: new semantic and agent workflows plus responsive screenshots.
Requires Playwright Chromium or an executable via TITAN_CHROMIUM. No fallback to mock tests."""
import os, subprocess, tempfile, secrets, time, json
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
out=root/'evidence'/'v3-batch02'
out.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    env={**os.environ,'TITAN_DB':str(Path(tmp)/'titan.sqlite'),'TITAN_KEY':secrets.token_hex(32),'TITAN_TENANT':'browser-fixture','TITAN_USERNAME':'manager','TITAN_PASSWORD':secrets.token_hex(16),'TITAN_HOST':'127.0.0.1','TITAN_INLINE_WORKER':'1','PORT':'0','TITAN_GEMINI_EXTERNAL_AUTHORIZED':'NO'}
    subprocess.run(['node','scripts/bootstrap.mjs'],cwd=root,env=env,check=True,capture_output=True)
    server=subprocess.Popen(['node','src/server.mjs'],cwd=root,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    try:
        port=int(server.stdout.readline().strip().split()[-1])
        with sync_playwright() as p:
            browser=p.chromium.launch(headless=True,**({'executable_path':os.environ['TITAN_CHROMIUM']} if os.getenv('TITAN_CHROMIUM') else {}))
            page=browser.new_page(viewport={'width':1440,'height':900})
            errors=[]
            page.on('pageerror',lambda error:errors.append(str(error)))
            page.on('dialog',lambda dialog:dialog.accept())
            page.goto(f'http://127.0.0.1:{port}')
            for field,value in [('tenant','browser-fixture'),('username','manager'),('password',env['TITAN_PASSWORD'])]:
                page.locator(f'#login-form [name={field}]').fill(value)
            page.get_by_role('button',name='Sign in',exact=True).click()
            page.get_by_role('heading',name='Global Command Center').wait_for()
            nav=page.locator('#navigation')
            nav.get_by_role('button',name='Knowledge Intelligence',exact=False).click()
            for title,text in [('automobile','automobile engine road vehicle driver wheel '),('car','car engine road vehicle driver wheel '),('garden','garden flower soil plant seed water ')]:
                for field,value in [('title',title),('source','Synthetic browser fixture'),('license','CC0'),('text',text*20)]:
                    page.locator(f'#knowledge-ingest [name={field}]').fill(value)
                page.locator('#knowledge-ingest [name=authorized]').check()
                page.get_by_role('button',name='Ingest document').click()
                expect(page.locator('#knowledge-list')).to_contain_text(title)
                expect(page.locator('#status')).to_have_text('Ready')
            nav.get_by_role('button',name='Semantic Research Studio').click()
            page.locator('#semantic-confirm').check()
            page.locator('#semantic-start').click()
            expect(page.locator('#semantic-training-result')).to_contain_text('Completed CPU training',timeout=30000)
            expect(page.locator('#status')).to_have_text('Ready')
            page.locator('#semantic-query').fill('automobile')
            page.locator('#semantic-search button[type=submit]').click()
            expect(page.locator('#semantic-results')).to_contain_text('Ranked documents')
            expect(page.locator('#semantic-results')).to_contain_text('Semantic')
            page.screenshot(path=str(out/'semantic-1440.png'),full_page=True)
            nav.get_by_role('button',name='Agent Workflow Studio').click()
            page.locator('#agent-create button[type=submit]').click()
            expect(page.locator('#agent-inspect')).to_contain_text('draft')
            page.get_by_role('button',name='Approve & publish').click()
            expect(page.locator('#agent-inspect')).to_contain_text('published')
            expect(page.locator('#status')).to_have_text('Ready')
            page.locator('#agent-run').click()
            expect(page.locator('#agent-run-detail')).to_contain_text('Execution receipt')
            for _ in range(20):
                page.wait_for_timeout(500)
                page.locator('#agent-refresh').click()
                expect(page.locator('#status')).to_have_text('Ready')
                if 'completed' in page.locator('#agent-run-detail').inner_text():break
            expect(page.locator('#agent-run-detail')).to_contain_text('completed')
            for width,height in [(1440,900),(820,1000),(390,844)]:
                page.set_viewport_size({'width':width,'height':height})
                page.wait_for_timeout(300)
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),f'horizontal overflow {width}'
                page.screenshot(path=str(out/f'agents-{width}.png'),full_page=True)
            assert not errors,errors
            print('Batch 02 browser workflows and three viewport checks passed.')
            browser.close()
    finally:
        server.terminate();server.wait(timeout=10)
