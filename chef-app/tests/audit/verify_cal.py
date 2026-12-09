# Browser checks for the availability calendar and the weekly-plan perk. Fictional local data only.
import os
AXE_PATH = os.environ.get('AXE_PATH', 'node_modules/axe-core/axe.min.js')
import json, re, sys
pass
from playwright.sync_api import sync_playwright
B='http://localhost:5174'; OUT='tests/audit/out/results4'
import subprocess
AXE=open(AXE_PATH).read(); R=[]
def sql(q): return json.loads(subprocess.check_output(['node','tests/audit/sql.mjs',q],cwd=os.getcwd()).decode().strip().splitlines()[-1])
def log(i,c,a,ok): R.append(ok); print(('PASS ' if ok else 'FAIL ')+f'[{i}] {c} -> {str(a)[:200]}',flush=True)
def snap(pg,n,full=False): pg.screenshot(path=f'{OUT}/shots/{n}.png',full_page=full)
def settle(pg):
    try: pg.wait_for_selector('main h1',timeout=20000)
    except Exception: pass
    pg.wait_for_timeout(800)
def axe(pg):
    pg.evaluate(AXE); return pg.evaluate("async()=>(await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']}})).violations.map(v=>v.id+' x'+v.nodes.length)")
with sync_playwright() as p:
    br=p.chromium.launch()
    def new(who,vp=(390,844),scheme='light'):
        c=br.new_context(viewport={'width':vp[0],'height':vp[1]},color_scheme=scheme,is_mobile=vp[0]<768,has_touch=vp[0]<768)
        pg=c.new_page(); pg.errs=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
        uid=next(a['id'] for a in c.request.get(B+'/api/accounts').json() if a['name']==who)
        assert c.request.post(B+'/api/session',data=json.dumps({'user_id':uid}),headers={'Content-Type':'application/json','Origin':B}).ok
        return pg
    def go(pg,path): pg.goto(B+path,wait_until='load'); settle(pg)
    maya=sql("SELECT id FROM chefs WHERE name='Maya Okafor'")[0]['id']
    # --- Calendar, desktop ---
    pg=new('Maya Okafor',(1280,900)); go(pg,'/availability')
    days=pg.locator('.cal-day'); log('c1','Month grid renders',days.count(),days.count()>=28)
    booked=pg.locator('.cal-day--booked'); log('c2','Days with visits show as booked',booked.count(),booked.count()>=1)
    log('c3','Legend present',pg.locator('.cal-legend').count(),pg.locator('.cal-legend').count()==1)
    snap(pg,'cal-desktop')
    # usual week: pick Sunday only, 1 week
    for b in pg.locator('[aria-label="Days you usually work"] button').all():
        if b.get_attribute('aria-pressed')=='true': b.click()
    pg.locator('[aria-label="Days you usually work"] button').nth(6).click()
    pg.locator('form select').nth(1).select_option('1')
    before=sql(f"SELECT COUNT(*) n FROM availability WHERE chef_id='{maya}' AND active=1")[0]['n']
    pg.get_by_role('button',name='Add my usual week').click(); pg.wait_for_timeout(1500)
    after=sql(f"SELECT COUNT(*) n FROM availability WHERE chef_id='{maya}' AND active=1")[0]['n']
    toast=pg.locator('[role=status]').all_inner_texts()
    log('c4','Usual week adds blocks and says so',f'{before}->{after}; {toast}',after>=before and any('Added' in t for t in toast))
    # tap a booked day, then mark off: it must stay
    bd=pg.locator('.cal-day--booked').first; label=bd.get_attribute('aria-label'); bd.click(); pg.wait_for_timeout(300)
    log('c5','Tapping a day selects it and opens its detail',label,'is-selected' in bd.get_attribute('class') and pg.locator('h2.section-title').filter(has_text=re.compile(r'\d')).count()>=1)
    snap(pg,'cal-day-detail')
    pg.get_by_role('button',name='Mark off',exact=True).click(); pg.wait_for_timeout(1500)
    toast=pg.locator('[role=status]').all_inner_texts()
    log('c6','Marking a booked day off keeps it (visit protected)',toast,pg.locator('.cal-day--booked').count()>=1 and any('kept' in t.lower() or 'visit' in t.lower() for t in toast))
    # drag-select two free days, mark off
    free=pg.locator('.cal-day--free, .cal-day--partly')
    n0=free.count(); a,b=free.nth(0),free.nth(1)
    ba,bb=a.bounding_box(),b.bounding_box()
    pg.mouse.move(ba['x']+10,ba['y']+10); pg.mouse.down(); pg.mouse.move(bb['x']+10,bb['y']+10,steps=5); pg.mouse.up()
    sel=pg.locator('.cal-day.is-selected').count(); log('c7','Dragging selects a range',sel,sel>=2)
    pg.get_by_role('button',name='Mark off',exact=True).click(); pg.wait_for_timeout(1500)
    log('c8','Marked-off free days turn off',f'{n0}->{free.count()}',free.count()<=n0-2)
    # keyboard
    idx=pg.evaluate("[...document.querySelectorAll('.cal-day')].findIndex(e=>e.classList.contains('cal-day--off')&&!e.classList.contains('is-today'))")
    d=pg.locator('.cal-day').nth(idx); d.focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    log('c9','Enter key toggles a day',d.get_attribute('class'),'is-selected' in d.get_attribute('class'))
    pg.get_by_role('button',name=re.compile(r'^Add \d')).click(); pg.wait_for_timeout(1500)
    log('c10','Add hours to a selected off day',[d.get_attribute('class'), pg.locator('[role=status]').all_inner_texts()],'cal-day--off' not in d.get_attribute('class'))
    pg.get_by_role('button',name=re.compile('calendar is up to date',re.I)).click(); pg.wait_for_timeout(1500)
    conf=sql(f"SELECT availability_confirmed_at c FROM chefs WHERE id='{maya}'")[0]['c']
    log('c11','"Up to date" saves a confirmation time',conf,bool(conf))
    log('c12','No page errors',pg.errs or 'none',not pg.errs)
    # phone + axe both schemes
    for s in ('light','dark'):
        q=new('Maya Okafor',scheme=s); go(q,'/availability')
        ov=q.evaluate('document.documentElement.scrollWidth-document.documentElement.clientWidth')
        log('c13',f'Phone: no sideways scroll ({s})',ov,ov<=0)
        v=axe(q); log('c14',f'Calendar axe ({s}, phone)',v or 'none',not v); snap(q,f'cal-phone-{s}',True)
    # --- Perk ---
    h=new('Wei Chen',(1280,900)); go(h,'/match')
    log('p1','Match card note about replacement search',h.locator('.plan-perk-note').count(),h.locator('.plan-perk-note').count()>=1)
    h.get_by_role('button',name='Start weekly plan').first.click(); h.wait_for_timeout(800)
    dlg=h.locator('dialog[open]').inner_text()
    log('p2','Plan sheet describes the replacement search without a separate fee',re.findall(r'.*replacement.*',dlg)[:3],'replacement' in dlg and '+$20' not in dlg); snap(h,'perk-plan')
    h.keyboard.press('Escape'); h.wait_for_timeout(400)
    h.get_by_role('button',name='Book one trial').first.click(); h.wait_for_timeout(800)
    dlg=h.locator('dialog[open]').inner_text()
    log('p3','Trial sheet describes the replacement search without a separate fee',re.findall(r'.*replacement.*',dlg)[:3],'replacement' in dlg and '+$20' not in dlg); snap(h,'perk-trial')
    v=axe(h); log('p4','Trial sheet axe',v or 'none',not v)
    br.close()
print(f'{sum(R)}/{len(R)} passed')
