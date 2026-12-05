# Round-2 interaction checks: the gaps the sweep, e2e journeys, verify_fixes and verify_features don't cover.
# One row per check -> results2/flows2.jsonl (appended as it goes). Fictional data only.
import os
AXE_PATH = os.environ.get('AXE_PATH', 'node_modules/axe-core/axe.min.js')
import json, time, re, os, sys
from playwright.sync_api import sync_playwright

B = 'http://localhost:5174'
OUT = 'tests/audit/out/results2'
os.makedirs(OUT + '/flows2', exist_ok=True)
RUN = str(int(time.time()))[-6:]
JL = OUT + '/flows2.jsonl'
ONLY = sys.argv[1:]

def log(fid, check, actual, ok, note='', shot=None):
    row = {'id': fid, 'check': check, 'actual': actual, 'ok': ok, 'note': note, 'shot': shot}
    open(JL, 'a').write(json.dumps(row) + '\n')
    print(('PASS ' if ok else 'FAIL ') + f'[{fid}] {check} -> {actual}' + (f'  !! {note}' if note else ''), flush=True)

def snap(pg, n):
    p = f'flows2/{n}.png'; pg.screenshot(path=f'{OUT}/{p}', full_page=False); return p

def money(t):
    m = re.search(r'\$[\d,]+(\.\d\d)?', t or ''); return m.group(0) if m else None

def settle(pg):
    try: pg.wait_for_selector('main h1', timeout=20000)
    except Exception: pass
    pg.wait_for_timeout(700)

with sync_playwright() as p:
    br = p.chromium.launch()
    def new(vp=(390, 844), who=None, scheme='light'):
        c = br.new_context(viewport={'width': vp[0], 'height': vp[1]}, color_scheme=scheme, is_mobile=vp[0] < 768, has_touch=vp[0] < 768)
        pg = c.new_page(); pg.errs = []
        pg.on('console', lambda m: pg.errs.append(m.text) if m.type == 'error' else None)
        pg.on('pageerror', lambda e: pg.errs.append(str(e)))
        if who:
            uid = next(a['id'] for a in c.request.get(B + '/api/accounts').json() if a['name'] == who)
            r = c.request.post(B + '/api/session', data=json.dumps({'user_id': uid}), headers={'Content-Type': 'application/json', 'Origin': B})
            assert r.ok, r.status
        return pg
    def run(fid, fn):
        if ONLY and fid not in ONLY: return
        try: fn()
        except Exception as e: log(fid, 'flow crashed', f'{type(e).__name__}: {str(e).splitlines()[0][:160]}', False)

    # A. Timed journey: phone visitor -> quiz -> matches -> account -> booked trial
    def a():
        pg = new(); t0 = time.time(); steps = {'taps': 0, 'typed': 0}
        pg.goto(B + '/', wait_until='load'); settle(pg)
        pg.locator('.hero__quiz a').click(); steps['taps'] += 1; settle(pg)
        pg.locator('.check-chip:has-text("peanuts")').first.click(); steps['taps'] += 1
        pg.get_by_role('button', name='See my matches').click(); steps['taps'] += 1
        pg.wait_for_selector('.match', timeout=15000)
        t_matches = time.time() - t0
        pg.locator('.match').first.get_by_role('button', name='Book one trial').click(); steps['taps'] += 1
        pg.wait_for_selector('input[name=email]')
        pg.fill('input[name=name] >> nth=-1', 'Flow Visitor'); pg.fill('input[name=email] >> nth=-1', f'flow{RUN}@example.com'); steps['typed'] += 2
        pg.locator('form').get_by_role('button', name='Create account').click(); steps['taps'] += 1
        pg.wait_for_selector('.match', timeout=15000)
        pg.locator('.match', has=pg.get_by_role('button', name='Book one trial')).first.get_by_role('button', name='Book one trial').click(); steps['taps'] += 1
        pg.wait_for_selector('dialog[open]')
        dlg = pg.locator('dialog[open]').inner_text()
        pg.fill('dialog[open] input[name=address]', '1 Example St'); steps['typed'] += 1
        pg.get_by_role('button', name='Book trial').click(); steps['taps'] += 1
        pg.wait_for_url('**/visit/**', timeout=15000)
        total = time.time() - t0
        log('A', 'Phone visitor: home -> quiz -> matches -> account -> booked trial',
            f"{steps['taps']} taps, {steps['typed']} fields typed, {total:.0f}s scripted ({t_matches:.0f}s to priced matches)", True,
            'Scripted time on a local dev server; real users read and decide, so treat counts, not seconds, as the measure', snap(pg, 'a-booked'))
        log('A', 'Booking sheet asks only for address (other answers carried from the quiz)', dlg.replace('\n', ' | ')[:220], 'address' in dlg.lower())
        log('A', 'No console errors on the journey', pg.errs or 'none', not pg.errs)
    run('A', a)

    # B. Search carries into the quiz
    def b():
        pg = new(); pg.goto(B + '/', wait_until='load'); settle(pg)
        pg.select_option('.service-select select', 'meal_prep_dinner')
        pg.select_option('.search-card select >> nth=1', 'glen-park')
        pg.get_by_role('button', name='See chefs and prices').click(); pg.wait_for_selector('.chef-tile')
        pg.get_by_role('link', name='Find my match').click(); settle(pg)
        hood = pg.locator('.quiz__form select').first.input_value()
        tier = pg.locator('input[name=tier]:checked').evaluate('e => e.closest("label").innerText.split("\\n")[0]')
        log('B', 'Quiz keeps the neighborhood and service picked on the home page', f'neighborhood={hood}, service={tier}', hood == 'glen-park' and 'dinner' in tier.lower(), snap(pg, 'b-quiz-prefill'))
        ppl = pg.locator('.quiz__form input[type=number]').input_value()
        browse_note = 'Browse prices assume 2 people'
        log('B', 'Quiz people count matches the browse page assumption (2)', f'quiz default={ppl}', ppl == '2',
            'Browse and profile prices are for 2 people; the quiz starts at 1, so the same chef shows a different price')
    run('B', b)

    # C. People field: can a phone user change 1 to 4 normally?
    def c():
        pg = new(); pg.goto(B + '/start', wait_until='load'); settle(pg)
        f = pg.locator('.quiz__form input[type=number]')
        f.click(); pg.keyboard.press('End'); pg.keyboard.press('Backspace'); pg.keyboard.type('4')
        v1 = f.input_value()
        f.fill(''); v2 = f.input_value()
        log('C', 'People field: tap, backspace, type 4', f'value becomes {v1!r}; clearing gives {v2!r}', v1 == '4',
            'The field snaps back to 1 when emptied, so backspace then 4 gives 14' if v1 != '4' else '')
    run('C', c)

    # D. One price everywhere for the same chef, service, area and people (2)
    def d():
        pg = new(); pg.goto(B + '/chefs?neighborhood=glen-park&service=meal_prep', wait_until='load'); settle(pg)
        tile = pg.locator('.chef-tile').first; name = tile.locator('.chef-tile__head').inner_text().split('\n')[1].strip() if tile.locator('.chef-tile__head').inner_text().split('\n')[0].strip().isupper() and len(tile.locator('.chef-tile__head').inner_text().split('\n')[0].strip())<=3 else tile.locator('.chef-tile__head').inner_text().split('\n')[0].strip()
        p_tile = money(tile.locator('.price-line').inner_text())
        tile.click(); settle(pg)
        p_prof = money(pg.locator('main .price-line').first.inner_text())
        pg.goto(B + '/start', wait_until='load'); settle(pg)
        pg.select_option('.quiz__form select', 'glen-park')
        pg.locator('.quiz__form input[type=number]').fill('2')
        pg.locator('label.choice:has-text("Weekly meal prep")').first.click()
        pg.get_by_role('button', name='See my matches').click(); pg.wait_for_selector('.match', timeout=15000)
        card = pg.locator('.match', has_text=name).first
        p_quiz = money(card.locator('.price-line').inner_text()) if card.count() else 'not listed'
        card.get_by_role('button', name='Book one trial').click(); pg.wait_for_selector('input[name=email]')
        pg.fill('input[name=name] >> nth=-1', 'Price Check'); pg.fill('input[name=email] >> nth=-1', f'price{RUN}@example.com')
        pg.locator('form').get_by_role('button', name='Create account').click(); pg.wait_for_selector('.match', timeout=15000)
        mc = pg.locator('.match', has_text=name).first
        p_match = money(mc.locator('.price-line').inner_text())
        mc.get_by_role('button', name='Book one trial').click(); pg.wait_for_selector('dialog[open]')
        p_sheet = money(pg.locator('dialog[open] .lines .total').inner_text())
        pg.locator('dialog[open] input[name=reliability]').check(); pg.wait_for_timeout(200)
        p_sheet_b = money(pg.locator('dialog[open] .lines .total').inner_text())
        rows = pg.locator('dialog[open] .lines tr').all_inner_texts()
        pg.locator('dialog[open] input[name=reliability]').uncheck()
        pg.fill('dialog[open] input[name=address]', '2 Example St'); pg.get_by_role('button', name='Book trial').click()
        pg.wait_for_url('**/visit/**', timeout=15000); settle(pg)
        vrows = pg.locator('main .lines tr').all_inner_texts()
        nums = [float(money(r).replace('$', '').replace(',', '')) for r in vrows if money(r)]
        p_visit = f'${sum(nums):,.2f}' if nums else None
        vals = {'browse tile': p_tile, 'profile': p_prof, 'quiz result': p_quiz, 'match card': p_match, 'booking sheet': p_sheet}
        same = len({v for v in vals.values()}) == 1
        log('D', f'Same price for {name} (Glen Park, weekly meal prep, 2 people) on every screen', ', '.join(f'{k} {v}' for k, v in vals.items()), same, '' if same else 'Prices differ between screens', snap(pg, 'd-visit-money'))
        log('D', 'Backup add-on changes the booking-sheet total', f'{p_sheet} -> {p_sheet_b}', p_sheet != p_sheet_b, ' | '.join(r.replace('\t', ' ') for r in rows))
        nb = lambda s: float((s or '0').replace('$', '').replace(',', ''))
        log('D', 'Visit page lines add up to the booked price', f'visit lines sum {p_visit} vs booked {p_sheet}; lines: ' + ' | '.join(r.replace('\t', ' ') for r in vrows), abs(nb(p_visit) - nb(p_sheet)) < 0.01,
            'The visit page lists parts but shows no total to compare with what was booked')
        has_total = any(r.lower().startswith(('total', 'estimated total')) for r in vrows)
        log('D', 'Visit page shows a total', 'yes' if has_total else 'no total row', has_total)
    run('D', d)

    # E. Keyboard: skip link, tab count to the main action, focus visible, sheet Escape
    def e():
        pg = new((1280, 800)); pg.goto(B + '/', wait_until='load'); settle(pg)
        pg.keyboard.press('Tab'); first = pg.evaluate('document.activeElement.innerText')
        log('E', 'First Tab lands on "Skip to content"', repr(first), 'Skip' in first)
        n = 1
        while n < 60:
            pg.keyboard.press('Tab'); n += 1
            if 'See chefs and prices' in (pg.evaluate('document.activeElement.innerText') or ''): break
        log('E', 'Tab presses from top to "See chefs and prices" (desktop)', f'{n}', n <= 12)
        pg.goto(B + '/start', wait_until='load'); settle(pg)
        for i in range(40):
            pg.keyboard.press('Tab')
            if pg.evaluate("document.activeElement.closest('label.check-chip') !== null"): break
        chip = pg.evaluate("""() => { const el = document.activeElement; const l = el.closest('label'); const s = getComputedStyle(l);
          return {label: l.innerText, outline: s.outlineStyle + ' ' + s.outlineWidth, shadow: s.boxShadow.slice(0, 60)}; }""")
        pg.keyboard.press('Space'); on = pg.evaluate('document.activeElement.checked')
        visible = chip['outline'].split()[0] != 'none' or chip['shadow'] != 'none'
        log('E', 'Allergy chip shows focus and toggles with Space', f"{chip['label']}: outline {chip['outline']}, shadow {chip['shadow'][:30]}; checked={on}", visible and on, snap(pg, 'e-chip-focus'))
        pg2 = new((1280, 800), who='Aisha Rahman'); pg2.goto(B + '/match', wait_until='load'); pg2.wait_for_selector('.match')
        btn = pg2.locator('.match').first.get_by_role('button', name='Book one trial'); btn.focus(); pg2.keyboard.press('Enter'); pg2.wait_for_selector('dialog[open]')
        inside = pg2.evaluate("document.activeElement.closest('dialog') !== null")
        pg2.keyboard.press('Escape'); pg2.wait_for_timeout(300)
        closed = pg2.locator('dialog[open]').count() == 0
        back = pg2.evaluate("document.activeElement.innerText")
        log('E', 'Booking sheet: focus moves in, Escape closes, focus returns to the button', f'focus inside={inside}, closed={closed}, focus now on {back!r}', inside and closed and 'Book one trial' in back)
    run('E', e)

    # F. Errors and edge cases
    def f():
        pg = new(); pg.goto(B + '/login/expired-or-fake', wait_until='load'); settle(pg)
        t = pg.locator('main').inner_text()
        log('F', 'Old or fake sign-in link', t.replace('\n', ' | ')[:160], 'sign in' in t.lower() or 'expired' in t.lower(), shot=snap(pg, 'f-bad-link'))
        pg.goto(B + '/start', wait_until='load'); settle(pg)
        pg.context.set_offline(True)
        pg.get_by_role('button', name='See my matches').click(); pg.wait_for_timeout(2500)
        msg = pg.locator('[role=alert], .danger-text, .toast').all_inner_texts()
        log('F', 'Offline: tap "See my matches"', msg or 'no message shown', bool(msg), '' if msg else 'Nothing tells the person the request failed', snap(pg, 'f-offline'))
        pg.context.set_offline(False)
        pg.goto(B + '/start', wait_until='load'); settle(pg)
        pg.select_option('.quiz__form select', 'pacific-heights'); pg.wait_for_timeout(300)
        wl = pg.locator('.tc-status, .cover-status, main').first.inner_text()
        pg.get_by_role('button', name='See my matches').click(); pg.wait_for_timeout(2000)
        after = pg.locator('main').inner_text()
        log('F', 'Quiz outside the pilot area', 'warning shown' if "not cooking there yet" in wl else 'no warning', "not cooking there yet" in wl, after[-200:].replace('\n', ' | '), snap(pg, 'f-waitlist-quiz'))
        hp = new(who='Sam Ortiz'); hp.goto(B + '/match', wait_until='load'); settle(hp)
        links = hp.locator('main a, main button').count()
        log('F', 'Waitlisted household on Find a chef: any next step?', f'{links} links or buttons on the page', links > 0,
            'Dead end: no way to change area, browse chefs or see when the pilot expands', snap(hp, 'f-waitlist-match'))
    run('F', f)

    # G. Household plan controls and chef controls ask before destructive actions
    def g():
        pg = new(who='Jordan Park'); pg.goto(B + '/', wait_until='load'); settle(pg)
        pg.get_by_role('button', name='End plan').click(); pg.wait_for_timeout(400)
        dlg = pg.locator('dialog[open]').inner_text() if pg.locator('dialog[open]').count() else ''
        log('G', 'End plan asks first', dlg.replace('\n', ' | ')[:200] or 'no confirmation', bool(dlg), shot=snap(pg, 'g-end-plan'))
        if dlg: pg.keyboard.press('Escape')
        pc = new(who='Maya Okafor'); pc.goto(B + '/profile', wait_until='load'); settle(pc)
        before = pc.locator('.dish-row').count()
        pc.locator('.dish-row').first.get_by_role('button', name='Remove').click(); pc.wait_for_timeout(600)
        asked = pc.locator('dialog[open]').count() > 0
        after = pc.locator('.dish-row').count()
        log('G', 'Removing a dish asks first (or offers undo)', f'confirm={asked}, dishes {before} -> {after}', asked or 'Undo' in pc.locator('body').inner_text(), '' if asked else 'One tap deletes a dish with no confirm or undo')
        if asked: pc.keyboard.press('Escape')
        pc.goto(B + '/availability', wait_until='load'); settle(pc)
        rows = pc.locator('main li, main .list > *').count()
        y = pc.get_by_role('heading', name='Add time').bounding_box()
        log('G', 'Availability: where is "Add time"?', f'{rows} rows listed; "Add time" starts at {int(y["y"])}px on a 844px phone screen', y['y'] < 844 * 1.5,
            'Chefs scroll past every upcoming block to add time; blocks are not grouped by week')
        pc.goto(B + '/', wait_until='load'); settle(pc)
        txt = pc.locator('main').inner_text()
        log('G', 'Chef schedule shows what the chef will earn', 'earnings shown' if re.search(r'earn|payout|you.?ll make', txt, re.I) else 'no earnings anywhere on the schedule', bool(re.search(r'earn|payout', txt, re.I)))
    run('G', g)

    # H. Trust labels vs. what is actually checked
    def h():
        pg = new(); pg.goto(B + '/chefs?neighborhood=glen-park&service=meal_prep', wait_until='load'); settle(pg)
        tile = pg.locator('.chef-tile').first; tb = tile.inner_text(); tile.click(); settle(pg)
        prof = pg.locator('main').inner_text()
        log('H', 'Same checks shown on browse tile and profile', f"tile: {'Background' in tb}, profile: {'BACKGROUND' in prof.upper()}",
            ('Background' in tb) == ('BACKGROUND' in prof.upper()), 'The tile drops "Background checked" that the profile shows')
        log('H', 'Allergy wording on profiles', 'says "Trained for allergy-safe kitchens"' if 'Trained for allergy' in prof else 'other wording', 'Trained for allergy' not in prof,
            'Allergies are chosen by the chef; nothing yet proves training (Backlog #8)')
    run('H', h)

    # I. Rate limit message (last: it uses up the guest allowance for a minute)
    def i():
        c = br.new_context()
        for k in range(31):
            r = c.request.post(B + '/api/auth/link', data=json.dumps({'email': f'nobody{k}{RUN}@example.com'}), headers={'Content-Type': 'application/json', 'Origin': B})
        pg = c.new_page(); pg.goto(B + '/signin', wait_until='load'); settle(pg)
        pg.fill('input[name=email]', f'late{RUN}@example.com'); pg.locator('form').get_by_role('button', name=re.compile('Email me|Send|Sign in', re.I)).last.click()
        pg.wait_for_timeout(1500)
        msg = ' | '.join(pg.locator('[role=alert], .danger-text, .toast').all_inner_texts())
        log('I', 'Too many sign-in attempts: what the person sees', msg or f'no message (last API status {r.status})', bool(msg) and 'minute' in msg.lower(), shot=snap(pg, 'i-rate-limit'))
    run('I', i)
    br.close()
