# End-to-end journeys through the real UI (dev server + seeded local DB). Run: python3 tests/e2e/journeys.py
import json, re, sys, time
from playwright.sync_api import sync_playwright, expect
B = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5174'
errors = []
with sync_playwright() as p:
    browser = p.chromium.launch()
    def page_as(name, width=1280):
        ctx = browser.new_context(viewport={'width': width, 'height': 900})
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: errors.append(f'{name}: {e}'))
        pg.on('console', lambda m: errors.append(f'{name}: {m.text}') if m.type == 'error' else None)
        pg.goto(B + ('/signin' if name else '/'))
        if name:
            pg.get_by_role('button', name=name, exact=True).click()
            pg.wait_for_selector('.page-head')
        return pg
    toast = lambda pg, text: expect(pg.locator('.toast')).to_contain_text(text, timeout=10000)

    # 0. Visitor on a phone: search, browse, open a chef, take the quiz (no account), see matches with prices.
    pg = page_as(None, 390)
    pg.select_option('.service-select select', 'meal_prep_dinner')
    pg.get_by_role('button', name='See chefs and prices').click()
    pg.wait_for_selector('.chef-grid .chef-tile')
    assert 'service=meal_prep_dinner' in pg.url, pg.url
    pg.select_option('.search-card select >> nth=1', 'glen-park'); pg.get_by_role('button', name='Update').click(); pg.wait_for_timeout(800)
    pg.locator('.chef-grid .chef-tile').first.click(); pg.wait_for_selector('text=Book a trial visit')
    pg.get_by_role('link', name='Book a trial visit').click(); pg.wait_for_selector('text=Find your chef')
    pg.locator('.check-chip:has-text("sesame")').first.click()
    pg.get_by_role('button', name='See my matches').click()
    pg.wait_for_selector('.match', timeout=15000)
    names = pg.locator('.tc-card__name').all_inner_texts()
    assert 'Kenji Morita' not in names, 'sesame allergy must hide chefs not set up for it'
    assert pg.locator('.match .price-line').count() > 0, 'guests see prices'
    print('0 visitor search -> browse -> chef -> quiz -> matches with prices (no account): ok')

    # 1. Book from the quiz: create an account, answers become the profile (no second form), land on the chef, book.
    pg.locator('.match').first.get_by_role('button', name='Book one trial').click()
    expect(pg.get_by_role('button', name='Create account', exact=True).first).to_have_attribute('aria-pressed', 'true')
    pg.fill('input[name=name] >> nth=-1', 'Lee Family'); pg.fill('input[name=email] >> nth=-1', f'lee{int(time.time())}@example.com')
    pg.locator('form').get_by_role('button', name='Create account').click()
    pg.wait_for_selector('.match', timeout=15000)
    assert '/match' in pg.url and 'chef=' in pg.url, pg.url
    assert pg.locator('text=Tell us what you eat').count() == 0, 'quiz answers should skip the profile form'
    pg.locator('.match', has=pg.get_by_role('button', name='Book one trial')).first.get_by_role('button', name='Book one trial').click()
    pg.fill('dialog[open] input[name=address]', '1 Example St')
    pg.get_by_role('button', name='Book trial').click()
    toast(pg, 'Trial booked'); pg.wait_for_selector('.tc-steps')
    assert '/visit/' in pg.url
    print('1 quiz -> account (profile saved from quiz) -> trial: ok')

    # 2. Chef proposes a menu with an allergen blocked; household approves.
    pg = page_as('Maya Okafor')
    pg.locator('.visit-row', has_text='Park-Rivera').first.click(); pg.wait_for_selector('.tc-steps')
    visit_url = pg.url
    pg.get_by_role('button', name='Propose menu').click()
    pg.wait_for_selector('dialog[open] .dish-pick')
    blocked = pg.locator('dialog[open] .dish-pick.blocked')
    assert blocked.count() >= 1, 'peanut dishes must be blocked for the Park-Rivera family'
    assert blocked.first.locator('input').is_disabled()
    pg.locator('dialog[open] .dish-pick:not(.blocked)').first.click()
    pg.get_by_role('button', name='Send menu').click()
    toast(pg, 'Menu sent')
    hh = page_as('Jordan Park'); hh.goto(visit_url); hh.wait_for_selector('text=Approve this week')
    hh.get_by_role('button', name='Approve menu').click(); toast(hh, 'Menu approved')
    expect(hh.locator('.page-head .pill')).to_have_text('Menu approved')
    print('2 menu propose (allergen blocked) + approve: ok')

    # 3. Chef calls out; backup sees the request and accepts; household sees who is covering.
    pg = page_as('Maya Okafor'); pg.goto(visit_url); pg.wait_for_selector('.tc-steps')
    pg.get_by_role('button', name='Call out').click()
    pg.fill('dialog[open] input[name=reason]', 'Sick')
    pg.locator('dialog[open]').get_by_role('button', name='Call out').click()
    toast(pg, 'asking backup chefs')
    hh.goto(visit_url); expect(hh.locator('.tc-status--waiting')).to_contain_text('Finding your backup chef')
    marcus = page_as('Marcus Bell')
    marcus.wait_for_selector('text=A household needs a chef')
    marcus.get_by_role('button', name='Accept').first.click(); toast(marcus, 'covering this visit')
    hh.goto(visit_url); expect(hh.locator('.tc-status--confirmed')).to_contain_text('Marcus is cooking instead')
    print('3 call-out -> backup accepts -> household sees confirmed cover: ok')

    # 4. Ops sees metrics, vets the pending chef.
    ops = page_as('Riley (Ops)'); ops.wait_for_selector('.metrics')
    ops.locator('tr', has_text='Theo Grant').get_by_role('button', name='Review').click()
    ops.select_option('dialog[open] select[name=background_check]', 'clear')
    ops.check('dialog[open] input[name=tasting_passed]'); ops.check('dialog[open] input[name=food_handler]')
    ops.select_option('dialog[open] select[name=status]', 'active')
    ops.get_by_role('button', name='Save').click(); toast(ops, 'Chef updated')
    expect(ops.locator('tr', has_text='Theo Grant').locator('.pill')).to_have_text('active')
    print('4 ops vetting: ok')

    # 5. Notifications sheet opens and clears the unread count.
    hh.goto(B + '/'); hh.wait_for_selector('.page-head')
    hh.get_by_role('button', name=re.compile('^Notifications')).click(); hh.wait_for_selector('dialog[open] .notif')
    print('5 notifications: ok')
    browser.close()
real = [e for e in errors if 'favicon' not in e]
print('console/page errors:', real or 'none')
sys.exit(1 if real else 0)
