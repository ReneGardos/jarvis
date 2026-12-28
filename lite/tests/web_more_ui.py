"""Browsertest: nye spil, programmer, udseender og funktioner på siderne – hver ting bruges rigtigt på telefon og computer.

Kør:  python lite/tests/web_more_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, mimetypes, os, pathlib, sys
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"


async def serve(route):
    f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
    if not f.is_file(): return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


OUT = str(SHOTS) if SHOTS else ''
LOGIN_TOP = "if (window === top) { localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'})); }"
DOC="""async ({tpl,kit,secs})=>{const c=await import('./web-core.js'),k=await import('./web-kits.js'),pv=await import('./web-preview.js'),fx=await import('./web-fx.js'),s=await import('./web-sections.js');
 let f; if(kit){f=k.buildSite(k.baseContent({name:'Nordlys Byg',about:'tømrer i Viborg'}),kit)} else f=c.newProject('x',tpl).files;
 for(const q of secs||[]) s.insertSection(f,'index.html',q); if(kit||secs) fx.ensureFx(f); const d=pv.buildDoc(f); if(d.warnings.length) throw new Error(d.warnings.join()); return d.html}"""
async def pic(g, path):
    await g.wait_for_timeout(900); await g.screenshot(path=path)

async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=os.environ.get('CHROME') or None,args=['--autoplay-policy=no-user-gesture-required'])
    for nm,w,h in [('m',390,844),('c',1200,900)]:
      c=await b.new_context(viewport={'width':w,'height':h},has_touch=nm=='m',service_workers='block',locale='da-DK',accept_downloads=True); a=await c.new_page()
      await a.route('**/*',lambda r:r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await a.route(BASE+'**',serve); await a.goto(BASE+'index.html'); await a.wait_for_timeout(800)
      async def open_(**k):
        k={'tpl':None,'kit':None,'secs':None,**k}; html=await a.evaluate(DOC,k); g=await c.new_page(); errs=[]; g.on('pageerror',lambda e:errs.append(str(e))); g.on('dialog',lambda d:asyncio.ensure_future(d.accept()))
        await g.route('**/*',lambda r:r.fulfill(status=200,content_type='text/html',body=html) if r.request.url=='http://side.test/' else r.abort()); await g.goto('http://side.test/'); await g.wait_for_timeout(700); return g,errs
      async def fin(g,errs,n,full=False):
        ov=await g.evaluate("document.documentElement.scrollWidth-innerWidth"); 
        if OUT: await g.screenshot(path=f'{OUT}/{nm}-{n}.png',full_page=full)
        assert ov<=0 and not errs,(nm,n,ov,errs); print(nm,n,'OK'); await g.close()
      only=sys.argv[2:]
      ok=lambda n: not only or n in only
      for t in ['rumskib','platform']:
        if ok(t):
          g,e=await open_(tpl=t); await g.click('#spil'); 
          if t=='platform':
            await g.keyboard.down('ArrowRight'); 
            for _ in range(5): await g.wait_for_timeout(420); await g.keyboard.down(' '); await g.wait_for_timeout(180); await g.keyboard.up(' ')
          else:
            for i in range(12): await g.mouse.move(w*(.35+.3*(i%2)),h*.8,steps=6); await g.wait_for_timeout(330)
          assert int(await g.inner_text('#score'))>0,t; await fin(g,e,t)
      if ok('vendespil'):
        g,e=await open_(tpl='vendespil'); await g.click('#spil'); await g.wait_for_timeout(700); names=await g.eval_on_selector_all('.brik','l=>l.map(x=>x.dataset.f)')
        for f in dict.fromkeys(names):
          for i in [i for i,n in enumerate(names) if n==f]: await g.locator('.brik').nth(i).click()
          await g.wait_for_timeout(120)
          if f==names[2]: await g.wait_for_timeout(700); pass
        await g.wait_for_timeout(1800); assert await g.locator('.brik').count()==12; await fin(g,e,'vendespil')
      if ok('quiz'):
        g,e=await open_(tpl='quiz'); await g.click('#spil'); await g.wait_for_timeout(500); await g.locator('#svar button').first.click(); await g.wait_for_timeout(300); await fin(g,e,'quiz')
      if ok('timer'):
        g,e=await open_(tpl='timer'); await g.fill('#opg','Tag på Søndergade'); await g.click('#knap'); await g.wait_for_timeout(1300); await g.click('#knap'); await g.click('#ny'); await g.fill('#d [name=opg]','Køkken'); await g.click('#d .hoved'); await g.wait_for_timeout(500); t=await g.inner_text('#sum'); assert '7:30' in t,t; await fin(g,e,'timer',True)
      if ok('kunder'):
        g,e=await open_(tpl='kunder'); await g.click('#ny'); await g.fill('.navn','Prøve Kunde'); await g.fill('[data-k=tlf]','12 34 56 78'); await g.locator('[data-k=tlf]').blur(); await g.fill('[data-k=naeste]','2024-01-01'); await g.click('[data-trin=Kontaktet]'); await g.fill('#note textarea','Ring om taget'); await g.click('#note button'); assert await g.get_attribute('[data-tlf]','href')=='tel:12345678'; assert 'Skal kontaktes 1' in await g.evaluate("document.querySelector('#filtre').textContent"); await fin(g,e,'kunder',True)
      if ok('materialer'):
        g,e=await open_(tpl='materialer'); r=[]
        for f in ['maling','fliser','beton','gips','braedder']: await g.click(f'[data-f={f}]'); r.append(await g.inner_text('#res output'))
        assert r==['2','7','101','13','176'],r; await g.click('[data-f=maling]'); await g.click('#laeg'); await fin(g,e,'materialer',True)
      if ok('budget'):
        g,e=await open_(tpl='budget'); await g.fill('#graense','6.000'); await g.locator('#graense').blur()
        for bl,k in [('349,50','mad'),('1.200','bolig'),('220','transport')]: await g.click('#plus'); await g.wait_for_timeout(500); await g.click(f'[data-kat={k}]'); await g.fill('#bel',bl); await g.click('#f .hoved'); await g.wait_for_timeout(500)
        t=await g.inner_text('.ring strong'); assert t in('4.231','4.230'),t; await fin(g,e,'budget')
      for k in ['avis','tegning','plakat']:
        if ok(k): g,e=await open_(kit=k); await g.evaluate("(async()=>{for(let y=0;y<document.body.scrollHeight;y+=400){scrollTo(0,y);await new Promise(r=>setTimeout(r,60))}scrollTo(0,0)})()"); await g.wait_for_timeout(900); await fin(g,e,k,True)
      if ok('funk'):
        g,e=await open_(kit='solid',secs=['bestil','booking','beregner','nyheder','opgaver','nedtaelling']); await g.evaluate("(async()=>{for(let y=0;y<document.body.scrollHeight;y+=400){scrollTo(0,y);await new Promise(r=>setTimeout(r,50))}})()")
        await g.locator('[data-laeg]').nth(0).click(); await g.locator('[data-laeg]').nth(0).click(); await g.locator('[data-laeg]').nth(2).click(); assert await g.input_value('[name=i_alt]')=='300 kr.' and '2 stk. Vare et' in await g.input_value('[name=bestilling]')
        await g.click('[data-jf=booking] [data-md="1"]'); await g.locator('.jf-dage button:not([disabled])').nth(3).click(); await g.locator('.jf-tider button').nth(2).click(); assert (await g.input_value('[name=oensket_tid]')).endswith('kl. 12.30')
        await g.locator('[data-tilvalg]').nth(0).check(); assert await g.inner_text('[data-resultat]')=='9.500 kr.'
        await g.click('[data-vis=b]'); assert await g.locator('[data-type]:visible').count()==3; await g.locator('[data-stor]:visible').first.click(); await g.wait_for_timeout(200); await g.click('.jf-kn button >> nth=2'); await g.keyboard.press('Escape'); await g.wait_for_timeout(250); assert await g.locator('dialog').count()==0; await g.click('[data-vis=""]')
        f=g.locator('[data-jf=bestil]'); await f.locator('[name=navn]').fill('A'); await f.locator('[name=svar]').fill('B'); await f.locator('button.jx-btn').click(); assert 'Prøve' in await f.inner_text()
        await g.locator('section.jf-shop').scroll_into_view_if_needed(); await fin(g,e,'funk',True)

      if ok('studie'):   # gennem selve Webstudiet: galleriet viser det nye, og en funktion kan sættes ind og bruges
        x=await b.new_context(viewport={'width':w,'height':h},has_touch=nm=='m',service_workers='block'); await x.add_init_script(LOGIN_TOP)
        g=await x.new_page(); e=[]; g.on('pageerror',lambda q:e.append(str(q))); await g.route('**/*',lambda r:r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await g.route(BASE+'**',serve); await g.goto(BASE+'index.html'); await g.wait_for_function("document.querySelector('#view')?.children.length>0")
        await g.evaluate("import('./app.js').then(m=>m.go('code'))"); await g.wait_for_selector('.web-home')
        for k,l in [('side',['[data-kit=avis]','[data-kit=tegning]','[data-kit=plakat]']),('app',['[data-tpl=budget]']),('program',['[data-tpl=timer]','[data-tpl=kunder]','[data-tpl=materialer]']),('spil',['[data-tpl=rumskib]','[data-tpl=platform]','[data-tpl=vendespil]','[data-tpl=quiz]'])]:
          await g.click(f'.web-home [data-kind={k}]')
          for q in l: await g.locator('#wsGal '+q).scroll_into_view_if_needed(); await g.wait_for_function("(q)=>document.querySelector('#wsGal '+q+' img')?.naturalWidth>0",arg=q,timeout=8000)
        await g.click('.web-home [data-kind=side]'); await g.click('.web-tpl[data-tpl=premium]'); await g.wait_for_selector('.web'); await g.wait_for_function("document.querySelectorAll('.web-stage iframe').length===1"); await g.wait_for_timeout(700)
        await g.click('#wsSec'); await g.wait_for_selector('[data-sec=booking]'); await g.wait_for_timeout(400)
        if OUT: await g.screenshot(path=f'{OUT}/{nm}-tilfoej.png')
        await g.click('[data-sec=booking]'); await g.wait_for_timeout(600); await g.wait_for_function("document.querySelectorAll('.web-stage iframe').length===1"); fr=g.frame_locator('#wsFrame'); await fr.locator('.jf-dage button').first.wait_for(timeout=15000); await g.wait_for_timeout(1500); top=(await fr.locator('#booking').bounding_box())['y']; assert -20<top<h*.6,('den nye sektion skal kunne ses',top)
        if OUT: await g.screenshot(path=f'{OUT}/{nm}-studie.png')
        assert not e,e; print(nm,'studie OK'); await x.close()

      if ok('udenkode'):   # skru på spil, tegn baner, ret quiz og varer, guiden med funktioner, og ønsker i chatten uden AI
        x=await b.new_context(viewport={'width':w,'height':h},has_touch=nm=='m',service_workers='block'); await x.add_init_script(LOGIN_TOP)
        g=await x.new_page(); e=[]; g.on('pageerror',lambda q:e.append(str(q))); g.on('dialog',lambda d:asyncio.ensure_future(d.accept())); await g.route('**/*',lambda r:r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await g.route(BASE+'**',serve)
        shot=lambda n:pic(g,f'{OUT}/{nm}-{n}.png') if OUT else asyncio.sleep(0)
        F=lambda f:g.evaluate("(f)=>import('./core.js').then(m=>{const p=m.state.projects.find(q=>q.id===m.state.settings.currentProject);return p.files[f]})",f)
        async def ny(kind,tpl):
          if await g.locator('#wsBack').count(): await g.click('#wsBack')
          await g.click(f'.web-home [data-kind={kind}]'); await g.click(f'#wsGal [data-tpl={tpl}]'); await g.wait_for_selector('#wsTune')
        await g.goto(BASE+'index.html'); await g.wait_for_function("document.querySelector('#view')?.children.length>0"); await g.evaluate("import('./app.js').then(m=>m.go('code'))"); await g.wait_for_selector('.web-home')
        await ny('spil','rumskib'); await g.click('#wsTune'); await g.wait_for_selector('.tune [data-kn=LIV]'); await g.wait_for_timeout(400); await shot('skru'); await g.locator('[data-kn=LIV]').fill('6'); await g.locator('[data-kn=LIV]').dispatch_event('change'); assert 'LIV = 6' in await F('game.js'); await g.click('.tune [data-reset]'); assert 'LIV = 3' in await F('game.js'); await g.click('.tune .btn[data-close]')
        async def sig(t):
          if nm=='m' and not await g.locator('#wsIn').is_visible(): await g.click('.web-acts [data-wtab=chat]')
          await g.fill('#wsIn',t); await g.click('#wsSend'); await g.wait_for_timeout(500)
        await sig('gør spillet nemmere'); assert 'LIV = 5' in await F('game.js'); assert 'Liv: 3 → 5' in await g.inner_text('#wsMsgs'); await shot('sig')
        await sig('fortryd'); assert 'LIV = 3' in await F('game.js')
        if nm=='m': await g.click('.web-sheet-top [data-wtab=view]')
        await ny('spil','platform'); await g.click('#wsTune'); await g.click('.tune [data-go=baner]'); await g.wait_for_selector('.wmk-map canvas'); await g.wait_for_timeout(500); bx=await g.locator('.wmk-map canvas').bounding_box(); s=bx['height']/10
        await g.click('.wmk-tiles [data-t="="]'); await g.mouse.move(bx['x']+s*3.5,bx['y']+s*1.5); await g.mouse.down(); await g.mouse.move(bx['x']+s*7.5,bx['y']+s*1.5,steps=4); await g.mouse.up(); await shot('baner')
        await g.click('[data-a=tjek]'); await g.wait_for_function("document.querySelector('.wmk-msg').textContent.includes('kan gennemføres')",timeout=40000); await g.click('.wmk [data-save]'); js=await F('baner.js'); assert '"   =====      ' in js,js[300:900]
        await ny('spil','quiz'); await g.click('#wsTune'); await g.click('.tune [data-go=quiz]'); await g.locator('.wmk-q textarea').first.fill('Hvad hedder "firmaet"?'); await g.locator('.wmk-q [data-s]').first.fill('Nordlys'); await shot('quizret'); await g.click('.wmk [data-save]'); assert 'Hvad hedder \\"firmaet\\"?' in await F('spoergsmaal.js')
        await g.click('#wsBack'); await g.click('.web-home [data-kind=side]'); await g.click('#wsGal [data-kit=solid]'); await g.fill('.wiz [name=name]','Lys og Voks'); await g.fill('.wiz [name=about]','Butik med hjemmelavede lys'); await g.fill('.wiz [name=mail]','a@b.dk'); assert await g.get_attribute('[data-ex=bestil]','aria-pressed')=='true'; await g.click('[data-ex=booking]'); await g.locator('.wiz-ex').scroll_into_view_if_needed(); await shot('guide'); await g.click('.wiz-form [type=submit]'); await g.locator('.wiz-kits .btn').first.click(); await g.wait_for_selector('.web')
        html=await F('index.html'); assert 'id="bestil"' in html and 'id="booking"' in html and 'data-mail="a@b.dk"' in html and 'din@mail.dk' not in html
        await g.wait_for_function("import('./core.js').then(m=>!m.state.projects.find(q=>q.id===m.state.settings.currentProject).chat.some(c=>c.live))",timeout=60000)
        await g.click('#wsMenu'); await g.click('[data-a=goods]'); await g.wait_for_selector('.wmk-v'); a=g.locator('.wmk-v').first; await a.locator('[data-k=navn]').fill('Bivokslys'); await a.locator('[data-k=pris]').fill('1250'); await a.locator('input[type=file]').set_input_files(str(ROOT/'webthumbs'/'quiz.webp')); await a.locator('.wmk-pic img').wait_for(); assert await a.locator('[data-k=navn]').input_value()=='Bivokslys'; await shot('varer'); await g.click('.wmk [data-save]'); html=await F('index.html'); assert '<h3>Bivokslys</h3>' in html and '1.250 kr.' in html and 'src="img/quiz.webp"' in html
        await sig('tilføj en prisberegner'); assert 'id="beregner"' in await F('index.html'); await g.click('#wsMenu'); await g.click('[data-a=priv]'); assert 'Lys og Voks har ansvaret' in await F('privatliv.html'); await g.wait_for_timeout(700); await shot('privat')
        assert not e,e; print(nm,'udenkode OK'); await x.close()

      if ok('link'):   # link med ét tryk: rigtig sandkasse-header fra serverens egen kode, og alt skal virke inde i den
        sys.path.insert(0,str(ROOT.parent/'backend')); from app.services import weblinks as wl; import json
        x=await b.new_context(viewport={'width':w,'height':h},has_touch=nm=='m',service_workers='block'); await x.add_init_script("if (location.hostname === 'jarvis.test') {"+LOGIN_TOP+"}"); S={}
        async def srv(r):
          u=r.request.url
          if '/api/weblinks' in u:
            H={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}
            if r.request.method=='OPTIONS': return await r.fulfill(status=204,headers=H)
            if r.request.method=='DELETE': S.clear(); return await r.fulfill(status=200,json={'ok':True},headers=H)
            d=json.loads(r.request.post_data); S.clear(); S.update(wl.check_files(d['files'])); return await r.fulfill(status=200,json={'slug':'side','name':d['name'],'url':'http://link.test/s/side/'},headers=H)
          if u.startswith('http://link.test/s/side/'):
            for q in wl.candidates(u[24:].split('?')[0].split('#')[0]):
              if q in S: body,kind=wl.render(q,S[q]); return await r.fulfill(status=200,body=body,headers={'content-type':kind,'content-security-policy':wl.SANDBOX,'access-control-allow-origin':'*'})
            return await r.fulfill(status=404,body='')
          return await (serve(r) if u.startswith(BASE) else r.abort())
        await x.route('**/*',srv); g=await x.new_page(); e=[]; g.on('pageerror',lambda q:e.append(str(q))); g.on('dialog',lambda d:asyncio.ensure_future(d.accept()))
        await g.goto(BASE+'index.html'); await g.wait_for_function("document.querySelector('#view')?.children.length>0"); await g.evaluate("import('./app.js').then(m=>m.go('code'))"); await g.wait_for_selector('.web-home')
        await g.click('.web-home [data-kind=spil]'); await g.click('#wsGal [data-tpl=quiz]'); await g.wait_for_selector('#wsPub'); await g.click('#wsPub'); await g.click('#wsLink [data-l=save]'); await g.wait_for_selector('.wlink-url'); assert await g.locator('#wsLink [data-l=save]').is_disabled() and 'index.html' in S
        if OUT: await g.wait_for_timeout(2600); await g.screenshot(path=f'{OUT}/{nm}-link.png')
        await g.click('.web-sheet .btn.ghost[data-close]'); await g.click('#wsTune'); await g.click('.tune [data-go=quiz]'); await g.locator('.wmk-q textarea').first.fill('Nyt spørgsmål?'); await g.click('.wmk [data-save]'); await g.click('#wsPub'); assert await g.locator('#wsLink [data-l=save]').is_enabled(); await g.click('#wsLink [data-l=save]'); await g.wait_for_function("document.querySelector('#wsLink [data-l=save]')?.disabled && !document.querySelector('#wsLink .spin')"); assert 'Nyt spørgsmål?' in S['spoergsmaal.js']
        await g.click('#wsLink [data-l=del]'); await g.wait_for_function("!document.querySelector('.wlink-url')"); assert not S and not e,e
        ALL="""async()=>{const c=await import('./web-core.js'),k=await import('./web-compose.js'),K=await import('./web-kits.js'),P=await import('./web-play.js'),f=await import('./web-fx.js'),u=await import('./web-ui.js');const o={};for(const t of [...Object.keys(P.PLAY_TEMPLATES),'pwa','mobilapp','premium'])o[t]=u.linkFiles(c.newProject('x',t).files);const s=k.composeSite(K.baseContent({name:'X',about:'butik'}),'solid',['bestil','booking','beregner','opgaver']);f.ensureFx(s);o.side=u.linkFiles(s);return o}"""
        for t,files in (await g.evaluate(ALL)).items():
          S.clear(); S.update(wl.check_files(files)); q=await x.new_page(); er=[]; q.on('pageerror',lambda z:er.append(str(z))); await q.goto('http://link.test/s/side/'); await q.wait_for_timeout(700)
          assert await q.evaluate("window.origin")=='null'
          if await q.locator('#spil').count() and t!='loeb3d': await q.click('#spil'); await q.wait_for_timeout(400)
          if t=='timer': await q.fill('#opg','A'); await q.click('#knap'); await q.wait_for_timeout(200); assert await q.inner_text('#knap')=='Stop'
          if t=='budget': await q.click('#plus'); await q.wait_for_timeout(400); await q.fill('#bel','50'); await q.click('#f .hoved'); await q.wait_for_timeout(300); assert await q.inner_text('.ring strong')=='50'
          if t=='side': await q.locator('[data-laeg]').first.click(); assert await q.input_value('[name=i_alt]')=='100 kr.'
          er=[z for z in er if 'esm.sh' not in z and 'fetch dynamically' not in z]; assert not er,(t,er); await q.close()
        print(nm,'link OK'); await x.close()
      await c.close()
    await b.close()
asyncio.run(main())
