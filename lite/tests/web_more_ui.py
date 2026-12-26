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
DOC="""async ({tpl,kit,secs})=>{const c=await import('./web-core.js'),k=await import('./web-kits.js'),pv=await import('./web-preview.js'),fx=await import('./web-fx.js'),s=await import('./web-sections.js');
 let f; if(kit){f=k.buildSite(k.baseContent({name:'Nordlys Byg',about:'tømrer i Viborg'}),kit)} else f=c.newProject('x',tpl).files;
 for(const q of secs||[]) s.insertSection(f,'index.html',q); if(kit||secs) fx.ensureFx(f); const d=pv.buildDoc(f); if(d.warnings.length) throw new Error(d.warnings.join()); return d.html}"""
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
        x=await b.new_context(viewport={'width':w,'height':h},has_touch=nm=='m',service_workers='block'); await x.add_init_script("if (window === top) { localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'})); }")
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
      await c.close()
    await b.close()
asyncio.run(main())
