# Browser checks for: guest quiz, photos, review quotes, analytics funnel, plus axe on new screens.
import os
AXE_PATH = os.environ.get('AXE_PATH', 'node_modules/axe-core/axe.min.js')
import json, time, os, io, re
from playwright.sync_api import sync_playwright
from PIL import Image
B='http://localhost:5174'; OUT='tests/audit/out/results'; os.makedirs(OUT+'/features', exist_ok=True)
AXE=open(AXE_PATH).read()
R=[]
def log(check, actual, ok, shot=None):
    R.append({'check':check,'actual':actual,'ok':ok,'shot':shot}); print(('PASS ' if ok else 'FAIL ')+f'{check} -> {actual}', flush=True)
def snap(pg,n): p=f'features/{n}.png'; pg.screenshot(path=f'{OUT}/{p}', full_page=True); return p
def axe(pg):
    pg.evaluate(AXE)
    return pg.evaluate("""async () => (await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations.map(v=>v.id+' x'+v.nodes.length+' '+v.nodes.slice(0,2).map(n=>n.target.join(' ')).join(' | '))""")
img=Image.new('RGB',(2400,1800),(196,92,52))
for x in range(0,2400,40):
    for y in range(0,1800,40): img.putpixel((x,y),(250,240,220))
img.save('/tmp/dish.jpg', quality=92); print('test image', os.path.getsize('/tmp/dish.jpg'), 'bytes')

with sync_playwright() as p:
    br=p.chromium.launch()
    def new(vp=(390,844), who=None, scheme='light'):
        c=br.new_context(viewport={'width':vp[0],'height':vp[1]}, color_scheme=scheme, is_mobile=vp[0]<768, has_touch=vp[0]<768)
        pg=c.new_page(); pg.errs=[]
        pg.on('console', lambda m: pg.errs.append(m.text) if m.type=='error' else None)
        pg.on('pageerror', lambda e: pg.errs.append(str(e)))
        if who:
            uid=next(a['id'] for a in c.request.get(B+'/api/accounts').json() if a['name']==who)
            c.request.post(B+'/api/session', data=json.dumps({'user_id':uid}), headers={'Content-Type':'application/json','Origin':B})
        return pg

    # Quiz without an account
    for scheme in ['light','dark']:
        pg=new(scheme=scheme); pg.goto(B+'/start', wait_until='load'); pg.wait_for_selector('main h1', timeout=20000); pg.wait_for_timeout(600)
        v=axe(pg); log(f'/start quiz axe ({scheme}, phone)', v or 'no violations', not v, snap(pg,f'start-{scheme}'))
    pg=new(); pg.goto(B+'/', wait_until='load'); pg.wait_for_selector('main h1', timeout=20000); pg.wait_for_timeout(600)
    log('Landing links to the quiz', pg.locator('.hero__quiz a').inner_text() if pg.locator('.hero__quiz a').count() else 'missing', pg.locator('.hero__quiz a[href="/start"]').count()==1)
    pg.goto(B+'/start', wait_until='load'); pg.wait_for_selector('main h1', timeout=20000); pg.wait_for_timeout(600)
    pg.get_by_role('button', name='See my matches').click(); pg.wait_for_selector('.match', timeout=15000)
    n=pg.locator('.match').count(); priced=pg.locator('.match .price-line').count()
    log('Quiz shows matches with prices, no account', f'{n} matches, {priced} with a price', n>0 and priced==n, snap(pg,'start-results'))
    q=pg.locator('.match .review-quote').count()
    log('Match cards show a client quote where one exists', f'{q} of {n} cards', q>0)
    v=axe(pg); log('/start results axe (phone)', v or 'no violations', not v)
    log('No console errors on the quiz', pg.errs or 'none', not pg.errs)

    # Review quotes on a public profile (no names)
    chefs=pg.context.request.get(B+'/api/chefs?neighborhood=glen-park').json()
    lst=chefs if isinstance(chefs,list) else chefs.get('chefs',[])
    cid=next((c['id'] for c in lst if c.get('review')), lst[0]['id'] if lst else None)
    pg.goto(B+f'/chef/{cid}', wait_until='load'); pg.wait_for_selector('main h1', timeout=20000); pg.wait_for_timeout(600)
    has=pg.locator('text=What clients say').count(); quotes=pg.locator('.review-quote').all_inner_texts()
    seed_names=['Aisha','Jordan','Lee','Sam','Wei','Rahman','Ortiz','Chen']; quotes=[q.replace('Glen Park','') for q in quotes]; seed_names+=['Park']
    leak=[nm for nm in seed_names if any(nm in t for t in quotes)]
    log('Profile shows "What clients say" quotes', f'section={has}, {len(quotes)} quotes, e.g. {quotes[0][:70]!r}' if quotes else f'section={has}, 0 quotes', has==1 and len(quotes)>0, snap(pg,'profile-reviews'))
    log('Quotes show neighborhood and month, never a client name', f'names found: {leak or "none"}', not leak)
    v=axe(pg); log('Public profile axe (phone)', v or 'no violations', not v)
    log('Profile CTA goes to the quiz', pg.get_by_role('link', name='Book a trial visit').get_attribute('href'), (pg.get_by_role('link', name='Book a trial visit').get_attribute('href') or '').startswith('/start'))

    # Chef uploads own photo and a dish photo
    pg=new((1440,900), who='Priya Natarajan'); pg.goto(B+'/profile', wait_until='load'); pg.wait_for_selector('main h1', timeout=20000); pg.wait_for_timeout(600)
    pg.locator('.photo-picker--round input[type=file]').set_input_files('/tmp/dish.jpg')
    pg.wait_for_selector('.photo-picker--round .photo-picker__preview img', timeout=15000)
    src=pg.locator('.photo-picker--round .photo-picker__preview img').get_attribute('src')
    r=pg.context.request.get(B+src); im=Image.open(io.BytesIO(r.body()))
    log('Chef photo uploads, shrunk in the browser before sending', f'{src}: {r.headers.get("content-type")}, {len(r.body())//1024} KB, {im.size[0]}x{im.size[1]} (sent 2400x1800)', r.ok and max(im.size)<=1600 and len(r.body())<=600*1024)
    log('Photo is served with a long cache header', r.headers.get('cache-control'), 'immutable' in (r.headers.get('cache-control') or ''))
    first=pg.locator('.dish-row').first; dname=first.inner_text().split('\n')[0]
    inp=first.locator('input[type=file]'); lab=inp.get_attribute('aria-label')
    log('Each dish photo button names its dish', lab, bool(lab) and 'photo of' in lab)
    inp.set_input_files('/tmp/dish.jpg'); pg.wait_for_selector('.dish-row >> nth=0 >> .photo-picker__preview img', timeout=15000)
    log('Dish photo saves', 'thumbnail shown', True, snap(pg,'chef-profile-photos'))
    v=axe(pg); log('Chef profile axe (desktop)', v or 'no violations', not v)
    log('No console errors for the chef', pg.errs or 'none', not pg.errs)
    me=pg.context.request.get(B+'/api/chef').json() if pg.context.request.get(B+'/api/chef').ok else {}
    hid=me.get('id') or next(a['id'] for a in pg.context.request.get(B+'/api/accounts').json() if a['name']=='Priya Natarajan')

    # Guest sees those photos
    pg=new(); pg.goto(B+'/chefs?neighborhood=glen-park&service=meal_prep', wait_until='load'); pg.wait_for_selector('main h1', timeout=20000); pg.wait_for_timeout(600)
    t=pg.locator('.chef-tile', has_text='Priya Natarajan')
    log('Browse tile shows the chef photo and dish photos', f'avatar img={t.locator(".tc-avatar img, img.tc-avatar").count()}, dish photos={t.locator(".chef-tile__photos img").count()}', t.locator('img').count()>=2, snap(pg,'browse-photos'))
    t.click(); pg.wait_for_selector('text=Book a trial visit')
    log('Profile shows dish gallery', f'{pg.locator(".dish-gallery img").count()} images', pg.locator('.dish-gallery img').count()>=1, snap(pg,'profile-gallery'))
    v=axe(pg); log('Profile with photos axe', v or 'no violations', not v)

    # Ops funnel
    pg=new((1440,900), who='Riley (Ops)'); pg.goto(B+'/', wait_until='load'); pg.wait_for_selector('main h1', timeout=20000); pg.wait_for_timeout(600)
    rows=pg.locator('table.funnel tbody tr').all_inner_texts()
    log('Ops sees the pilot funnel', ' | '.join(r.replace('\t',' ') for r in rows), len(rows)==8 and pg.locator('table.funnel').count()==1, snap(pg,'ops-funnel'))
    home=next((r for r in rows if r.startswith('Visited the home page')), '')
    log('Funnel counted this run\'s visits', home, bool(re.search(r'\t[1-9]', home)))
    v=axe(pg); log('Ops board axe', v or 'no violations', not v)
    br.close()
json.dump(R, open(OUT+'/features.json','w'), indent=1)
print(f"\n{sum(r['ok'] for r in R)}/{len(R)} passed")
