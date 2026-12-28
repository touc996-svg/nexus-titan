"""Real browser verification of actual AutoML and knowledge evidence workflows; no provider simulation."""
import os, subprocess, tempfile, secrets
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
root = Path(__file__).resolve().parents[1]
out = root/'evidence/v3-batch05'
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
            page.locator('#research-op').select_option('TITAN-0323')
            page.get_by_role('button',name='Run calculation',exact=True).click()
            expect(page.locator('#research-output')).to_contain_text('Algorithm tournament')
            expect(page.locator('#research-output')).to_contain_text('Holdout accuracy')
            expect(page.locator('#research-output')).to_contain_text('100.0%')
            expect(page.locator('#research-output')).to_contain_text('Training-fold candidate ranking')
            expect(page.locator('#status')).to_have_text('Ready')
            with page.expect_download() as download:
                page.get_by_role('button',name='Export trained artifact').click()
            import json
            artifact=json.loads(Path(download.value.path()).read_text())
            assert artifact['artifact']['kind'] in ('logistic','random-forest')
            assert len(artifact['digest'])==64
            for width,height in [(1440,900),(820,1000),(390,844)]:
                page.set_viewport_size({'width':width,'height':height})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),f'overflow {width}'
                page.screenshot(path=str(out/f'automl-{width}.png'),full_page=True)
            page.set_viewport_size({'width':1440,'height':900})
            nav.get_by_role('button',name='Knowledge Intelligence',exact=False).click()
            f=page.locator('#knowledge-ingest')
            for field,value in [('title','Orchard demo'),('source','Synthetic fixture'),('license','CC0'),('text','Orchard apple fruit and pear.')]:
                f.locator(f'[name={field}]').fill(value)
            f.locator('[name=authorized]').check()
            f.locator('button[type=submit],button:not([type])').first.click()
            expect(page.locator('#knowledge-list')).to_contain_text('Orchard demo')
            page.locator('#knowledge-search [name=query]').fill('Orchard')
            page.locator('#knowledge-search').get_by_role('button',name='Search',exact=True).click()
            page.get_by_role('button',name='Verify excerpt',exact=True).click()
            expect(page.locator('#knowledge-results')).to_contain_text('Verified current excerpt')
            page.get_by_role('button',name='Check corpus and index freshness').click()
            expect(page.locator('#knowledge-freshness-result')).to_contain_text('Current documents')
            page.once('dialog',lambda dialog:dialog.accept())
            with page.expect_download() as download:
                page.get_by_role('button',name='Export document',exact=True).click()
            exported=json.loads(Path(download.value.path()).read_text())
            assert exported['document']['text']=='Orchard apple fruit and pear.'
            for width,height in [(1440,900),(820,1000),(390,844)]:
                page.set_viewport_size({'width':width,'height':height})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),f'overflow {width}'
                page.screenshot(path=str(out/f'knowledge-{width}.png'),full_page=True)
            assert not errors, errors
            browser.close()
            print('PASS: Chromium actual AutoML tournament, holdout metrics, artifact download, knowledge ingestion, excerpt verification, freshness and governed export at 1440/820/390.')
    finally:
        server.terminate()
        server.wait(timeout=10)
