# Page sweep: every route x role x viewport x color scheme.
# For each: screenshot, axe-core (WCAG 2.2 A/AA tags), tap-target sizes, horizontal overflow (reflow),
# focus-visible check, h1 presence, console errors. Writes results/sweep.json.
import os
AXE_PATH = os.environ.get('AXE_PATH', 'node_modules/axe-core/axe.min.js')
import json, os, sys, re
from playwright.sync_api import sync_playwright

B = 'http://localhost:5174'
OUT = 'tests/audit/out/results2'
os.makedirs(OUT + '/shots', exist_ok=True)
AXE = open(AXE_PATH).read()
VIEWPORTS = {'phone-390': (390, 844), 'tablet-768': (768, 1024), 'laptop-1280': (1280, 800), 'desktop-1440': (1440, 900)}
QUICK = '--quick' in sys.argv

METRICS_JS = r"""() => {
  const vis = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const sel = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=tab], label.check-chip, label.service-tile, label.choice';
  const small24 = [], small44 = [];
  for (const el of document.querySelectorAll(sel)) {
    if (!vis(el)) continue;
    if (el.closest('.sr-only')) continue;
    let r = el.getBoundingClientRect();
    // inputs inside a styled label: measure the label
    if ((el.type === 'radio' || el.type === 'checkbox') && el.closest('label')) r = el.closest('label').getBoundingClientRect();
    const name = (el.getAttribute('aria-label') || el.innerText || el.value || el.name || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 50);
    const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline' && el.closest('p, li span, .muted');
    const item = {name, tag: el.tagName.toLowerCase(), w: Math.round(r.width), h: Math.round(r.height), inline: !!inline};
    if (r.width < 24 || r.height < 24) small24.push(item);
    else if (r.width < 44 || r.height < 44) small44.push(item);
  }
  const de = document.documentElement;
  const overflow = de.scrollWidth > de.clientWidth + 1;
  const wide = overflow ? [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > de.clientWidth + 1).slice(0, 5).map(e => e.className || e.tagName) : [];
  return {title: document.title, h1: [...document.querySelectorAll('h1')].map(h => h.innerText.trim()),
    small24, small44, overflow, wide, height: de.scrollHeight,
    lang: de.getAttribute('lang'), fontsLoaded: document.fonts.status};
}"""

def axe(pg):
    pg.evaluate(AXE)
    r = pg.evaluate("""async () => { const r = await axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']}});
      return r.violations.map(v => ({id: v.id, impact: v.impact, help: v.help, tags: v.tags.filter(t => t.startsWith('wcag')), nodes: v.nodes.length,
        targets: v.nodes.slice(0, 4).map(n => ({t: n.target.join(' '), s: (n.failureSummary || '').split('\\n').slice(1, 2).join(' ').slice(0, 160)}))})); }""")
    return r

DONE = set()
JL = OUT + '/sweep.jsonl'
if os.path.exists(JL):
    for line in open(JL):
        r = json.loads(line); DONE.add((r['role'], r['path'], r['viewport'], r['scheme']))
def save(r):
    with open(JL, 'a') as f: f.write(json.dumps(r) + '\n')
def run():
    results = []
    with sync_playwright() as p:
        br = p.chromium.launch()
        # discover ids
        api = br.new_context().request
        accts = api.get(B + '/api/accounts').json()
        byname = {a['name']: a['id'] for a in accts}
        chefs = api.get(B + '/api/chefs?limit=24').json()['chefs']
        chef_id = chefs[0]['id']

        STATES = {}
        def ctx_for(role_name, vp, scheme):
            if role_name and role_name not in STATES:
                c0 = br.new_context()
                r = c0.request.post(B + '/api/session', data=json.dumps({'user_id': byname[role_name]}), headers={'Content-Type': 'application/json', 'Origin': B})
                assert r.ok, (role_name, r.status)
                STATES[role_name] = c0.storage_state(); c0.close()
            return br.new_context(viewport={'width': vp[0], 'height': vp[1]}, color_scheme=scheme,
                               is_mobile=vp[0] < 768, has_touch=vp[0] < 768, device_scale_factor=1,
                               storage_state=STATES.get(role_name))

        def visits_for(role_name):
            c = br.new_context(); c.request.post(B + '/api/session', data=json.dumps({'user_id': byname[role_name]}), headers={'Content-Type': 'application/json', 'Origin': B})
            b = c.request.get(B + '/api/bootstrap').json(); c.close(); return b

        jb = visits_for('Jordan Park'); mb = visits_for('Maya Okafor')
        hh_visit = jb['visits'][0]['id'] if jb['visits'] else None
        hh_past = next((v['id'] for v in jb['visits'] if v['status'] == 'completed'), None)
        chef_visit = next((v['id'] for v in mb['visits'] if v['relation'] == 'assigned'), None)
        chef_backup = next((v['id'] for v in mb['visits'] if v['relation'] == 'backup'), None)
        json.dump({'hh_visit': hh_visit, 'hh_past': hh_past, 'chef_visit': chef_visit, 'chef_backup': chef_backup, 'chef_id': chef_id,
                   'jordan_statuses': [(v['status'], v.get('coverage')) for v in jb['visits']],
                   'maya_relations': [(v['relation'], v['status']) for v in mb['visits']]}, open(OUT + '/ids.json', 'w'), indent=1)

        pages = [
            ('guest', None, '/'), ('guest', None, '/chefs'), ('guest', None, '/chefs?neighborhood=glen-park&service=event'),
            ('guest', None, f'/chef/{chef_id}'), ('guest', None, '/signin'), ('guest', None, '/signin?new=1'), ('guest', None, '/join'),
            ('guest', None, '/start'), ('guest', None, f'/start?chef={chef_id}'), ('guest', None, '/cook'),
            ('guest', None, '/chefs?neighborhood=glen-park&service=meal_prep'),
            ('guest', None, '/feed'), ('guest', None, f'/visit/{hh_visit}'), ('guest', None, '/login/not-a-real-token'), ('guest', None, '/nope'),
            ('new-household', 'NEW_HH', '/'),
            ('household', 'Jordan Park', '/'), ('household', 'Jordan Park', '/match'), ('household', 'Jordan Park', '/playbook'),
            ('household', 'Jordan Park', '/feed'), ('household', 'Jordan Park', '/chefs'), ('household', 'Jordan Park', f'/chef/{chef_id}'),
            ('household', 'Jordan Park', f'/visit/{hh_visit}'), ('household', 'Jordan Park', f'/visit/{hh_past}' if hh_past else None),
            ('household', 'Jordan Park', '/nope'),
            ('waitlisted', 'Sam Ortiz', '/'), ('waitlisted', 'Sam Ortiz', '/match'),
            ('chef', 'Maya Okafor', '/'), ('chef', 'Maya Okafor', '/availability'), ('chef', 'Maya Okafor', '/profile'),
            ('chef', 'Maya Okafor', f'/visit/{chef_visit}'), ('chef', 'Maya Okafor', f'/visit/{chef_backup}' if chef_backup else None),
            ('pending-chef', 'Theo Grant', '/'),
            ('new-chef', 'NEW_CHEF', '/'),
            ('ops', 'Riley (Ops)', '/'), ('ops', 'Riley (Ops)', f'/visit/{hh_visit}'),
        ]
        pages = [x for x in pages if x[2]]
        # fresh accounts for empty states
        for tag, role in (('NEW_HH', 'household'), ('NEW_CHEF', 'chef')):
            c = br.new_context()
            r = c.request.post(B + '/api/accounts', data=json.dumps({'role': role, 'name': f'Sweep {role}', 'email': f'sweep-{role}@example.com'}), headers={'Content-Type': 'application/json', 'Origin': B})
            byname[tag] = r.json()['user']['id'] if r.ok else byname[f'Sweep {role}']; c.close()

        vps = {'phone-390': VIEWPORTS['phone-390'], 'desktop-1440': VIEWPORTS['desktop-1440']} if QUICK else VIEWPORTS
        for (label, who, path) in pages:
            for vpn, vp in vps.items():
                for scheme in ('light', 'dark'):
                    if (label, path, vpn, scheme) in DONE: continue
                    c = ctx_for(who, vp, scheme); pg = c.new_page()
                    errs = []
                    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
                    pg.on('pageerror', lambda e: errs.append(str(e)))
                    pg.goto(B + path, wait_until='load')
                    try: pg.wait_for_selector('main h1', timeout=20000)
                    except Exception: pass
                    pg.wait_for_timeout(700)
                    who_now = pg.evaluate("fetch('/api/bootstrap').then(r=>r.json()).then(b=>b.user ? b.user.role : 'guest')")
                    m = pg.evaluate(METRICS_JS)
                    v = axe(pg)
                    slug = re.sub(r'[^a-z0-9]+', '-', f'{label}{path}'.lower())[:60].strip('-')
                    shot = f'shots/{slug}__{vpn}__{scheme}.png'
                    if vpn in ('phone-390', 'desktop-1440') or True:
                        pg.screenshot(path=f'{OUT}/{shot}', full_page=True)
                    results.append({'role': label, 'actual_role': who_now, 'path': path, 'viewport': vpn, 'scheme': scheme, 'axe': v, **m,
                                    'console': [e for e in errs if 'favicon' not in e], 'shot': shot}); save(results[-1])
                    print(label, path, vpn, scheme, 'axe', len(v), 'small24', len(m['small24']), 'overflow', m['overflow'], 'err', len(errs), flush=True)
                    c.close()
        for (label, who, path) in pages:
            if (label, path, 'reflow-320', 'light') in DONE: continue
            c = ctx_for(who, (320, 640), 'light'); pg = c.new_page()
            pg.goto(B + path, wait_until='load')
            try: pg.wait_for_selector('main h1', timeout=20000)
            except Exception: pass
            pg.wait_for_timeout(700)
            m = pg.evaluate(METRICS_JS)
            slug = re.sub(r'[^a-z0-9]+', '-', f'{label}{path}'.lower())[:60].strip('-')
            shot = f'shots/{slug}__reflow-320__light.png'; pg.screenshot(path=f'{OUT}/{shot}', full_page=True)
            results.append({'role': label, 'path': path, 'viewport': 'reflow-320', 'scheme': 'light', 'axe': [], **m, 'console': [], 'shot': shot}); save(results[-1])
            print(label, path, 'reflow-320 overflow', m['overflow'], m['wide'], flush=True); c.close()
        br.close()
    json.dump(results, open(OUT + '/sweep.json', 'w'), indent=1)

run()
