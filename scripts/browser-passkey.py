"""Opt-in validation using the actual WebAuthn virtual authenticator, not a hardware/passkey-production claim."""
import os, subprocess, tempfile, secrets, time, socket
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import hmac,hashlib,base64,struct
def code(step):
    d=hmac.new(base64.b32decode('JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'),struct.pack('>Q',step),hashlib.sha1).digest()
    return f'{(struct.unpack(">I",d[d[-1]&15:(d[-1]&15)+4])[0]&0x7fffffff)%1000000:06d}'
root=Path(__file__).resolve().parents[1]
subprocess.run(['node','--input-type=module','-e',"await import('@simplewebauthn/server')"],cwd=root,check=True)
with socket.socket() as sock:
    sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
with tempfile.TemporaryDirectory() as tmp:
    env={**os.environ,'TITAN_DB_BACKEND':'sqlite','TITAN_DB':str(Path(tmp)/'db.sqlite'),'TITAN_KEY':secrets.token_hex(32),'TITAN_PASSWORD':secrets.token_hex(16),'TITAN_HOST':'127.0.0.1','PORT':str(port),'NODE_ENV':'test','TITAN_INLINE_WORKER':'0','TITAN_REQUIRE_MFA':'1','TITAN_PASSKEY_ENABLE':'YES_LOCAL_WEBAUTHN','TITAN_PASSKEY_ORIGIN':f'http://localhost:{port}','TITAN_OLLAMA_URL':'','TITAN_GEMINI_EXTERNAL_AUTHORIZED':'NO'}
    subprocess.run(['node','scripts/seed-browser-v5.mjs'],cwd=root,env=env,check=True,stdout=subprocess.DEVNULL)
    server=subprocess.Popen(['node','src/server.mjs'],cwd=root,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    try:
        assert 'TITAN listening' in server.stdout.readline()
        with sync_playwright() as p:
            browser=p.chromium.launch(headless=True,**({'executable_path':os.environ['TITAN_CHROMIUM']} if os.getenv('TITAN_CHROMIUM') else {}))
            ctx=browser.new_context(viewport={'width':1440,'height':900});page=ctx.new_page()
            cdp=ctx.new_cdp_session(page);cdp.send('WebAuthn.enable')
            cdp.send('WebAuthn.addVirtualAuthenticator',{'options':{'protocol':'ctap2','transport':'internal','hasResidentKey':True,'hasUserVerification':True,'isUserVerified':True,'automaticPresenceSimulation':True}})
            page.goto(env['TITAN_PASSKEY_ORIGIN'])
            for field,val in [('tenant','browser-fixture'),('username','manager'),('password',env['TITAN_PASSWORD']),('totp',code(int(time.time()//30)-1))]:
                page.locator(f'#login-form [name={field}]').fill(val)
            page.get_by_role('button',name='Sign in',exact=True).click()
            page.locator('#navigation').get_by_role('button',name='Enterprise Access Control').click()
            page.locator('#v5-password').fill(env['TITAN_PASSWORD']);page.locator('#v5-totp').fill(code(int(time.time()//30)))
            page.get_by_role('button',name='Verify administrator').click()
            expect(page.locator('#v5-step-state')).to_contain_text('Verified until')
            page.get_by_text('Local passkey step-up',exact=True).click()
            page.locator('#v5-passkey-register').click();expect(page.locator('#v5-passkey-status')).to_have_text('Passkey enrolled',timeout=15000)
            page.locator('#v5-passkey-authenticate').click();expect(page.locator('#v5-passkey-status')).to_contain_text('Passkey verified until',timeout=15000)
            out=root/'evidence/v5-final/browser';out.mkdir(parents=True,exist_ok=True)
            page.screenshot(path=str(out/'passkey-1440.png'),full_page=True)
            browser.close()
    finally:
        server.terminate();server.wait(timeout=15)
print('PASS: actual Chromium virtual authenticator registration and signed local step-up. No physical authenticator claim.')
