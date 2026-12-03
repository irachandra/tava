import {TIERS, GROCERY_MODES, NEIGHBORHOODS, DIETS, ALLERGENS, CUISINES, CHECKLIST, ACTIVE_STATES, DAY_NAMES, money, clock, quote, allergenConflicts, weekday} from './domain.mjs';

// ---------- Basics ----------
const $ = (s, r = document) => r.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const state = {boot: null, route: 'home', param: null, cache: {}};
const dateLabel = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'});
const initials = n => esc(String(n || '?').replace(/[^\p{L}\s]/gu, '').split(/\s+/).filter(Boolean).map(p => p[0]).slice(0, 2).join('').toUpperCase() || '?');
const hood = k => NEIGHBORHOODS[k]?.name || k;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
const STATUS = {scheduled: ['Scheduled', 'grey'], menu_proposed: ['Menu to approve', 'amber'], menu_approved: ['Menu approved', ''], shopping: ['Shopping', 'peach'],
  cooking: ['Cooking', 'peach'], completed: ['Completed', ''], cancelled: ['Cancelled', 'grey'], uncovered: ['Needs a chef', 'red']};
const badge = s => `<span class="badge ${STATUS[s]?.[1] ?? ''}">${esc(STATUS[s]?.[0] || s)}</span>`;
const chips = (list, cls = '') => (list || []).length ? `<div class="chips">${list.map(x => `<span class="chip ${cls}">${esc(x)}</span>`).join('')}</div>` : '<span class="muted small">None</span>';
const empty = (title, body, action = '') => `<div class="empty"><strong>${esc(title)}</strong>${esc(body)}${action ? `<div style="margin-top:14px">${action}</div>` : ''}</div>`;

async function api(path, {method = 'GET', body} = {}) {
  const r = await fetch('/api/' + path, {method, headers: body ? {'Content-Type': 'application/json'} : {}, body: body ? JSON.stringify(body) : undefined});
  const v = await r.json().catch(() => ({error: 'Unexpected response. Please try again.'}));
  if (!r.ok) { const e = new Error(v.error || 'Please try again.'); e.status = r.status; throw e; }
  return v;
}
function toast(message, kind = 'info') {
  const t = $('#toast'); t.textContent = message; t.dataset.kind = kind; t.classList.add('visible');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('visible'), 5000);
}
let modalSubmit = null;
function openModal(title, body, {submit = null, submitLabel = 'Save', danger = false} = {}) {
  modalSubmit = submit;
  $('#modal-content').innerHTML = `<form data-modal-form>
    <div class="modal-head"><h3 id="modal-title">${esc(title)}</h3><button type="button" class="btn ghost" data-action="close-modal" aria-label="Close">✕</button></div>
    <div class="modal-body"><div class="feedback" id="modal-feedback" hidden></div>${body}</div>
    <div class="modal-foot"><button type="button" class="btn" data-action="close-modal">${submit ? 'Cancel' : 'Close'}</button>${submit ? `<button class="btn ${danger ? 'warn' : 'primary'}">${esc(submitLabel)}</button>` : ''}</div></form>`;
  if (!$('#modal').open) $('#modal').showModal();
}
const closeModal = () => { $('#modal').close(); modalSubmit = null; };
function formData(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled || el.tagName === 'BUTTON') continue;
    if (el.type === 'checkbox') {
      const group = form.querySelectorAll(`input[type=checkbox][name="${CSS.escape(el.name)}"]`);
      if (group.length > 1) { out[el.name] ||= []; if (el.checked && el.value) out[el.name].push(el.value); }
      else out[el.name] = el.checked;
    } else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; }
    else out[el.name] = el.value;
  }
  return out;
}
const timeToMin = t => { const [h, m] = String(t || '').split(':').map(Number); return h * 60 + (m || 0); };
const minToTime = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const dollarsToCents = v => Math.round(Number(String(v).replace(/[$,]/g, '')) * 100);

async function refresh() { state.boot = await api('bootstrap'); }
async function run(fn, okMessage) {
  try { const r = await fn(); if (okMessage) toast(okMessage); return r; }
  catch (e) {
    if ($('#modal').open && $('#modal-feedback')) { $('#modal-feedback').textContent = e.message; $('#modal-feedback').hidden = false; }
    else toast(e.message, 'error');
    if (e.status === 401) { await refresh(); render(); }
    throw e;
  }
}

// ---------- Layout ----------
const NAV = {
  household: [['home', 'My kitchen'], ['match', 'Find a chef'], ['playbook', 'Playbook'], ['feed', 'Feed']],
  chef: [['home', 'Schedule'], ['availability', 'Availability'], ['profile', 'Profile & dishes'], ['feed', 'Feed']],
  ops: [['home', 'Operations'], ['feed', 'Feed']],
  guest: [['home', 'Welcome'], ['feed', 'Feed']],
};
function renderChrome() {
  const u = state.boot.user, role = u?.role || 'guest';
  $('#nav').innerHTML = NAV[role].map(([r, l]) => `<a class="nav-link ${state.route === r ? 'active' : ''}" href="#${r}">${esc(l)}</a>`).join('');
  $('#account').innerHTML = u
    ? `<button class="btn ghost small" data-action="notifications">Notifications${state.boot.unread ? `<span class="count">${state.boot.unread}</span>` : ''}</button>
       <button class="btn small" data-action="switch-account">Switch account</button>
       <span class="avatar sm" title="${esc(u.name)}">${initials(u.name)}</span>`
    : `<button class="btn primary small" data-action="switch-account">Sign in</button>`;
  $('#role-label').textContent = u ? `${u.name} · ${({household: 'Household', chef: 'Chef', ops: 'Operations'})[role]}` : 'Guest';
}
async function render() {
  const [route, param] = (location.hash.slice(1) || 'home').split('/');
  state.route = route; state.param = param;
  renderChrome();
  const role = state.boot.user?.role || 'guest';
  const view = route === 'login' ? loginView : VIEWS[role]?.[route] || (route === 'feed' ? feedView : route === 'visit' ? visitView : route === 'chef' ? chefPublicView : VIEWS[role].home);
  const seq = ++render.seq;
  let html;
  try { html = await view(param); }
  catch (e) { html = empty('Something went wrong', e.message, '<a class="btn" href="#home">Go home</a>'); }
  if (seq === render.seq) $('#app').innerHTML = html; // a newer render started; drop this stale one
}

// ---------- Guest ----------
async function guestHome() {
  const demo = state.boot.demo;
  const accounts = demo ? await api('accounts') : [];
  const group = role => accounts.filter(a => a.role === role).map(a => `<button class="btn small" data-action="sign-in" data-id="${a.id}">${esc(a.name)}</button>`).join(' ');
  return `<section class="hero"><div>
      <p class="eyebrow">Personal chefs · San Francisco pilot</p>
      <h1>Same chef every week.<br>A backup when they can't.</h1>
      <p class="lead">Tidy Chef matches your household with a vetted personal chef in Noe Valley, Glen Park or Bernal Heights, and keeps a backup who already knows your kitchen.</p>
      <ul class="hero-points"><li>Matched on your allergies, diet and the dishes chefs have actually cooked</li><li>Ingredient prep, weekly meal prep, prep + dinner, or events</li><li>If your chef cancels, a pre-briefed backup steps in at the same price</li></ul>
    </div><div class="card"><h2 class="h3">Sign in</h2>
      <form data-form="login-link" class="row" style="align-items:end;margin-top:10px"><label class="field grow" style="margin:0">Email<input type="email" name="email" required maxlength="120" autocomplete="email"></label><button class="btn primary">Email me a link</button></form>
      <p class="small muted" style="margin-top:6px">We'll email a one-time sign-in link. No password.</p>
      ${demo ? `<h3 class="h4">Pilot accounts (fictional)</h3><div class="row">${group('household')}</div><div class="row" style="margin-top:8px">${group('chef')}</div><div class="row" style="margin-top:8px">${group('ops')}</div>` : ''}
      <h3 class="h4">New here?</h3>
      <form data-form="create-account" class="grid two" style="gap:0 8px">
        <label class="field">Name<input type="text" name="name" required maxlength="80" autocomplete="name"></label>
        <label class="field">Email<input type="email" name="email" required maxlength="120" autocomplete="email"></label>
        <label class="field">I am a<select name="role"><option value="household">Household</option><option value="chef">Chef</option></select></label>
        <div style="align-self:end;margin-bottom:14px"><button class="btn primary">Create account</button></div>
      </form></div></section>`;
}
async function loginView(token) {
  try { state.boot = await api('auth/verify', {method: 'POST', body: {token}}); toast('Signed in.'); }
  catch (e) { toast(e.message, 'error'); }
  history.replaceState(null, '', '#home');
  return VIEWS[state.boot.user?.role || 'guest'].home();
}

// ---------- Household ----------
function householdForm(h = {}) {
  const c = state.boot.catalog;
  const checks = (name, list, sel = []) => `<div class="checks">${list.map(x => `<label><input type="checkbox" name="${name}" value="${esc(x)}" ${sel.includes(x) ? 'checked' : ''}>${esc(x)}</label>`).join('')}</div>`;
  return `<input type="hidden" name="version" value="${h.version ?? ''}">
    <div class="grid two" style="gap:0 16px">
      <label class="field">Household name<input type="text" name="name" required maxlength="80" value="${esc(h.name || '')}" placeholder="The Park family"></label>
      <label class="field">Neighborhood<select name="neighborhood">${Object.entries(c.neighborhoods).map(([k, n]) => `<option value="${k}" ${h.neighborhood === k ? 'selected' : ''}>${esc(n.name)}${n.pilot ? '' : ' (waitlist)'}</option>`).join('')}</select></label>
      <label class="field">People to cook for<input type="number" name="people" min="1" max="20" required value="${h.people || 2}"></label>
      <label class="field">Weekly budget, $ <span class="hint">Including groceries. Optional.</span><input type="number" name="budget_dollars" min="0" step="10" value="${h.budget ? h.budget / 100 : ''}"></label>
    </div>
    <fieldset><legend>Allergies <span class="muted small">(hard filter: chefs must be trained for each)</span></legend>${checks('allergies', c.allergens, h.allergies)}</fieldset>
    <fieldset><legend>Diets</legend>${checks('diets', c.diets, h.diets)}</fieldset>
    <fieldset><legend>Cuisines you love</legend>${checks('cuisines', c.cuisines, h.cuisines)}</fieldset>
    <fieldset><legend>Service you want most</legend><div class="radio-cards">${Object.entries(c.tiers).map(([k, t]) => `<label><input type="radio" name="tier" value="${k}" ${(h.tier || 'meal_prep') === k ? 'checked' : ''}> <strong>${esc(t.name)}</strong>${esc(t.blurb)}</label>`).join('')}</div></fieldset>
    <label class="field">Groceries<select name="grocery_mode">${Object.entries(c.groceryModes).map(([k, g]) => `<option value="${k}" ${h.grocery_mode === k ? 'selected' : ''}>${esc(g.name)}: ${esc(g.blurb)}</option>`).join('')}</select></label>
    <label class="field">Dislikes<input type="text" name="dislikes" maxlength="300" value="${esc(h.dislikes || '')}" placeholder="Cilantro, very spicy food"></label>
    <label class="field">Kitchen notes <span class="hint">Shared with your chef and any backup.</span><textarea name="kitchen_notes" maxlength="500">${esc(h.kitchen_notes || '')}</textarea></label>
    ${h.id ? `<div class="grid two" style="gap:0 16px"><label class="field">Address <span class="hint">Only your assigned chef and our team see this.</span><input type="text" name="address" maxlength="160" autocomplete="street-address" value="${esc(h.address || '')}"></label>
    <label class="field">Access notes <span class="hint">Only your assigned chef sees these.</span><input type="text" name="access_notes" maxlength="300" value="${esc(h.access_notes || '')}"></label></div>` : '<p class="small muted">We’ll ask for your address when you book, not before.</p>'}`;
}
function visitRow(v, who = 'chef') {
  const name = who === 'chef' ? (v.chef_name || 'Finding a chef') : v.household_name;
  return `<li><a class="visit-row" href="#visit/${v.id}" style="text-decoration:none">
    <div class="visit-date">${esc(dateLabel(v.date))}<small>${clock(v.start_min)} · ${Math.round(v.minutes / 60)}h</small></div>
    <div><strong>${esc(name)}</strong> <span class="muted small">· ${esc(TIERS[v.tier]?.name)}${v.trial ? ' · trial' : ''}${v.relation === 'backup' ? ' · you are the named backup' : ''}</span>
      ${v.coverage === 'covered' ? '<div class="small" style="color:var(--green)">Covered by backup</div>' : ''}${v.coverage === 'fallback_offered' ? '<div class="small" style="color:var(--red)">Action needed: choose groceries or refund</div>' : ''}</div>
    <div>${badge(v.status)}</div></a></li>`;
}
async function householdHome() {
  const b = state.boot, h = b.household;
  if (!h) return `<div class="card cream"><h1 class="h2">Tell us about your household</h1><p class="muted">Two minutes. This is how we match you with chefs, and allergies are a hard filter.</p></div>
    <form data-form="household" class="card" style="margin-top:16px">${householdForm()}<button class="btn primary">Save and see my matches</button></form>`;
  const upcoming = b.visits.filter(v => ACTIVE_STATES.includes(v.status)), past = b.visits.filter(v => !ACTIVE_STATES.includes(v.status)).reverse();
  const todo = [
    ...b.visits.filter(v => v.status === 'menu_proposed').map(v => `<li><a href="#visit/${v.id}"><strong>Approve the menu</strong> for ${esc(dateLabel(v.date))}</a></li>`),
    ...b.visits.filter(v => v.coverage === 'fallback_offered').map(v => `<li><a href="#visit/${v.id}"><strong>No chef free on ${esc(dateLabel(v.date))}.</strong> Choose groceries + prep kit, or a refund.</a></li>`),
    ...b.visits.filter(v => v.status === 'completed' && !v.rating && v.chef_id).slice(0, 2).map(v => `<li><a href="#visit/${v.id}"><strong>Rate</strong> your ${esc(dateLabel(v.date))} visit</a></li>`),
  ];
  const plan = b.plans[0];
  return `${h.waitlisted ? `<div class="card alert"><strong>You're on the waitlist for ${esc(hood(h.neighborhood))}.</strong> The pilot serves Noe Valley, Glen Park and Bernal Heights. We'll open nearby neighborhoods once backups can reach you reliably.</div>` : ''}
    <div class="spread" style="margin:6px 0 16px"><div><h1 style="font-size:32px">${esc(h.name)}</h1><p class="muted">${esc(hood(h.neighborhood))} · cooking for ${h.people} · ${h.allergies.length ? 'allergies: ' + esc(h.allergies.join(', ')) : 'no allergies listed'}</p></div>
      <div class="row"><a class="btn" href="#playbook">Edit profile & playbook</a>${!h.waitlisted ? '<a class="btn primary" href="#match">Find a chef</a>' : ''}</div></div>
    ${todo.length ? `<div class="card alert"><h3>Needs your attention</h3><ul>${todo.join('')}</ul></div>` : ''}
    <div class="grid two" style="margin-top:16px">
      <section class="card"><h3>Your plan</h3>${plan ? `
        <p style="margin-top:8px"><strong>${esc(plan.chef_name)}</strong> · ${esc(TIERS[plan.tier].name)} · ${plan.cadence} on ${DAY_NAMES[plan.weekday]}s at ${clock(plan.start_min)}</p>
        <p class="small">Backup chef: <strong>${esc(plan.backup_name || 'none')}</strong> ${plan.reliability ? '<span class="badge">Reliability plan</span>' : ''}</p>
        <p class="small muted">Status: ${esc(plan.status)}</p>
        <div class="row" style="margin-top:12px">
          <button class="btn small" data-action="change-backup" data-id="${plan.id}">Change backup</button>
          ${plan.status === 'active' ? `<button class="btn small" data-action="plan" data-op="pause" data-id="${plan.id}">Pause</button>` : `<button class="btn small" data-action="plan" data-op="resume" data-id="${plan.id}">Resume</button>`}
          <button class="btn small warn" data-action="plan" data-op="end" data-id="${plan.id}">End plan</button></div>`
        : `<p class="muted" style="margin-top:8px">No plan yet. Most households start with a paid trial, then switch to weekly.</p><a class="btn primary" style="margin-top:12px" href="#match">See my matches</a>`}</section>
      <section class="card"><h3>Upcoming</h3>${upcoming.length ? `<ul class="list">${upcoming.map(v => visitRow(v)).join('')}</ul>` : empty('Nothing scheduled', 'Book a trial or start a plan.')}</section>
    </div>
    ${past.length ? `<section class="card" style="margin-top:16px"><h3>Past visits</h3><ul class="list">${past.slice(0, 8).map(v => visitRow(v)).join('')}</ul></section>` : ''}`;
}
const WINDOWS = {any: ['Any time', 0, 1439], morning: ['Morning (9–12)', 540, 720], afternoon: ['Afternoon (12–4)', 720, 960], evening: ['Evening (4–7)', 960, 1140]};
async function matchView() {
  const h = state.boot.household;
  if (!h) { location.hash = 'home'; return ''; }
  const c = state.cache;
  const tier = c.tier || h.tier, gm = c.grocery_mode || h.grocery_mode, days = c.days || [], win = WINDOWS[c.window] ? c.window : 'any';
  const [, from, to] = WINDOWS[win];
  const m = await api(`matches?tier=${tier}&grocery_mode=${gm}&days=${days.join(',')}&from=${from}&to=${to}`);
  c.matches = m;
  if (m.waitlisted) return `<div class="card alert"><h1 class="h2">We're not in ${esc(m.neighborhood)} yet</h1><p>You're on the waitlist. The pilot covers Noe Valley, Glen Park and Bernal Heights so every household has a backup chef nearby.</p></div>`;
  const dayBoxes = [1, 2, 3, 4, 5, 6, 0].map(d => `<label><input type="checkbox" name="days" value="${d}" ${days.includes(d) ? 'checked' : ''}>${DAY_NAMES[d].slice(0, 3)}</label>`).join('');
  const filters = `<form data-form="match-filters" class="card cream filters">
      <div class="filter-grid">
        <label class="field">Service<select name="tier">${Object.entries(TIERS).map(([k, t]) => `<option value="${k}" ${k === tier ? 'selected' : ''}>${esc(t.name)} (${t.hours}h)</option>`).join('')}</select></label>
        <label class="field">Groceries<select name="grocery_mode">${Object.entries(GROCERY_MODES).map(([k, g]) => `<option value="${k}" ${k === gm ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
        <label class="field">Time of day<select name="window">${Object.entries(WINDOWS).map(([k, [l]]) => `<option value="${k}" ${k === win ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <fieldset><legend>Days that work</legend><div class="checks">${dayBoxes}</div></fieldset>
      <div class="spread" style="align-items:center"><p class="small muted">Safe for ${esc(h.allergies.join(', ') || 'your household')}${h.diets.length ? ` · ${esc(h.diets.join(', '))}` : ''} · ${h.people} people.${m.excluded ? ` ${m.excluded} chef${m.excluded > 1 ? 's' : ''} hidden: wrong area, service, allergies or diet.` : ''}</p><button class="btn primary">Update</button></div></form>`;
  if (!m.results.length) return `<h1 class="page-title">Your matches</h1>` + filters + empty('No chefs fit yet', 'Try another service or more days. Allergies always stay a hard filter.');
  const shown = c.showAll ? m.results : m.results.slice(0, 5);
  return `<h1 class="page-title">Your matches</h1>` + filters + `<div class="stack" style="margin-top:16px">${shown.map((r, i) => matchCard(r, i)).join('')}</div>
    ${m.results.length > shown.length ? `<div style="text-align:center;margin-top:16px"><button class="btn" data-action="show-all">Show ${m.results.length - shown.length} more chefs</button></div>` : ''}`;
}
function matchCard(r, i) {
  const q = r.quote, first = r.chef.name.split(' ')[0];
  return `<article class="card match">
    <div class="match-head"><span class="avatar" aria-hidden="true">${initials(r.chef.name)}</span>
      <div class="grow"><h2 class="h3">${esc(r.chef.name)} ${i === 0 ? '<span class="badge">Best match</span>' : ''}</h2>
        <p class="small muted">${money(r.chef.hourly_rate)}/hr · ${esc(hood(r.chef.home_neighborhood))}${r.stats.rating ? ` · ★ ${r.stats.rating.toFixed(1)} (${r.stats.reviews})` : ' · New'}</p></div>
      <div class="match-price"><span class="price">${money(q.labor + q.fee + q.reliabilityFee)}</span><span class="small muted">per visit + groceries</span></div></div>
    <ul class="reasons">${r.reasons.slice(0, 3).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    ${r.openings.length ? `<div class="slots" data-slots="${r.chef.id}" role="group" aria-label="Openings with ${esc(first)}">${r.openings.map((o, j) => `<button type="button" class="slot" aria-pressed="${j === 0}" data-action="pick-slot" data-chef="${r.chef.id}" data-date="${o.date}" data-start="${o.start_min}">${esc(dateLabel(o.date))} ${clock(o.start_min)}</button>`).join('')}</div>
      <div class="row" style="margin-top:12px"><button class="btn primary" data-action="start-plan" data-chef="${r.chef.id}">Start weekly plan</button><button class="btn" data-action="book-trial" data-chef="${r.chef.id}">Book one trial</button></div>`
      : `<p class="small muted">No openings at those times. Try more days or another time of day.</p>`}
    <details class="more"><summary>Menu, price breakdown and more about ${esc(first)}</summary>
      <p class="small" style="margin-top:10px">${esc(r.chef.bio)}</p>
      <ul class="reasons">${r.reasons.slice(3).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      <div class="chips">${r.chef.dishes.map(d => `<span class="chip">${esc(d.name)}${d.times_cooked ? ' ✓' : ''}</span>`).join('')}</div>
      <table class="lines" style="margin-top:12px">
        <tr><td>Chef labor (${(q.minutes / 60).toFixed(1)}h)</td><td>${money(q.labor)}</td></tr>
        <tr><td>Platform fee</td><td>${money(q.fee)}</td></tr>
        <tr><td>Reliability plan (backup guarantee)</td><td>${money(q.reliabilityFee)}</td></tr>
        ${q.groceryDeposit ? `<tr><td>Grocery deposit <span class="muted">(trued up to receipts)</span></td><td>${money(q.groceryDeposit)}</td></tr>` : ''}
        <tr class="total"><td>Charged per visit</td><td>${money(q.total)}</td></tr></table>
      <a class="small" href="#chef/${r.chef.id}" style="display:inline-block;margin-top:8px">Full profile and verified dishes →</a></details>
  </article>`;
}
const pickedSlot = chefId => { const el = document.querySelector(`[data-slots="${chefId}"] [aria-pressed=true]`); return el && {date: el.dataset.date, start_min: Number(el.dataset.start)}; };

async function playbookView() {
  const h = state.boot.household;
  if (!h) { location.hash = 'home'; return ''; }
  const kinds = {favorite: 'Favorite', avoid: 'Avoid', note: 'Note'};
  return `<h1 class="page-title">Playbook and profile</h1><div class="grid two"><section class="card"><h2>Household playbook</h2>
      <p class="muted small">Every chef who cooks for you, including a backup, reads this before arriving.</p>
      <form data-form="playbook" class="row" style="margin-top:14px;align-items:end"><label class="field" style="margin:0"><select name="kind">${Object.entries(kinds).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
        <label class="field" style="margin:0;flex:1">Entry<input type="text" name="text" required maxlength="300" placeholder="Kids love the jollof rice"></label><button class="btn primary">Add</button></form>
      <ul class="list" style="margin-top:10px">${h.playbook.map(p => `<li class="spread"><div><span class="badge ${p.kind === 'avoid' ? 'red' : p.kind === 'note' ? 'grey' : ''}">${kinds[p.kind]}</span> ${esc(p.text)}<div class="small muted">by ${esc(p.author_name)}</div></div><button class="btn ghost small" data-action="remove-playbook" data-id="${p.id}">Remove</button></li>`).join('') || '<li class="muted">Nothing yet.</li>'}</ul></section>
    <section class="card"><h2>Profile</h2><form data-form="household" style="margin-top:14px">${householdForm(h)}<button class="btn primary">Save profile</button></form></section></div>`;
}

// ---------- Visit detail (all roles) ----------
async function visitView(id) {
  const v = await api('visits/' + id);
  const a = v.access, h = v.household;
  const head = `<a href="#home" class="small back">← Back</a><div class="spread" style="margin:8px 0 16px"><div><h1 style="font-size:30px">${esc(dateLabel(v.date))}, ${clock(v.start_min)}</h1>
    <p class="muted">${esc(TIERS[v.tier].name)}${v.trial ? ' (trial)' : ''} · ${esc(h.name)} · ${esc(hood(h.neighborhood))} · ${v.people} people · ${Math.round(v.minutes / 60)}h</p></div><div>${badge(v.status)}</div></div>`;
  const brief = `<section class="card"><h3>Household brief</h3>
    <p class="small" style="margin-top:8px"><strong>Allergies</strong></p>${chips(h.allergies, 'warn')}
    <p class="small" style="margin-top:8px"><strong>Diets</strong></p>${chips(h.diets)}
    ${h.dislikes ? `<p class="small" style="margin-top:8px"><strong>Dislikes:</strong> ${esc(h.dislikes)}</p>` : ''}
    ${h.kitchen_notes ? `<p class="small"><strong>Kitchen:</strong> ${esc(h.kitchen_notes)}</p>` : ''}
    ${h.access_notes ? `<p class="small"><strong>Access:</strong> ${esc(h.access_notes)}</p>` : ''}
    ${h.address ? `<p class="small"><strong>Address:</strong> ${esc(h.address)}</p>` : ''}
    <h4>Playbook</h4><ul class="list">${v.playbook.map(p => `<li class="small"><span class="badge ${p.kind === 'avoid' ? 'red' : p.kind === 'note' ? 'grey' : ''}">${esc(p.kind)}</span> ${esc(p.text)}</li>`).join('') || '<li class="muted small">Empty</li>'}</ul>
    ${a === 'chef' || a === 'briefing' ? `<form data-form="chef-note" data-household="${h.id}" class="row" style="margin-top:8px"><label class="grow"><span class="sr-only">Kitchen note for future chefs</span><input type="text" name="text" required maxlength="300" placeholder="Add a kitchen note for future chefs" style="margin:0"></label><button class="btn small">Add note</button></form>` : ''}</section>`;
  const menu = `<section class="card"><h3>Menu</h3>${v.menu.length ? `<ul>${v.menu.map(m => `<li>${esc(m.name)} <span class="muted small">${esc(m.cuisine)}${m.allergens.length ? ' · contains ' + esc(m.allergens.join(', ')) : ''}</span></li>`).join('')}</ul>${v.menu_note ? `<p class="small muted">Chef's note: ${esc(v.menu_note)}</p>` : ''}` : '<p class="muted small" style="margin-top:6px">No menu proposed yet.</p>'}
    ${v.menu_feedback ? `<p class="small" style="margin-top:6px"><strong>Changes requested:</strong> ${esc(v.menu_feedback)}</p>` : ''}
    ${a === 'household' && v.status === 'menu_proposed' ? `<div class="row" style="margin-top:12px"><button class="btn primary" data-action="approve-menu" data-id="${v.id}" data-version="${v.version}">Approve menu</button><button class="btn" data-action="menu-changes" data-id="${v.id}" data-version="${v.version}">Request changes</button></div>` : ''}
    ${a === 'chef' && ['scheduled', 'menu_proposed', 'menu_approved'].includes(v.status) ? `<button class="btn ${v.menu.length ? '' : 'primary'}" style="margin-top:12px" data-action="propose-menu" data-id="${v.id}">${v.menu.length ? 'Revise menu' : 'Propose menu'}</button>` : ''}</section>`;
  const money_ = `<section class="card"><h3>Money</h3><table class="lines" style="margin-top:8px">
    <tr><td>Chef labor</td><td>${money(v.labor)}</td></tr><tr><td>Platform fee</td><td>${money(v.fee)}</td></tr>
    <tr><td>Reliability plan</td><td>${money(v.reliability_fee)}</td></tr>
    ${v.grocery_mode === 'chef_shops' ? `<tr><td>Grocery deposit</td><td>${money(v.grocery_deposit)}</td></tr><tr><td>Groceries actually spent</td><td>${v.receipts.length ? money(v.grocery_actual) : '—'}</td></tr>` : '<tr><td>Groceries</td><td>Household provides</td></tr>'}
    ${v.grocery_true_up != null ? `<tr class="total"><td>${v.grocery_true_up > 0 ? 'Grocery balance due' : 'Grocery refund'}</td><td>${money(Math.abs(v.grocery_true_up))}</td></tr>` : ''}
    ${v.grocery_overage_pending ? `<tr><td colspan="2" class="small" style="color:var(--red)">${money(v.grocery_overage_pending)} above the ${money(v.grocery_cap)} limit is on hold until the household approves it.</td></tr>` : ''}
    ${v.status === 'cancelled' ? `<tr class="total"><td>Cancellation charge</td><td>${money(v.cancel_labor)}</td></tr>` : ''}</table>
    ${v.receipts.length ? `<h4>Receipts</h4><ul class="small">${v.receipts.map(r => `<li>${esc(r.store)}: ${money(r.amount)}</li>`).join('')}</ul>` : ''}
    ${a === 'chef' && v.grocery_mode === 'chef_shops' && ['shopping', 'cooking', 'completed'].includes(v.status) ? `<form data-form="receipt" data-id="${v.id}" class="row" style="margin-top:10px;align-items:end"><label class="field" style="margin:0">Store<input type="text" name="store" required maxlength="80"></label><label class="field" style="margin:0;width:120px">Amount $<input type="number" name="amount" step="0.01" min="0.01" required></label><button class="btn small">Add receipt</button></form>` : ''}</section>`;
  const actions = [];
  if (a === 'household') {
    if (v.coverage === 'offered' && v.status === 'uncovered') actions.push(`<div class="card alert" role="status"><h3>Finding your backup chef</h3><p class="small">We're asking your pre-briefed backup and standby chefs now. You'll get a notification the moment one accepts. No charge unless a chef is confirmed.</p></div>`);
    if (v.coverage === 'fallback_offered' && v.status === 'uncovered') actions.push(`<div class="card danger"><h3>We couldn't confirm a backup chef</h3><p class="small">We're sorry. Our team is still calling chefs directly. What would you like?</p><div class="row" style="margin-top:10px"><button class="btn primary" data-action="fallback" data-choice="refund" data-id="${v.id}" data-version="${v.version}">Full refund</button><button class="btn" data-action="fallback" data-choice="keep_looking" data-id="${v.id}" data-version="${v.version}">Keep looking for a chef</button></div></div>`);
    if (v.coverage === 'covered' && v.chef) actions.push(`<div class="card cream small"><strong>${esc(v.chef.name)} is covering this visit.</strong> Same price, and they have your playbook. They'll send a menu for you to approve.</div>`);
    if (v.grocery_overage_pending) actions.push(`<div class="card alert"><h3>Approve extra grocery spend?</h3><p class="small">Receipts came to ${money(v.grocery_actual)}, which is ${money(v.grocery_overage_pending)} over your ${money(v.grocery_cap)} limit.</p><div class="row" style="margin-top:10px"><button class="btn primary" data-action="groceries" data-approve="1" data-id="${v.id}" data-version="${v.version}">Approve</button><button class="btn" data-action="groceries" data-approve="" data-id="${v.id}" data-version="${v.version}">Dispute</button></div></div>`);
    if (v.status === 'completed' && !v.rating && v.chef) actions.push(`<form class="card" data-form="rate" data-id="${v.id}" data-version="${v.version}"><h3>How was it?</h3>
      <div class="checks" style="margin:10px 0">${[5, 4, 3, 2, 1].map(n => `<label><input type="radio" name="rating" value="${n}" ${n === 5 ? 'checked' : ''}>${'★'.repeat(n)}</label>`).join('')}</div>
      <label class="field">Review<textarea name="review" maxlength="500"></textarea></label>
      <label class="small"><input type="checkbox" name="share_consent"> Let ${esc(v.chef.name)} show these dishes on their portfolio (no names or photos of your home)</label>
      <div style="margin-top:10px"><button class="btn primary">Submit rating</button></div></form>`);
    if (v.rating) actions.push(`<div class="card cream small">You rated this visit ${'★'.repeat(v.rating)}. ${esc(v.review)}</div>`);
    if (v.cancellation && !['shopping', 'cooking'].includes(v.status)) actions.push(`<div class="card"><h3>Cancel this visit</h3><p class="small muted">${esc(v.cancellation.policy)} Charge now: ${money(v.cancellation.labor)}.</p><button class="btn warn small" style="margin-top:8px" data-action="cancel-visit" data-id="${v.id}" data-version="${v.version}">Cancel visit</button></div>`);
    actions.push(`<button class="btn small" data-action="report-issue" data-id="${v.id}">Report an issue</button>`);
  }
  if (a === 'chef') {
    const go = v.grocery_mode === 'chef_shops' ? 'Start shopping' : 'Start cooking';
    const next = {menu_proposed: v.hours_until <= 24 ? `${go} with the menu you proposed` : null,
      menu_approved: v.hours_until <= 24 ? go : null, shopping: 'Start cooking', cooking: 'Complete visit'}[v.status];
    if (v.status === 'menu_approved' && v.hours_until > 24) actions.push(`<p class="small muted">You can start shopping within 24 hours of the visit.</p>`);
    if (next) actions.push(`<button class="btn primary" data-action="advance" data-id="${v.id}" data-version="${v.version}">${esc(next)}</button>`);
    if (['shopping', 'cooking'].includes(v.status)) actions.push(`<form class="card" data-form="checklist" data-id="${v.id}" data-version="${v.version}"><h3>Before you leave</h3>${CHECKLIST.map(c => `<label class="small" style="display:block;padding:4px 0"><input type="checkbox" name="${c.id}" ${v.checklist[c.id] ? 'checked' : ''}> ${esc(c.label)}</label>`).join('')}<button class="btn small" style="margin-top:8px">Save checklist</button></form>`);
    if (['scheduled', 'menu_proposed', 'menu_approved'].includes(v.status)) actions.push(`<div class="card"><h3>Can't make it?</h3><p class="small muted">Calling out sends this visit down the backup ladder right away: named backup, then standby chefs, then any free chef. It counts against your reliability.</p><button class="btn warn small" style="margin-top:8px" data-action="call-out" data-id="${v.id}" data-version="${v.version}">Call out</button></div>`);
    actions.push(`<button class="btn small" data-action="report-issue" data-id="${v.id}">Report an issue</button>`);
  }
  if (a === 'briefing') actions.push(`<div class="card cream"><strong>You're the backup for this visit.</strong> <span class="small">Read the playbook so you're ready. If the main chef can't make it, you'll get a request to accept.</span></div>`);
  if (a === 'offer') actions.push(`<div class="card alert"><h3>Can you cover this visit?</h3><p class="small">Accept by ${esc(new Date(v.my_offer.expires_at).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}))}. The household's price stays the same; you're paid your own rate.</p><div class="row" style="margin-top:10px"><button class="btn primary" data-action="offer" data-accept="1" data-id="${v.id}">Accept</button><button class="btn" data-action="offer" data-accept="" data-id="${v.id}">I can't</button></div></div>`);
  if (a === 'history') actions.push(`<div class="card cream small">You're no longer on this visit. Household details are hidden.</div>`);
  if (a === 'ops' && ['uncovered', 'scheduled', 'menu_proposed', 'menu_approved'].includes(v.status)) actions.push(`<button class="btn primary" data-action="assign" data-id="${v.id}">Assign a chef</button>`);
  if (a === 'ops' && v.offers.length) actions.push(`<section class="card"><h3>Cover requests</h3><ul class="list">${v.offers.map(o => `<li class="small spread"><span><strong>${esc(o.chef_name)}</strong> · ${esc(o.rung)}</span><span class="badge ${o.status === 'accepted' ? '' : o.status === 'offered' ? 'amber' : 'grey'}">${esc(o.status)}</span></li>`).join('')}</ul></section>`);
  const issues = v.issues.length ? `<section class="card"><h3>Issues</h3><ul class="list">${v.issues.map(i => `<li class="small"><span class="badge ${i.status === 'open' ? 'red' : ''}">${esc(i.kind)} · ${esc(i.status)}</span> ${esc(i.summary)}${i.resolution ? `<div class="muted">Resolution: ${esc(i.resolution)}</div>` : ''}</li>`).join('')}</ul></section>` : '';
  return head + `<div class="grid two"><div class="stack">${actions.join('')}${menu}${money_}${issues}</div>
    <div class="stack">${v.chef ? `<section class="card row"><span class="avatar">${initials(v.chef.name)}</span><div><strong>${esc(v.chef.name)}</strong><div class="small muted">${v.chef_id !== v.original_chef_id ? 'Covering chef' : a === 'household' ? 'Your chef' : 'Assigned chef'}${v.backup ? ` · backup: ${esc(v.backup.name)}` : ''}</div></div></section>` : ''}
      ${brief}<section class="card"><h3>Activity</h3><ul class="timeline" style="margin-top:8px">${v.events.map(e => `<li><strong>${esc(e.actor_name)}</strong> ${esc(e.message)}<div class="muted">${new Date(e.created_at).toLocaleString()}</div></li>`).join('')}</ul></section></div></div>`;
}

// ---------- Chef ----------
function chefForm(c = {}) {
  const cat = state.boot.catalog;
  const checks = (name, list, sel = [], label = x => x) => `<div class="checks">${list.map(x => `<label><input type="checkbox" name="${name}" value="${esc(x)}" ${sel.includes(x) ? 'checked' : ''}>${esc(label(x))}</label>`).join('')}</div>`;
  return `<input type="hidden" name="version" value="${c.version ?? ''}">
    <div class="grid two" style="gap:0 16px"><label class="field">Name clients see<input type="text" name="name" required maxlength="80" value="${esc(c.name || state.boot.user.name)}"></label>
    <label class="field">Hourly rate, $<input type="number" name="rate_dollars" min="25" max="200" step="1" required value="${c.hourly_rate ? c.hourly_rate / 100 : 45}"></label>
    <label class="field">Home neighborhood<select name="home_neighborhood">${Object.entries(cat.neighborhoods).map(([k, n]) => `<option value="${k}" ${c.home_neighborhood === k ? 'selected' : ''}>${esc(n.name)}</option>`).join('')}</select></label></div>
    <label class="field">Bio<textarea name="bio" maxlength="600">${esc(c.bio || '')}</textarea></label>
    <fieldset><legend>Neighborhoods you serve</legend>${checks('neighborhoods', Object.keys(cat.neighborhoods), c.neighborhoods, hood)}</fieldset>
    <fieldset><legend>Services you offer</legend>${checks('tiers', Object.keys(cat.tiers), c.tiers, k => TIERS[k].name)}</fieldset>
    <fieldset><legend>Diets you cook confidently</legend>${checks('diets', cat.diets, c.diets)}</fieldset>
    <fieldset><legend>Allergy-safe kitchens you're trained for <span class="muted small">(households with these allergies can only match chefs who check them)</span></legend>${checks('allergy_safe', cat.allergens, c.allergy_safe)}</fieldset>`;
}
async function chefHome() {
  const b = state.boot, c = b.chef;
  if (!c) return `<div class="card cream"><h2>Set up your chef profile</h2><p class="muted">Households are matched to you on area, services, diets and allergy training.</p></div><form data-form="chef" class="card" style="margin-top:16px">${chefForm()}<button class="btn primary">Save profile</button></form>`;
  const mine = b.visits.filter(v => v.relation === 'assigned' && ACTIVE_STATES.includes(v.status));
  const offers = b.visits.filter(v => v.relation === 'offer');
  const backup = b.visits.filter(v => v.relation === 'backup');
  const done = b.visits.filter(v => v.relation !== 'backup' && !ACTIVE_STATES.includes(v.status)).reverse();
  const standby = b.availability.filter(a => a.kind === 'standby');
  return `${c.status !== 'active' ? `<div class="card alert"><strong>Profile ${esc(c.status)}.</strong> ${c.status === 'draft' ? 'Add at least three dishes, then submit for review. Ops checks your background check, tasting and food handler card before you go live.' : 'Ops is reviewing your background check, tasting and food handler card.'}${c.status === 'draft' ? ' <button class="btn small" data-action="submit-chef">Submit for review</button>' : ''}</div>` : ''}
    ${c.pending_changes && Object.keys(c.pending_changes).length ? `<div class="card cream small"><strong>Waiting for review:</strong> ${esc(Object.entries(c.pending_changes).map(([k, v]) => `${k.replace('_', ' ')}: ${v.join(', ')}`).join('; '))}. You'll be matched for these once ops approves.</div>` : ''}
    <h1 class="page-title">Your schedule</h1>
    ${offers.length ? `<section class="card alert" style="margin-bottom:16px"><h2 class="h3">Cover requests</h2><p class="small">A household needs a chef. First to accept gets the visit.</p><ul class="list">${offers.map(v => `<li class="spread"><div><strong>${esc(v.household_name)}</strong> · ${esc(dateLabel(v.date))} ${clock(v.start_min)} · ${Math.round(v.minutes / 60)}h<div class="small muted">Respond by ${esc(new Date(v.offer_expires_at).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}))}</div></div><div class="row"><a class="btn small" href="#visit/${v.id}">Brief</a><button class="btn primary small" data-action="offer" data-accept="1" data-id="${v.id}">Accept</button><button class="btn small" data-action="offer" data-accept="" data-id="${v.id}">Decline</button></div></li>`).join('')}</ul></section>` : ''}
    <div class="grid four" style="margin:6px 0 16px">
      <div class="card cream"><div class="metric">${mine.length}</div><div class="metric-label">Upcoming visits</div></div>
      <div class="card cream"><div class="metric">${backup.length}</div><div class="metric-label">Backup duties</div></div>
      <div class="card cream"><div class="metric">${standby.length}</div><div class="metric-label">Standby blocks</div></div>
      <div class="card cream"><div class="metric">${c.stats.completed}</div><div class="metric-label">Completed · ${c.stats.cancelled} call-outs</div></div></div>
    <div class="grid two"><section class="card"><h3>Your visits</h3>${mine.length ? `<ul class="list">${mine.map(v => visitRow(v, 'household')).join('')}</ul>` : empty('No visits yet', 'Add work blocks so households can book you.', '<a class="btn" href="#availability">Add availability</a>')}</section>
      <section class="card"><h3>Named backup for</h3><p class="small muted">Read these playbooks so you're ready to cover.</p>${backup.length ? `<ul class="list">${backup.map(v => visitRow(v, 'household')).join('')}</ul>` : '<p class="muted small" style="margin-top:10px">None right now.</p>'}</section></div>
    ${done.length ? `<section class="card" style="margin-top:16px"><h3>History</h3><ul class="list">${done.slice(0, 10).map(v => visitRow(v, 'household')).join('')}</ul></section>` : ''}`;
}
async function availabilityView() {
  const b = state.boot;
  if (!b.chef) { location.hash = 'home'; return ''; }
  const byDate = {};
  for (const a of b.availability) (byDate[a.date] ||= []).push(a);
  return `<h1 class="page-title">Availability</h1><div class="grid two"><form class="card" data-form="availability"><h2>Add time</h2>
      <p class="muted small">Work blocks are bookable. Standby blocks are paid on-call time: you're only sent a visit when another chef cancels.</p>
      <div class="grid two" style="gap:0 12px;margin-top:12px"><label class="field">Date<input type="date" name="date" required min="${b.today}" value="${b.today}"></label>
      <label class="field">Type<select name="kind"><option value="work">Work (bookable)</option><option value="standby">Standby (paid on call)</option></select></label>
      <label class="field">From<input type="time" name="start" value="09:00" required></label><label class="field">To<input type="time" name="end" value="17:00" required></label>
      <label class="field">Repeat weekly for<select name="repeat_weeks">${[1, 2, 4, 8, 12].map(n => `<option value="${n}">${n} week${n > 1 ? 's' : ''}</option>`).join('')}</select></label></div>
      <button class="btn primary">Add block</button></form>
    <section class="card"><h2>Upcoming blocks</h2>${Object.keys(byDate).length ? `<ul class="list">${Object.entries(byDate).slice(0, 30).map(([d, list]) => `<li><strong>${esc(dateLabel(d))}</strong>${list.map(a => `<div class="spread small" style="margin-top:4px"><span>${clock(a.start_min)}–${clock(a.end_min)} <span class="badge ${a.kind === 'standby' ? 'peach' : ''}">${a.kind}</span></span><button class="btn ghost small" data-action="remove-block" data-id="${a.id}">Remove</button></div>`).join('')}</li>`).join('')}</ul>` : empty('No blocks', 'Add time so households can book you.')}</section></div>`;
}
async function chefProfileView() {
  const c = state.boot.chef;
  if (!c) { location.hash = 'home'; return ''; }
  const cat = state.boot.catalog;
  return `<h1 class="page-title">Profile and dishes</h1><div class="grid two"><section class="card"><h2>Profile</h2><form data-form="chef" style="margin-top:12px">${chefForm(c)}<button class="btn primary">Save profile</button></form></section>
    <div class="stack"><section class="card"><h2>Dishes</h2><p class="small muted">Menus are built from this list. Allergen tags are what block a dish for allergic households, so be precise. ✓ = verified from real visits.</p>
      <ul class="list" style="margin-top:8px">${c.dishes.map(d => `<li class="spread"><div><strong>${esc(d.name)}</strong> ${d.times_cooked ? `<span class="badge">✓ cooked ${d.times_cooked}×</span>` : ''}<div class="small muted">${esc(d.cuisine)} · ${esc(d.tags.join(', ') || 'no diet tags')} · ${d.allergens.length ? 'contains ' + esc(d.allergens.join(', ')) : 'no listed allergens'}</div></div><button class="btn ghost small" data-action="remove-dish" data-id="${d.id}">Remove</button></li>`).join('') || '<li class="muted">No dishes yet.</li>'}</ul>
      <form data-form="dish" style="margin-top:12px"><div class="grid two" style="gap:0 12px"><label class="field">Dish<input type="text" name="name" required maxlength="80"></label>
        <label class="field">Cuisine<select name="cuisine">${cat.cuisines.map(x => `<option>${esc(x)}</option>`).join('')}</select></label></div>
        <fieldset><legend>Fits diets</legend><div class="checks">${cat.diets.map(x => `<label><input type="checkbox" name="tags" value="${esc(x)}">${esc(x)}</label>`).join('')}</div></fieldset>
        <fieldset><legend>Contains allergens</legend><div class="checks">${cat.allergens.map(x => `<label><input type="checkbox" name="allergens" value="${esc(x)}">${esc(x)}</label>`).join('')}</div></fieldset>
        <button class="btn">Add dish</button></form></section>
    <form class="card" data-form="post"><h2>Post to your portfolio</h2><p class="small muted">Unverified posts show after verified ones. Verified posts are created when a household rates a visit and agrees to share.</p>
      <label class="field">Dish<select name="dish_id"><option value="">(none)</option>${c.dishes.map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join('')}</select></label>
      <label class="field">Caption<input type="text" name="caption" required maxlength="280"></label><button class="btn">Post</button></form></div></div>`;
}

// ---------- Feed & public chef ----------
const tileClass = s => 'c' + ([...String(s)].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 6);
async function feedView() {
  const f = state.cache.feed || {};
  const posts = await api(`feed?cuisine=${encodeURIComponent(f.cuisine || '')}&diet=${encodeURIComponent(f.diet || '')}`);
  return `<div class="spread" style="margin-bottom:14px"><div><h1 class="page-title" style="margin:0">What our chefs cooked this week</h1><p class="muted">Verified posts come from real visits, shared with the household's consent.</p></div>
    <form data-form="feed" class="row"><select name="cuisine" style="width:auto"><option value="">All cuisines</option>${CUISINES.map(c => `<option ${f.cuisine === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      <select name="diet" style="width:auto"><option value="">All diets</option>${DIETS.map(c => `<option ${f.diet === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select><button class="btn small">Filter</button></form></div>
    ${posts.length ? `<div class="grid three">${posts.map(p => `<article class="card" style="padding:10px"><div class="dish-tile ${tileClass(p.dish_name || p.caption)}">${p.verified ? '<span class="verified">✓ Verified visit</span>' : ''}<h3>${esc(p.dish_name || 'From the kitchen')}</h3><span class="small" style="opacity:.9">${esc(p.cuisine || '')}</span></div>
      <div style="padding:10px 6px 4px"><p class="small">${esc(p.caption)}</p><a class="small" href="#chef/${p.chef_id}"><strong>${esc(p.chef_name)}</strong> · ${esc(hood(p.home_neighborhood))} →</a></div></article>`).join('')}</div>` : empty('Nothing here yet', 'Try another filter.')}`;
}
async function chefPublicView(id) {
  const c = await api('chefs/' + id);
  const role = state.boot.user?.role;
  return `<a href="#feed" class="small back">← Back</a><div class="grid two" style="margin-top:10px"><section class="card"><div class="row"><span class="avatar" aria-hidden="true">${initials(c.name)}</span><div><h1 class="h2">${esc(c.name)}</h1><p class="small muted">${money(c.hourly_rate)}/hr · ${esc(c.neighborhoods.map(hood).join(', '))}</p></div></div>
      <p style="margin-top:12px">${esc(c.bio)}</p>
      <p class="small" style="margin-top:10px">${c.stats.completed} completed visits · ${c.stats.cancelled} call-outs${c.stats.rating ? ` · ★ ${c.stats.rating.toFixed(1)}` : ''}</p>
      <h4>Services</h4>${chips(c.tiers.map(t => TIERS[t].name))}<h4>Diets</h4>${chips(c.diets)}<h4>Allergy-safe kitchens</h4>${chips(c.allergy_safe)}
      ${role === 'household' ? '<a class="btn primary" style="margin-top:16px" href="#match">See if we match</a>' : ''}</section>
    <section class="card"><h3>Dishes</h3><ul class="list">${c.dishes.map(d => `<li class="small"><strong>${esc(d.name)}</strong> ${d.times_cooked ? `<span class="badge">✓ ${d.times_cooked}×</span>` : ''}<div class="muted">${esc(d.cuisine)}${d.allergens.length ? ' · contains ' + esc(d.allergens.join(', ')) : ''}</div></li>`).join('')}</ul></section></div>`;
}

// ---------- Operations ----------
async function opsHome() {
  const o = await api('ops');
  const m = o.metrics, pct = x => x == null ? '—' : Math.round(x * 100) + '%';
  return `<div class="spread" style="margin-bottom:14px"><h1 class="page-title" style="margin:0">Operations</h1><button class="btn" data-action="run-scheduler">Run scheduler</button></div>
    <div class="grid four">
      <div class="card cream"><div class="metric">${m.active_plans}</div><div class="metric-label">Active plans</div></div>
      <div class="card cream"><div class="metric">${pct(m.backup_fill_rate)}</div><div class="metric-label">Backup fill rate (${m.covered}/${m.coverage_events})</div></div>
      <div class="card cream"><div class="metric">${m.call_outs}</div><div class="metric-label">Chef call-outs</div></div>
      <div class="card cream"><div class="metric">${pct(m.week8_retention)}</div><div class="metric-label">Week-8 retention (${m.week8_retained}/${m.week8_cohort})</div></div>
      <div class="card cream"><div class="metric">${m.completed_visits}</div><div class="metric-label">Completed visits</div></div>
      <div class="card cream"><div class="metric">${money(m.platform_revenue)}</div><div class="metric-label">Net fees (of ${money(m.gross_booking_value)}; ${money(m.absorbed)} absorbed)</div></div>
      <div class="card cream"><div class="metric">${m.avg_rating ? m.avg_rating.toFixed(1) : '—'}</div><div class="metric-label">Average rating</div></div>
      <div class="card cream"><div class="metric">${m.open_offers}</div><div class="metric-label">Cover requests out · ${m.fallbacks} unfilled</div></div></div>
    <div class="grid two" style="margin-top:16px">
      <section class="card"><h3>Uncovered visits</h3>${o.uncovered.length ? `<ul class="list">${o.uncovered.map(v => `<li class="spread"><div><strong>${esc(v.household_name)}</strong> · ${esc(dateLabel(v.date))} ${clock(v.start_min)}<div class="small muted">${esc(TIERS[v.tier].name)} · ${v.coverage === 'offered' ? `${v.open_offers} request${v.open_offers === 1 ? '' : 's'} out` : 'nobody accepted'}</div></div><div class="row"><a class="btn small" href="#visit/${v.id}">Open</a><button class="btn primary small" data-action="assign" data-id="${v.id}">Assign</button></div></li>`).join('')}</ul>` : '<p class="muted small" style="margin-top:8px">Every visit has a chef.</p>'}</section>
      <section class="card"><h3>Open issues</h3>${o.issues.length ? `<ul class="list">${o.issues.map(i => `<li><div class="spread"><div><span class="badge ${i.priority === 'urgent' || i.priority === 'high' ? 'red' : 'amber'}">${esc(i.priority)} · ${esc(i.kind)}</span> <strong>${esc(i.household_name)}</strong> · ${esc(dateLabel(i.date))}</div><div class="row"><a class="btn small" href="#visit/${i.visit_id}">Visit</a><button class="btn small" data-action="resolve-issue" data-id="${i.id}" data-version="${i.version}">Resolve</button></div></div><p class="small" style="margin-top:4px">${esc(i.summary)}</p></li>`).join('')}</ul>` : '<p class="muted small" style="margin-top:8px">No open issues.</p>'}</section></div>
    <section class="card" style="margin-top:16px"><h3>Chef roster and vetting</h3><div class="table-wrap"><table class="data roster" style="margin-top:8px"><thead><tr><th>Chef</th><th>Status</th><th>Background</th><th>Tasting</th><th>Food handler</th><th>Dishes</th><th>Visits / call-outs</th><th></th></tr></thead><tbody>
      ${o.chefs.map(c => `<tr><td><strong>${esc(c.name)}</strong><div class="muted">${esc(c.neighborhoods.map(hood).join(', '))}</div></td><td>${badge(c.status === 'active' ? 'completed' : 'scheduled').replace(/>[^<]+</, `>${esc(c.status)}<`)}</td>
        <td>${esc(c.background_check)}</td><td>${c.tasting_passed ? 'passed' : '—'}</td><td>${c.food_handler ? 'on file' : '—'}</td><td>${c.dish_count}</td><td>${c.stats.completed} / ${c.stats.cancelled}</td>
        <td><button class="btn small ${Object.keys(c.pending_changes || {}).length ? 'primary' : ''}" data-action="vet" data-id="${c.id}">${Object.keys(c.pending_changes || {}).length ? 'Review changes' : 'Review'}</button></td></tr>`).join('')}</tbody></table></div></section>
    <div class="grid two" style="margin-top:16px">
      <section class="card"><h3>Today</h3>${o.today.length ? `<ul class="list">${o.today.map(v => `<li class="spread small"><span>${clock(v.start_min)} · <strong>${esc(v.household_name)}</strong> · ${esc(v.chef_name || 'no chef')}</span>${badge(v.status)}</li>`).join('')}</ul>` : '<p class="muted small" style="margin-top:8px">No visits today.</p>'}</section>
      <section class="card"><h3>Standby roster (next 14 days)</h3>${o.standby.length ? `<ul class="list">${o.standby.slice(0, 12).map(s => `<li class="small">${esc(dateLabel(s.date))} ${clock(s.start_min)}–${clock(s.end_min)} · <strong>${esc(s.chef_name)}</strong></li>`).join('')}</ul>` : '<p class="muted small" style="margin-top:8px">No standby blocks. Fill rate will suffer.</p>'}
        <h4>Waitlist demand</h4>${o.waitlist.length ? o.waitlist.map(w => `<span class="chip">${esc(hood(w.neighborhood))}: ${w.n}</span>`).join(' ') : '<span class="muted small">None</span>'}</section></div>`;
}

const VIEWS = {
  guest: {home: guestHome},
  household: {home: householdHome, match: matchView, playbook: playbookView},
  chef: {home: chefHome, availability: availabilityView, profile: chefProfileView},
  ops: {home: opsHome},
};

// ---------- Actions ----------
async function after(message) { if (message) toast(message); await refresh(); await render(); }
// Load fresh data first, then navigate; the hashchange listener renders once.
async function go(hash, message) { await refresh(); if (message) toast(message); if (location.hash !== '#' + hash) location.hash = hash; else await render(); }
const ACTIONS = {
  'close-modal': () => closeModal(),
  'sign-in': async d => { await run(() => api('session', {method: 'POST', body: {user_id: d.id}})); closeModal(); await refresh(); if (location.hash !== '#home') location.hash = 'home'; else await render(); },
  'switch-account': async () => {
    const accounts = await api('accounts');
    openModal('Switch account', ['household', 'chef', 'ops'].map(r => `<h4>${({household: 'Households', chef: 'Chefs', ops: 'Operations'})[r]}</h4><div class="row">${accounts.filter(a => a.role === r).map(a => `<button type="button" class="btn small" data-action="sign-in" data-id="${a.id}">${esc(a.name)}</button>`).join('')}</div>`).join('')
      + (state.boot.user ? '<h4>Session</h4><button type="button" class="btn small warn" data-action="sign-out">Sign out</button>' : ''));
  },
  'sign-out': async () => { await api('session', {method: 'DELETE'}); closeModal(); await refresh(); toast('Signed out.'); if (location.hash !== '#home') location.hash = 'home'; else await render(); },
  notifications: async () => {
    const list = await api('notifications');
    openModal('Notifications', list.length ? list.map(n => `<div class="notif ${n.read_at ? '' : 'unread'}"><strong>${esc(n.title)}</strong><p class="small">${esc(n.body)}</p><div class="small muted">${new Date(n.created_at).toLocaleString()}${n.visit_id ? ` · <a href="#visit/${n.visit_id}" data-action="close-modal">Open visit</a>` : ''}</div></div>`).join('') : '<p class="muted">Nothing yet.</p>');
    await api('notifications/read', {method: 'POST', body: {}}); state.boot.unread = 0; renderChrome();
  },
  'show-all': async () => { state.cache.showAll = true; await render(); },
  offer: async d => {
    const r = await run(() => api(`visits/${d.id}/offer`, {method: 'POST', body: {accept: !!d.accept}}));
    await go(r.accepted ? 'visit/' + d.id : 'home', r.accepted ? 'You’re covering this visit. Propose a menu.' : 'Thanks for letting us know.');
  },
  groceries: async d => { await run(() => api(`visits/${d.id}/groceries`, {method: 'POST', body: {approve: !!d.approve, version: Number(d.version)}})); await after(d.approve ? 'Approved.' : 'Disputed. Our team will review it.'); },
  'pick-slot': (d, el) => { el.parentElement.querySelectorAll('.slot').forEach(s => s.setAttribute('aria-pressed', 'false')); el.setAttribute('aria-pressed', 'true'); },
  'book-trial': async d => {
    const slot = pickedSlot(d.chef), r = state.cache.matches.results.find(x => x.chef.id === d.chef);
    if (!slot) return toast('Pick an opening first.', 'error');
    const key = uid(); // one key per modal, so a double submit can't book twice
    openModal('Book a trial visit', `<p>${esc(TIERS[state.cache.matches.tier].name)} with <strong>${esc(r.chef.name)}</strong> on <strong>${esc(dateLabel(slot.date))} at ${clock(slot.start_min)}</strong>.</p>
      <p class="small muted" style="margin-top:8px">One visit to see if it's a fit. After it, you can start a weekly plan with the same chef.</p>
      ${state.boot.household.address ? '' : `<label class="field" style="margin-top:12px">Address where your chef will cook<input type="text" name="address" required maxlength="160" autocomplete="street-address"></label><label class="field">Access notes <span class="hint">Gate codes, parking. Only your chef sees these.</span><input type="text" name="access_notes" maxlength="300"></label>`}
      <label class="small check-line"><input type="checkbox" name="reliability"> Add a guaranteed backup for this visit (${money(2000)})</label>
      <p class="price" style="margin-top:12px">${money(r.quote.total - r.quote.reliabilityFee)}</p><p class="small muted">Includes a ${money(r.quote.groceryDeposit)} grocery deposit, trued up to receipts. Pilot: no card is charged.</p>`, {submitLabel: 'Book trial', submit: async f => {
      const v = await run(() => api('trials', {method: 'POST', body: {chef_id: d.chef, tier: state.cache.matches.tier, grocery_mode: state.cache.matches.grocery_mode, date: slot.date, start_min: slot.start_min, reliability: !!f.reliability, address: f.address, access_notes: f.access_notes, request_key: key}}));
      closeModal(); await go('visit/' + v.id, 'Trial booked. Your chef will propose a menu.');
    }});
  },
  'start-plan': async d => {
    const slot = pickedSlot(d.chef), m = state.cache.matches, r = m.results.find(x => x.chef.id === d.chef);
    if (!slot) return toast('Pick an opening first.', 'error');
    const others = m.results.filter(x => x.chef.id !== d.chef), key = uid();
    openModal('Start a weekly plan', `<p><strong>${esc(r.chef.name)}</strong> · ${esc(TIERS[m.tier].name)} · ${DAY_NAMES[weekday(slot.date)]}s at ${clock(slot.start_min)}, starting ${esc(dateLabel(slot.date))}.</p>
      <label class="field" style="margin-top:14px">How often<select name="cadence"><option value="weekly">Every week</option><option value="biweekly">Every other week</option></select></label>
      <label class="field">Backup chef <span class="hint">Pre-briefed on your playbook. Steps in if ${esc(r.chef.name.split(' ')[0])} can't make it.</span><select name="backup_chef_id"><option value="">Choose the best available for me</option>${others.map(o => `<option value="${o.chef.id}">${esc(o.chef.name)}</option>`).join('')}</select></label>
      ${state.boot.household.address ? '' : `<label class="field" style="margin-top:12px">Address where your chef will cook<input type="text" name="address" required maxlength="160" autocomplete="street-address"></label><label class="field">Access notes <span class="hint">Gate codes, parking. Only your chef sees these.</span><input type="text" name="access_notes" maxlength="300"></label>`}
      <label class="small check-line"><input type="checkbox" name="reliability" checked> Reliability plan (${money(2000)}/visit): a pre-briefed backup and standby chefs, same price if covered</label>
      <p class="price" style="margin-top:14px">${money(r.quote.total)} <span class="small muted">per visit, groceries trued up to receipts</span></p>
      <p class="small muted">We book your next 4 visits now and keep 4 ahead. Pause or end anytime; visits within 48 hours stay on so your chef is paid.</p>`, {submitLabel: 'Start plan', submit: async f => {
      await run(() => api('plans', {method: 'POST', body: {chef_id: d.chef, tier: m.tier, grocery_mode: m.grocery_mode, first_date: slot.date, start_min: slot.start_min, cadence: f.cadence, backup_chef_id: f.backup_chef_id || null, reliability: !!f.reliability, address: f.address, access_notes: f.access_notes, request_key: key}}));
      closeModal(); await go('home', 'Plan started. 4 visits booked.');
    }});
  },
  plan: async d => {
    const words = {pause: ['Pause plan', 'Future visits more than 48 hours away are cancelled at no charge. Visits inside 48 hours stay on.'], resume: ['Resume plan', 'We’ll book your next 4 visits.'], end: ['End plan', 'Future visits more than 48 hours away are cancelled at no charge. This can’t be undone.']}[d.op];
    openModal(words[0], `<p>${words[1]}</p>`, {submitLabel: words[0], danger: d.op === 'end', submit: async () => {
      const r = await run(() => api(`plans/${d.id}/${d.op}`, {method: 'POST', body: {}})); closeModal();
      await after(r.kept?.length ? `${words[0]} done. ${r.kept.map(dateLabel).join(', ')} stays on (inside 48 hours).` : words[0] + ' done.'); }});
  },
  'change-backup': async d => {
    const h = state.boot.household, plan = state.boot.plans.find(p => p.id === d.id);
    const m = await api(`matches?tier=${plan.tier}&grocery_mode=${plan.grocery_mode}`);
    openModal('Change backup chef', `<label class="field">Backup chef<select name="backup_chef_id">${m.results.filter(r => r.chef.id !== plan.chef_id).map(r => `<option value="${r.chef.id}" ${r.chef.id === plan.backup_chef_id ? 'selected' : ''}>${esc(r.chef.name)} · ${esc(r.reasons.slice(0, 2).join(', '))}</option>`).join('')}</select></label><p class="small muted">Only chefs safe for ${esc(h.allergies.join(', ') || 'your household')} and your area are listed.</p>`,
      {submit: async f => { await run(() => api(`plans/${d.id}/backup`, {method: 'POST', body: f})); closeModal(); await after('Backup updated.'); }});
  },
  'remove-playbook': async d => { await run(() => api('playbook/' + d.id, {method: 'DELETE'})); await after('Removed.'); },
  'approve-menu': async d => { await run(() => api(`visits/${d.id}/menu-response`, {method: 'POST', body: {approve: true, version: Number(d.version)}})); await after('Menu approved.'); },
  'menu-changes': d => openModal('Request menu changes', '<label class="field">What should change?<textarea name="feedback" required maxlength="400"></textarea></label>', {submitLabel: 'Send', submit: async f => {
    await run(() => api(`visits/${d.id}/menu-response`, {method: 'POST', body: {approve: false, feedback: f.feedback, version: Number(d.version)}})); closeModal(); await after('Sent to your chef.'); }}),
  'propose-menu': async d => {
    const v = await api('visits/' + d.id);
    const chosen = new Set(v.menu.map(m => m.id));
    openModal('Propose a menu', `<p class="small muted">Dishes that contain a household allergen (${esc(v.household.allergies.join(', ') || 'none')}) are blocked.${v.household.diets.length ? ` Diets: ${esc(v.household.diets.join(', '))}.` : ''}</p>
      ${v.menu_feedback ? `<p class="small" style="margin-top:6px"><strong>Household asked:</strong> ${esc(v.menu_feedback)}</p>` : ''}
      <div style="margin-top:10px">${v.chef_dishes.map(dish => { const bad = allergenConflicts([dish], v.household.allergies); const gap = v.household.diets.filter(x => !dish.tags.includes(x));
        return `<label class="dish-pick ${bad.length ? 'blocked' : ''}"><input type="checkbox" name="dish_ids" value="${dish.id}" ${bad.length ? 'disabled' : chosen.has(dish.id) ? 'checked' : ''}><div><strong>${esc(dish.name)}</strong><div class="small muted">${esc(dish.cuisine)}${dish.allergens.length ? ' · contains ' + esc(dish.allergens.join(', ')) : ''}</div>
          ${bad.length ? `<div class="small" style="color:var(--red)">Blocked: contains ${esc(bad.map(b => b.allergen).join(', '))}</div>` : gap.length ? `<div class="small" style="color:#7a5412">Not tagged ${esc(gap.join(', '))}</div>` : ''}</div></label>`; }).join('')}
        <input type="checkbox" name="dish_ids" value="" hidden></div>
      <label class="field" style="margin-top:10px">Note to household<textarea name="note" maxlength="400" placeholder="Swapped in a lighter soup this week"></textarea></label>`,
      {submitLabel: 'Send menu', submit: async f => {
        const r = await run(() => api(`visits/${d.id}/menu`, {method: 'POST', body: {dish_ids: (f.dish_ids || []).filter(Boolean), note: f.note, version: v.version}}));
        closeModal(); await after(r.warnings.length ? `Menu sent. Note: ${r.warnings.join(', ')} not tagged for every household diet.` : 'Menu sent for approval.');
      }});
  },
  advance: async d => { await run(() => api(`visits/${d.id}/advance`, {method: 'POST', body: {version: Number(d.version)}})); await after('Updated.'); },
  'call-out': d => openModal('Call out of this visit', '<p class="small">The backup ladder runs immediately. Tell the household and backup what happened.</p><label class="field" style="margin-top:10px">Reason<input type="text" name="reason" required maxlength="200" placeholder="Sick"></label>', {submitLabel: 'Call out', danger: true, submit: async f => {
    const r = await run(() => api(`visits/${d.id}/call-out`, {method: 'POST', body: {reason: f.reason, version: Number(d.version)}}));
    closeModal(); await go('home', r.result.searching ? 'Thanks for the notice. We’re asking backup chefs now.' : 'No backup is free. Ops and the household have been notified.');
  }}),
  'cancel-visit': async d => {
    const v = await api('visits/' + d.id);
    openModal('Cancel visit', `<p>${esc(v.cancellation.policy)}</p><p class="small" style="margin-top:8px">Charge: <strong>${money(v.cancellation.labor)}</strong>. Groceries are refunded unless already bought.</p><label class="field" style="margin-top:10px">Reason (optional)<input type="text" name="reason" maxlength="200"></label>`,
      {submitLabel: 'Cancel visit', danger: true, submit: async f => { await run(() => api(`visits/${d.id}/cancel`, {method: 'POST', body: {reason: f.reason, version: Number(d.version)}})); closeModal(); await after('Visit cancelled.'); }});
  },
  fallback: async d => { await run(() => api(`visits/${d.id}/fallback`, {method: 'POST', body: {choice: d.choice, version: Number(d.version)}})); await after(d.choice === 'refund' ? 'Refund issued.' : 'We’ll keep looking and notify you the moment a chef accepts.'); },
  'report-issue': d => openModal('Report an issue', `<label class="field">Type<select name="kind"><option value="quality">Food or service quality</option><option value="allergy">Allergy or safety concern (urgent)</option><option value="other">Something else</option></select></label><label class="field">What happened?<textarea name="summary" required maxlength="500"></textarea></label>`,
    {submitLabel: 'Report', submit: async f => { await run(() => api(`visits/${d.id}/issues`, {method: 'POST', body: f})); closeModal(); await after('Reported. Ops will follow up.'); }}),
  'submit-chef': async () => { await run(() => api('chef/submit', {method: 'POST', body: {}})); await after('Submitted for review.'); },
  'remove-dish': async d => { await run(() => api('dishes/' + d.id, {method: 'DELETE'})); await after('Dish removed.'); },
  'remove-block': async d => { await run(() => api('availability/' + d.id, {method: 'DELETE'})); await after('Block removed.'); },
  'run-scheduler': async () => { const r = await run(() => api('ops/scheduler', {method: 'POST', body: {}})); await after(`Scheduler created ${r.created} visit${r.created === 1 ? '' : 's'}.`); },
  assign: async d => {
    const list = await api(`ops/visits/${d.id}/eligible`);
    openModal('Assign a chef', list.length ? `<p class="small muted">Eligible for this household (area, service, allergies, diet). Free = work or standby time with no clash. Assigning skips the accept step, so call the chef first.</p><div class="radio-cards" style="margin-top:10px">${list.map((c, i) => `<label><input type="radio" name="chef_id" value="${c.id}" ${c.free && !list.slice(0, i).some(x => x.free) ? 'checked' : ''} ${c.free ? '' : 'disabled'}> <strong>${esc(c.name)}</strong>${c.free ? (c.standby ? 'On standby' : 'Free') : 'Not free then'} · score ${c.score}</label>`).join('')}</div>` : '<p>No eligible chefs.</p>',
      {submitLabel: 'Assign', submit: async f => { await run(() => api(`ops/visits/${d.id}/assign`, {method: 'POST', body: f})); closeModal(); await after('Chef assigned.'); }});
  },
  'resolve-issue': d => openModal('Resolve issue', '<label class="field">What was done?<textarea name="resolution" required maxlength="400"></textarea></label><p class="small muted">The household is notified with this text.</p>',
    {submitLabel: 'Resolve', submit: async f => { await run(() => api(`ops/issues/${d.id}/resolve`, {method: 'POST', body: {resolution: f.resolution, version: Number(d.version)}})); closeModal(); await after('Resolved.'); }}),
  vet: async d => {
    const o = await api('ops'), c = o.chefs.find(x => x.id === d.id);
    openModal(`Review ${c.name}`, `<p class="small">${esc(c.bio)}</p><p class="small muted" style="margin-top:6px">${c.dish_count} dishes · ${esc(c.tiers.map(t => TIERS[t].name).join(', '))}</p>
      <label class="field" style="margin-top:12px">Background check<select name="background_check">${['pending', 'clear', 'failed'].map(x => `<option ${c.background_check === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      <label class="small" style="display:block"><input type="checkbox" name="tasting_passed" ${c.tasting_passed ? 'checked' : ''}> Tasting passed</label>
      <label class="small" style="display:block"><input type="checkbox" name="food_handler" ${c.food_handler ? 'checked' : ''}> Food handler card on file</label>
      <label class="field" style="margin-top:12px">Status<select name="status">${['pending', 'active', 'paused'].map(x => `<option ${c.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      ${Object.keys(c.pending_changes || {}).length ? `<fieldset class="card alert"><legend>Requested additions</legend><p class="small">${esc(Object.entries(c.pending_changes).map(([k, v]) => `${k.replace('_', ' ')}: ${v.join(', ')}`).join('; '))}</p><p class="small muted">Allergy training should be backed by a certificate or a supervised tasting.</p>
        <div class="checks" style="margin-top:8px"><label><input type="radio" name="changes" value="" checked>Decide later</label><label><input type="radio" name="changes" value="approve">Approve</label><label><input type="radio" name="changes" value="reject">Reject</label></div></fieldset>` : ''}`,
      {submit: async f => { await run(() => api(`ops/chefs/${d.id}`, {method: 'POST', body: {...f, tasting_passed: !!f.tasting_passed, food_handler: !!f.food_handler, approve_changes: f.changes === 'approve', reject_changes: f.changes === 'reject'}})); closeModal(); await after('Chef updated.'); }});
  },
};

const FORMS = {
  'create-account': async f => {
    const r = await run(() => api('accounts', {method: 'POST', body: f}));
    if (r.check_email) return toast('Check your email for a sign-in link.');
    await refresh(); toast('Welcome to Tidy Chef.'); if (location.hash !== '#home') location.hash = 'home'; else await render();
  },
  'login-link': async f => {
    const r = await run(() => api('auth/link', {method: 'POST', body: f}));
    if (r.link) { location.hash = r.link.split('#')[1]; return; } // demo mode: follow the link directly
    toast('If that email has an account, a sign-in link is on its way.');
  },
  household: async f => {
    const body = {...f, version: f.version === '' ? null : Number(f.version), people: Number(f.people), budget: f.budget_dollars ? dollarsToCents(f.budget_dollars) : 0};
    const had = !!state.boot.household;
    await run(() => api('household', {method: 'PUT', body}));
    await refresh(); // load the new profile before any view reads it
    toast(had ? 'Saved.' : 'Saved. Here are your matches.');
    if (!had && location.hash !== '#match') location.hash = 'match'; else await render();
  },
  playbook: async f => { await run(() => api('playbook', {method: 'POST', body: f})); await after('Added to your playbook.'); },
  'chef-note': async (f, form) => { await run(() => api('playbook', {method: 'POST', body: {kind: 'note', text: f.text, household_id: form.dataset.household}})); await after('Note added.'); },
  'match-filters': async f => { Object.assign(state.cache, {tier: f.tier, grocery_mode: f.grocery_mode, window: f.window, days: (f.days || []).map(Number), showAll: false}); await render(); },
  feed: async f => { state.cache.feed = f; await render(); },
  chef: async f => { await run(() => api('chef', {method: 'PUT', body: {...f, version: f.version === '' ? null : Number(f.version), hourly_rate: dollarsToCents(f.rate_dollars)}})); await after('Profile saved.'); },
  dish: async f => { await run(() => api('dishes', {method: 'POST', body: f})); await after('Dish added.'); },
  post: async f => { await run(() => api('posts', {method: 'POST', body: f})); await after('Posted.'); },
  availability: async f => { await run(() => api('availability', {method: 'POST', body: {date: f.date, start_min: timeToMin(f.start), end_min: timeToMin(f.end), kind: f.kind, repeat_weeks: Number(f.repeat_weeks)}})); await after('Availability added.'); },
  receipt: async (f, form) => { await run(() => api(`visits/${form.dataset.id}/receipts`, {method: 'POST', body: {store: f.store, amount: dollarsToCents(f.amount)}})); await after('Receipt added.'); },
  checklist: async (f, form) => { await run(() => api(`visits/${form.dataset.id}/checklist`, {method: 'POST', body: {items: f, version: Number(form.dataset.version)}})); await after('Checklist saved.'); },
  rate: async (f, form) => { await run(() => api(`visits/${form.dataset.id}/rate`, {method: 'POST', body: {rating: Number(f.rating), review: f.review, share_consent: !!f.share_consent, version: Number(form.dataset.version)}})); await after('Thanks for rating.'); },
};

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const fn = ACTIONS[el.dataset.action];
  if (!fn) return;
  if (el.tagName === 'A' && el.dataset.action === 'close-modal') { closeModal(); return; }
  e.preventDefault();
  el.disabled = true;
  try { await fn(el.dataset, el); } catch { /* reported by run() */ } finally { el.disabled = false; }
});
document.addEventListener('submit', async e => {
  const form = e.target;
  e.preventDefault();
  const btn = form.querySelector('button:not([type=button])');
  if (btn) btn.disabled = true;
  try {
    if (form.matches('[data-modal-form]')) { if (modalSubmit) await modalSubmit(formData(form)); else closeModal(); }
    else if (FORMS[form.dataset.form]) await FORMS[form.dataset.form](formData(form), form);
  } catch { /* reported by run() */ } finally { if (btn) btn.disabled = false; }
});
render.seq = 0;
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

(async () => {
  try { await refresh(); await render(); }
  catch (e) { $('#app').innerHTML = empty('Could not load Tidy Chef', e.message); }
})();
