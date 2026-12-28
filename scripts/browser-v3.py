"""Genuine Chromium UI test (requires Playwright and a working Chromium installation).
No fallback is treated as a successful browser test.
"""
import os,subprocess,tempfile,secrets,time,json
from pathlib import Path
import re
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as tmp:
 env={**os.environ,'TITAN_DB':str(Path(tmp)/'titan.sqlite'),'TITAN_KEY':secrets.token_hex(32),'TITAN_TENANT':'browser-fixture','TITAN_USERNAME':'manager','TITAN_PASSWORD':secrets.token_hex(16),'TITAN_HOST':'127.0.0.1','TITAN_INLINE_WORKER':'1','PORT':'0'}
 subprocess.run(['node','scripts/bootstrap.mjs'],cwd=root,env=env,check=True,capture_output=True)
 server=subprocess.Popen(['node','src/server.mjs'],cwd=root,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
 try:
    line=server.stdout.readline();port=int(line.strip().split()[-1]);url=f'http://127.0.0.1:{port}'
    with sync_playwright() as p:
      browser=p.chromium.launch(headless=True)
      page=browser.new_page(viewport={'width':1440,'height':900})
      page.goto(url);page.locator('#login-form [name=tenant]').fill('browser-fixture');page.locator('#login-form [name=username]').fill('manager');page.locator('#login-form [name=password]').fill(env['TITAN_PASSWORD']);page.get_by_role('button',name='Sign in',exact=True).click()
      page.get_by_role('heading',name='Global Command Center').wait_for()
      page.keyboard.press('Control+k');page.locator('#palette-search').fill('Neural Architect');page.locator('#palette-results').get_by_role('button',name='Open').first.click()
      page.locator('#architecture').select_option('transformer');expect(page.locator('#config')).to_have_value(re.compile('transformer'));expect(page.locator('#status')).to_have_text('Ready');page.get_by_role('button',name='Queue actual training').click();page.get_by_role('heading',name='Model Training Laboratory').wait_for()
      expect(page.locator('#training-detail')).to_contain_text('completed',timeout=20000)
      page.locator('#navigation').get_by_role('button',name='Neural Architect').click();page.locator('#models').get_by_role('button',name='Open').first.click()
      page.get_by_role('button',name='Review',exact=True).click();expect(page.locator('#status')).to_have_text('Ready');page.get_by_role('button',name='Publish',exact=True).click();expect(page.locator('#status')).to_have_text('Ready');page.get_by_role('button',name='Run inference',exact=True).click();expect(page.locator('#status')).to_have_text('Ready');page.get_by_role('button',name='Inspect learned attention').click()
      page.locator('#attention-view').get_by_text('Actual causal attention').wait_for()
      page.locator('#navigation').get_by_role('button',name='Global Command Center').click();page.get_by_role('button',name='2D',exact=True).click();page.locator('#graph-list').wait_for();page.get_by_role('button',name='3D',exact=True).click();page.locator('#spatial').focus();page.keyboard.press('ArrowRight');page.get_by_role('button',name='Replay',exact=True).click()
      page.locator('#navigation').get_by_role('button',name='Cognitive Reasoning Laboratory').click()
      expect(page.locator('#research-op')).not_to_be_empty()
      page.locator('#research-op').select_option('TITAN-0506')
      page.get_by_role('button',name='Run calculation',exact=True).click()
      expect(page.locator('#research-output')).to_contain_text('Root bracketing solver')
      expect(page.locator('#research-output')).to_contain_text('1.4142136')
      expect(page.locator('#status')).to_have_text('Ready')
      page.locator('#research-op').select_option('TITAN-0510')
      page.get_by_role('button',name='Run calculation',exact=True).click()
      expect(page.locator('#research-chart')).to_be_visible()
      expect(page.locator('#provider-run')).to_be_disabled()
      for width,height in [(1440,900),(820,1000),(390,844)]:
        page.set_viewport_size({'width':width,'height':height});page.wait_for_timeout(300)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),f'horizontal overflow {width}'
        page.screenshot(path=str(root/'evidence'/'v3'/f'chromium-{width}.png'),full_page=True)
      browser.close()
 finally:
    server.terminate();server.wait(timeout=10)
