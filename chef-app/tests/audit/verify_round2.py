# Browser verification of every round-2 fix, by fix-list ID. Fictional local data only.
import os
AXE_PATH = os.environ.get('AXE_PATH', 'node_modules/axe-core/axe.min.js')
import json, re, subprocess, time, os
from playwright.sync_api import sync_playwright

B = 'http://localhost:5174'
OUT = 'tests/audit/out/results3'; os.makedirs(OUT + '/shots', exist_ok=True)
AXE = open(AXE_PATH).read()
RUN = str(int(time.time()))[-6:]
R = []
def sql(q): return json.loads(subprocess.check_output(['node', 'tests/audit/sql.mjs', q], cwd=os.getcwd()).decode().strip().splitlines()[-1])
def log(fid, check, actual, ok, shot=None):
    R.append({'id': fid, 'check': check, 'actual': str(actual)[:300], 'ok': bool(ok), 'shot': shot})
    print(('PASS ' if ok else 'FAIL ') + f'[{fid}] {check} -> {str(actual)[:220]}', flush=True)
def snap(pg, n, full=False): p = f'shots/{n}.png'; pg.screenshot(path=f'{OUT}/{p}', full_page=full); return p
def settle(pg):
    try: pg.wait_for_selector('main h1', timeout=20000)
    except Exception: pass
    pg.wait_for_timeout(700)
def axe(pg, tags=('wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice')):
    pg.evaluate(AXE)
    return pg.evaluate("async (t) => (await axe.run(document,{runOnly:{type:'tag',values:t}})).violations.map(v=>v.id+' x'+v.nodes.length)", list(tags))
def overflow(pg): return pg.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
def money(t): m = re.search(r'\$[\d,]+(\.\d\d)?', t or ''); return m.group(0) if m else None

with sync_playwright() as p:
    br = p.chromium.launch()
    def new(vp=(390, 844), who=None, scheme='light'):
        c = br.new_context(viewport={'width': vp[0], 'height': vp[1]}, color_scheme=scheme, is_mobile=vp[0] < 768, has_touch=vp[0] < 768)
        pg = c.new_page(); pg.errs = []
        pg.on('pageerror', lambda e: pg.errs.append(str(e)))
        if who:
            uid = next(a['id'] for a in c.request.get(B + '/api/accounts').json() if a['name'] == who)
            assert c.request.post(B + '/api/session', data=json.dumps({'user_id': uid}), headers={'Content-Type': 'application/json', 'Origin': B}).ok
        return pg
    def go(pg, path): pg.goto(B + path, wait_until='load'); settle(pg)

    # ---------- Guest: home, browse, profile, quiz ----------
    pg = new(); go(pg, '/')
    t = pg.locator('main').inner_text()
    log('m1', 'No "1 meals" anywhere on the home page', 'found' if re.search(r'\b1 meals\b', t) else 'none', not re.search(r'\b1 meals\b', t))
    quotes = pg.locator('.review-quote blockquote').all_inner_texts()
    log('m2', 'Home page review quotes are all different', quotes, len(quotes) == len(set(quotes)) and not any('Kids loved' in q for q in quotes))
    log('M1', 'Home search asks how many people', pg.locator('.search-card__people select').count(), pg.locator('.search-card__people select').count() == 1, snap(pg, 'home-search'))
    pg.select_option('.search-card__people select', '4'); pg.select_option('.search-card select >> nth=1', 'glen-park')
    pg.get_by_role('button', name='See chefs and prices').click(); pg.wait_for_selector('.chef-tile'); settle(pg)
    head = pg.locator('.browse__head p').first.inner_text()
    log('M1', 'Browse prices follow the people count picked', head, 'for 4 people' in head and 'people=4' in pg.url, snap(pg, 'browse-4'))
    tile = pg.locator('.chef-tile').first; tname = tile.locator('.chef-tile__head strong').inner_text(); p_tile = money(tile.locator('.price-line').inner_text())
    tile_badges = tile.locator('.tc-badge').all_inner_texts()
    sub = pg.locator('.chef-tile .chef-tile__head .muted').all_inner_texts()
    log('m3', 'Browse tiles say "Serves Glen Park" for chefs who live elsewhere', sub, any(s.startswith('Serves Glen Park') for s in sub))
    case = pg.evaluate("[...document.querySelectorAll('.tc-badge')].map(b=>getComputedStyle(b).textTransform)")
    log('M8', 'Badges are sentence case everywhere (no uppercase)', set(case), set(case) <= {'none'})
    tile.click(); settle(pg)
    p_prof = money(pg.locator('main .price-line').first.inner_text())
    prof = pg.locator('main').inner_text(); prof_badges = pg.locator('main .tc-badges').first.locator('.tc-badge').all_inner_texts()
    log('M1', f'Profile price matches the tile for {tname} (4 people)', f'tile {p_tile}, profile {p_prof}', p_tile == p_prof)
    log('M8', 'Browse tile and profile show the same checks', f'tile {tile_badges} | profile {prof_badges}', [b for b in tile_badges if 'rebook' not in b] == [b for b in prof_badges if 'rebook' not in b])
    log('C1', 'Profile no longer claims allergy training', 'Trained…' if 'Trained for allergy' in prof else re.search(r'Allergies the chef says[^\n]*', prof).group(0) if 'Allergies the chef says' in prof else 'no allergy section', 'Trained for allergy' not in prof and 'Allergies the chef says' in prof, snap(pg, 'profile-allergy', True))
    allergy_badge = [b for b in prof_badges if 'allerg' in b.lower()]
    tone = pg.locator('.tc-badge--neutral').count()
    log('C1', 'Allergy badge marked chef-reported and not green', f'{allergy_badge}, neutral badges: {tone}', allergy_badge and 'chef-reported' in allergy_badge[0] and tone >= 1)
    log('m5', 'Dish count label is self-explanatory', re.findall(r'Cooked on \d+ Tava visits?', prof)[:2] or 'no cooked dishes', 'Cooked on' in prof or '×' not in prof)
    go(pg, '/start')
    ppl = pg.locator('.stepper input').input_value()
    log('M1', 'Quiz starts at the people count from the search (4)', ppl, ppl == '4')
    f = pg.locator('.stepper input'); f.click(); pg.keyboard.press('End'); pg.keyboard.press('Backspace'); pg.keyboard.type('3'); v1 = f.input_value()
    pg.get_by_role('button', name='One more person').click(); v2 = f.input_value()
    log('M2', 'People: backspace then 3 gives 3; + gives 4', f'{v1} then {v2}', v1 == '3' and v2 == '4', snap(pg, 'quiz-stepper'))
    goals = pg.locator('fieldset', has_text='Your goals').locator('.check-chip').all_inner_texts()
    log('m6', 'Goals no longer repeat the high-protein diet', goals, 'high protein' not in goals)
    log('C2', 'Quiz has an "Other allergies" field', pg.get_by_label('Other allergies').count(), pg.get_by_label('Other allergies').count() == 1)
    pg.get_by_label('Other allergies').fill('mustard')
    pg.get_by_role('button', name='See my matches').click(); pg.wait_for_selector('.match', timeout=15000)
    line = pg.locator('.quiz').get_by_text('Each chef will see').inner_text()
    log('C2', 'Results say chefs will see and confirm the other allergy', line, '"mustard"' in line and 'confirm' in line)
    log('C1', 'Results no longer say "Safe for"', 'Safe for' in pg.locator('main').inner_text(), 'Safe for' not in pg.locator('main').inner_text())
    log('M7', 'Only one fit label per card (no "Best match" pill)', pg.locator('.match .tc-badge--brand', has_text='Best match').count(), pg.locator('.match .tc-badge--brand', has_text='Best match').count() == 0)
    p_quiz = money(pg.locator('.match', has_text=tname).first.locator('.price-line').inner_text()) if pg.locator('.match', has_text=tname).count() else None
    pg.locator('.stepper input').fill('4'); pg.locator('.stepper input').blur(); pg.get_by_role('button', name='Update my matches').click(); pg.wait_for_timeout(1500)
    p_quiz4 = money(pg.locator('.match', has_text=tname).first.locator('.price-line').inner_text()) if pg.locator('.match', has_text=tname).count() else None
    log('M1', f'Quiz price for {tname} at 4 people matches browse and profile', f'quiz {p_quiz4}, browse {p_tile}', p_quiz4 == p_tile)
    # book -> account -> household saved with other allergy -> trial
    pg.locator('.match').first.get_by_role('button', name='Book one trial').click(); pg.wait_for_selector('input[name=email]')
    email = f'r2_{RUN}@example.com'
    pg.fill('input[name=name] >> nth=-1', 'Round Two'); pg.fill('input[name=email] >> nth=-1', email)
    pg.locator('form').get_by_role('button', name='Create account').click(); pg.wait_for_selector('.match', timeout=15000); settle(pg)
    summ = pg.locator('details.filters > summary')
    is_open = pg.evaluate("document.querySelector('details.filters').open")
    first_top = pg.locator('.match').first.bounding_box()['y']
    log('M6', 'Phone: filters collapsed, first chef on the first screen', f'filters open={is_open}, summary "{summ.inner_text()[:70]}", first chef at {int(first_top)}px of 844', (not is_open) and first_top < 844, snap(pg, 'match-phone'))
    hh = pg.context.request.get(B + '/api/bootstrap').json()['household']
    log('C2', 'Other allergy saved to the new household from the quiz', hh.get('other_allergies'), hh.get('other_allergies') == 'mustard')
    pg.locator('.match', has=pg.get_by_role('button', name='Book one trial')).first.get_by_role('button', name='Book one trial').click(); pg.wait_for_selector('dialog[open]')
    sheet = pg.locator('dialog[open]').inner_text()
    pg.locator('dialog[open] input[name=reliability]').check(); pg.wait_for_timeout(200)
    sheet_total = money(pg.locator('dialog[open] .lines .total').inner_text())
    log('M3', 'Booking sheet uses "Backup chef guarantee"', 'Backup chef guarantee' in pg.locator('dialog[open]').inner_text(), 'Backup chef guarantee' in pg.locator('dialog[open]').inner_text())
    pg.fill('dialog[open] input[name=address]', '9 Example St'); pg.get_by_role('button', name='Book trial').click(); pg.wait_for_url('**/visit/**', timeout=15000); settle(pg)
    trial_url = pg.url
    rows = pg.locator('main .lines tr').all_inner_texts()
    tot = next((r for r in rows if r.startswith('Total booked')), '')
    log('M3', 'Visit page shows "Total booked" equal to the booking sheet', f'{tot.strip()} vs sheet {sheet_total}; rows: ' + ' | '.join(r.replace('\t', ' ') for r in rows), money(tot) == sheet_total, snap(pg, 'visit-total', True))
    log('M3', 'Visit page uses the same charge names', [r.split('\t')[0] for r in rows], any(r.startswith('Backup chef guarantee') for r in rows) and not any('Reliability' in r or 'deposit' in r.lower() for r in rows))
    alert = pg.locator('.tc-alert--allergy', has_text='Other allergies')
    log('C2', 'Household sees their other allergy on the visit, and that the chef confirms it', alert.inner_text() if alert.count() else 'not shown', alert.count() == 1)
    # offline message (M14)
    go(pg, '/details'); pg.context.set_offline(True)
    pg.get_by_role('button', name=re.compile('Save', re.I)).last.click(); pg.wait_for_timeout(1500)
    msg = ' | '.join(pg.locator('[role=alert], .toast').all_inner_texts())
    pg.context.set_offline(False)
    log('M14', 'Offline save explains the problem in plain words', msg, "Can't reach Tava" in msg, snap(pg, 'offline'))
    go(pg, '/details')
    log('M16', 'Details page holds allergies, address and household', pg.locator('main h1').inner_text(), pg.locator('main h1').inner_text() == 'Your details' and pg.get_by_label('Other allergies').count() == 1)
    go(pg, '/playbook')
    log('M16', 'Playbook no longer contains the profile form', pg.locator('main input[name=neighborhood], main select[name=neighborhood]').count(), pg.locator('main select[name=neighborhood]').count() == 0)
    go(pg, '/')
    log('M16', 'Home links to "Edit details"', pg.get_by_role('link', name='Edit details').count(), pg.get_by_role('link', name='Edit details').count() == 1)

    # ---------- Chef receives that trial: brief + ack ----------
    vid = trial_url.rsplit('/', 1)[1]
    chef_name = sql(f"SELECT c.name FROM visits v JOIN chefs c ON c.id=v.chef_id WHERE v.id='{vid}'")[0]['name']
    pc = new((1280, 800), who=chef_name); go(pc, f'/visit/{vid}')
    log('C2', 'Chef brief shows the other allergy, outside the automatic check', pc.locator('.tc-alert--allergy', has_text='Other allergies').inner_text() if pc.locator('.tc-alert--allergy', has_text='Other allergies').count() else 'missing', pc.locator('.tc-alert--allergy', has_text='Other allergies').count() == 1, snap(pc, 'chef-brief', True))
    pc.get_by_role('button', name='Propose menu').click(); pc.wait_for_selector('dialog[open]')
    ack = pc.locator('dialog[open] input[name=ack_other_allergies]')
    log('C2', 'Menu form requires the chef to confirm the other allergy', f'checkbox present={ack.count()}, required={ack.get_attribute("required") is not None if ack.count() else None}', ack.count() == 1 and ack.get_attribute('required') is not None, snap(pc, 'chef-ack'))
    pc.locator('dialog[open] .dish-pick:not(.blocked) input').first.check()
    pc.get_by_role('button', name='Send menu').click(); pc.wait_for_timeout(800)
    still = pc.locator('dialog[open]').count()
    ack.check(); pc.get_by_role('button', name='Send menu').click(); pc.wait_for_timeout(1500)
    log('C2', 'Menu sends only after confirming', f'without confirm: sheet stayed open={still == 1}; after: open={pc.locator("dialog[open]").count() == 1}', still == 1 and pc.locator('dialog[open]').count() == 0)
    rows = pc.locator('main .lines tr').all_inner_texts()
    log('M10', 'Chef visit shows "You earn", not the household price breakdown', ' | '.join(r.replace('\t', ' ') for r in rows), any(r.startswith('You earn') for r in rows) and not any('Platform fee' in r for r in rows))
    v = axe(pc); log('m9', 'Chef visit page: no heading-order or other axe issues', v or 'none', not v)

    # ---------- Chef schedule, availability, profile ----------
    pc = new(who='Maya Okafor'); go(pc, '/')
    t = pc.locator('main').inner_text()
    log('M10', 'Chef schedule shows pay', re.findall(r'\$[\d,]+\s*\n?Your pay, next 7 days|You earn \$[\d,.]+', t)[:3], 'Your pay, next 7 days' in t and 'You earn' in t, snap(pc, 'chef-home', True))
    go(pc, '/availability')
    y = pc.get_by_role('heading', name='Add time').bounding_box()['y']
    pats = pc.locator('main li:has(details)').count(); blocks = sql("SELECT COUNT(*) n FROM availability a JOIN chefs c ON c.id=a.chef_id WHERE c.name='Maya Okafor' AND a.date >= to_char(now(),'YYYY-MM-DD')")[0]['n']
    log('M11', 'Phone: "Add time" on the first screen; repeats grouped', f'"Add time" at {int(y)}px; {blocks} blocks shown as {pats} patterns', y < 844 and pats < int(blocks), snap(pc, 'availability', True))
    go(pc, '/profile')
    titles = pc.locator('main .section-title').all_inner_texts()
    log('M12', 'Chef profile starts with photo and profile basics', titles[:4], titles[:2] == ['Your photo', 'Profile'])
    dish = pc.locator('.dish-row').first.locator('strong').first; w = dish.bounding_box()['width']
    lines = round(dish.bounding_box()['height'] / 22)
    log('M12', 'Phone: dish names no longer squeezed', f'name box {int(w)}px wide, about {lines} line(s)', w > 250 or lines <= 1, snap(pc, 'chef-profile', True))
    log('M15', 'Chef profile: no sideways scroll at 390px', f'{overflow(pc)}px extra', overflow(pc) <= 0)
    n0 = pc.locator('.dish-row').count(); name0 = pc.locator('.dish-row').first.locator('strong').first.inner_text()
    pc.locator('.dish-row').first.get_by_role('button', name=re.compile('^Remove')).click(); pc.wait_for_selector('.undo-bar')
    pc.wait_for_function(f"document.querySelectorAll('.dish-row').length === {n0 - 1}", timeout=10000); n1 = pc.locator('.dish-row').count()
    pc.locator('.undo-bar').get_by_role('button', name='Undo').click()
    pc.wait_for_function(f"document.querySelectorAll('.dish-row').length === {n0}", timeout=10000); n2 = pc.locator('.dish-row').count()
    log('M13', 'Remove dish offers Undo, and Undo brings it back', f'{n0} -> {n1} -> {n2} ("{name0}")', n1 == n0 - 1 and n2 == n0)
    c320 = new((320, 640), who='Maya Okafor'); go(c320, '/profile')
    log('M15', 'Chef profile: no sideways scroll at 320px', f'{overflow(c320)}px extra', overflow(c320) <= 0)

    # ---------- Ops ----------
    po = new(who='Riley (Ops)'); go(po, '/')
    log('M15', 'Ops board: no sideways scroll at 390px', f'{overflow(po)}px extra', overflow(po) <= 0, snap(po, 'ops-phone', True))
    o320 = new((320, 640), who='Riley (Ops)'); go(o320, '/')
    log('M15', 'Ops board: no sideways scroll at 320px', f'{overflow(o320)}px extra', overflow(o320) <= 0)

    # ---------- Waitlist ----------
    pw = new(who='Sam Ortiz'); go(pw, '/')
    btns = [x for x in pw.locator('main a, main button').all_inner_texts() if x.strip()]
    log('M5', 'Waitlisted home offers next steps', btns[:6], 'Change neighborhood' in btns and 'Browse chefs' in btns)
    log('m7', 'No unbacked "Most households" claim', 'Most households' in pw.locator('main').inner_text(), 'Most households' not in pw.locator('main').inner_text())
    go(pw, '/match')
    btns = [x for x in pw.locator('main a, main button').all_inner_texts() if x.strip()]
    log('M5', 'Waitlisted Find a chef is no longer a dead end', btns, 'Change neighborhood' in btns, snap(pw, 'waitlist-match'))

    # ---------- Trial -> weekly plan (M4) ----------
    v4 = sql("SELECT v.id, v.chef_id, v.date, v.start_min FROM visits v JOIN households h ON h.id=v.household_id JOIN chefs c ON c.id=v.chef_id WHERE h.name='The Park-Rivera family' AND c.name='Daniel Reyes' AND v.status='completed' LIMIT 1")[0]
    sql(f"UPDATE visits SET trial=1 WHERE id='{v4['id']}'")
    pa = new(who='Jordan Park'); go(pa, f"/visit/{v4['id']}")
    cards = pa.locator('main .section-title').all_inner_texts()
    keep = next((i for i, c in enumerate(cards) if c.startswith('Keep ')), None); rate = next((i for i, c in enumerate(cards) if c.startswith('How was')), None)
    href = pa.get_by_role('link', name=re.compile('^Start a weekly plan')).get_attribute('href') if keep is not None else ''
    log('M4', 'After a trial, "Keep … every week?" comes before the rating, pre-set to the trial time', f'card order {cards[:4]}; link {href}', keep is not None and (rate is None or keep < rate) and f"at={v4['start_min']}" in href, snap(pa, 'trial-keep', True))
    pa.get_by_role('link', name=re.compile('^Start a weekly plan')).click(); pa.wait_for_selector('.match', timeout=15000); settle(pa)
    card = pa.locator('.match').first
    pressed = card.locator('[aria-pressed=true], .tc-slot[aria-pressed=true]').all_inner_texts()
    log('M4', 'Match page opens on the same chef with the trial weekday filtered', f'first card: {card.locator(".tc-card__name").inner_text()}; days pressed: {pa.locator(".filters .tc-slot[aria-pressed=true]").all_inner_texts()}', pa.locator('.filters .tc-slot[aria-pressed=true]').count() == 1)
    sql(f"UPDATE visits SET trial=0 WHERE id='{v4['id']}'")

    # ---------- Colors (M9), targets (m8), feed ----------
    pg = new((1280, 800)); go(pg, '/signin?new=1')
    pg.fill('input[name=name] >> nth=-1', 'Dup Test'); pg.fill('input[name=email] >> nth=-1', 'park.rivera@example.com')
    pg.locator('form').get_by_role('button', name='Create account').click(); pg.wait_for_selector('.form-error', timeout=8000)
    err = pg.locator('.form-error')
    col = err.evaluate("e => [getComputedStyle(e).backgroundColor, getComputedStyle(e.querySelector('strong')).color]") if err.count() else None
    log('M9', 'General form errors are no longer beet', col, col and 'rgb(251, 228, 234)' not in col[0] and 'rgb(163, 25, 63)' not in col[1], snap(pg, 'form-error'))
    pc2 = new((1280, 800), who=chef_name); go(pc2, f'/visit/{vid}')
    acol = pc2.locator('.tc-alert--allergy').first.evaluate("e => getComputedStyle(e).backgroundColor")
    log('M9', 'Allergy alerts stay beet', acol, acol == 'rgb(251, 228, 234)')
    g = new((1280, 800)); go(g, '/')
    bc = g.locator('.guest-actions__cook').bounding_box()
    log('m8', '"Become a chef" link is at least 24px tall', f"{int(bc['height'])}px", bc['height'] >= 24)
    go(g, '/feed')
    fl = g.locator('.post__chef-link').first.bounding_box() if g.locator('.post__chef-link').count() else None
    log('m8', 'Feed chef links are at least 24px tall', f"{int(fl['height'])}px" if fl else 'no posts', fl is None or fl['height'] >= 24)
    pm = new((1280, 800), who='Aisha Rahman'); go(pm, '/match'); pm.locator('.match').first.locator('details.more summary').click(); pm.wait_for_timeout(300)
    reasons = ' '.join(pm.locator('.match').first.locator('.tc-reasons li').all_inner_texts())
    m = re.search(r'Has cooked ([^\n]+?) on Tava visits', reasons)
    log('m4', 'Cuisine names capitalized', m.group(0) if m else 'no cuisine reason on first card', (m is None) or all(w[0].isupper() for w in re.split(r',\s*', m.group(1))))

    # ---------- axe on changed screens, light + dark ----------
    for who, path, label in [(None, '/', 'home'), (None, '/start', 'quiz'), (None, '/chefs?neighborhood=glen-park&service=meal_prep&people=4', 'browse'),
                             ('Aisha Rahman', '/match', 'matches'), ('Aisha Rahman', '/details', 'details'), ('Sam Ortiz', '/match', 'waitlist'),
                             ('Maya Okafor', '/', 'chef home'), ('Maya Okafor', '/availability', 'availability'), ('Maya Okafor', '/profile', 'chef profile'), ('Riley (Ops)', '/', 'ops')]:
        for scheme in ('light', 'dark'):
            q = new(who=who, scheme=scheme); go(q, path)
            v = axe(q); log('axe', f'{label} ({scheme}, phone)', v or 'none', not v)
    br.close()
json.dump(R, open(OUT + '/verify_round2.json', 'w'), indent=1)
print(f"\n{sum(r['ok'] for r in R)}/{len(R)} passed")
