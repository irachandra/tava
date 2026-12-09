'use client';
import Link from '../AppLink';
import {Check} from 'lucide-react';
import {useState} from 'react';
import {TIERS, ACTIVE_STATES, DAY_NAMES, clock, money, weekday, addDays} from '../../lib/domain.mjs';
import {api, dateLabel, dollarsToCents, formData, hood, plural, timeOf, timeToMin, useApp} from '../lib';
import {Allergen, Button, Card, Checks, CoverStatus, Empty, Field, FormError, LinkButton, Pill, PhotoPicker, VisitRow} from '../ui';

function ChefForm({c = {} as any}: {c?: any}) {
  const {boot, run, refresh} = useApp();
  const cat = boot.catalog;
  const [error, setError] = useState('');
  return <form onSubmit={async e => {
    e.preventDefault(); setError(''); const f = formData(e.currentTarget);
    if (await run(() => api('chef', {method: 'PUT', body: {...f, version: f.version === '' ? null : Number(f.version), hourly_rate: dollarsToCents(f.rate_dollars)}}), 'Profile saved.', setError).catch(() => null)) await refresh();
  }}>
    <input type="hidden" name="version" value={c.version ?? ''} />
    <div className="grid2">
      <Field label="Name households see"><input type="text" name="name" required maxLength={80} defaultValue={c.name || boot.user.name} /></Field>
      <Field label="Hourly rate, $"><input type="number" name="rate_dollars" min={25} max={200} step={1} required inputMode="numeric" defaultValue={c.hourly_rate ? c.hourly_rate / 100 : 45} /></Field>
      <Field label="Home neighborhood"><select name="home_neighborhood" defaultValue={c.home_neighborhood || 'noe-valley'}>{Object.entries(cat.neighborhoods).map(([k, n]: any) => <option key={k} value={k}>{n.name}</option>)}</select></Field>
    </div>
    <Field label="Bio" hint="What you cook, how you work with families."><textarea name="bio" maxLength={600} defaultValue={c.bio || ''} /></Field>
    <fieldset><legend>Neighborhoods you serve <span className="muted">· pick at least one</span></legend><Checks name="neighborhoods" options={Object.keys(cat.neighborhoods)} selected={c.neighborhoods} label={hood} /></fieldset>
    <fieldset><legend>Services you offer <span className="muted">· pick at least one</span></legend><Checks name="tiers" options={Object.keys(cat.tiers)} selected={c.tiers} label={k => (TIERS as any)[k].name} /></fieldset>
    <fieldset><legend>Diets you cook confidently</legend><Checks name="diets" options={cat.diets} selected={c.diets} /></fieldset>
    <fieldset><legend>Allergies you can cook safely around <span className="muted">· new ones are reviewed before they count</span></legend><Checks name="allergy_safe" options={cat.allergens} selected={c.allergy_safe} /></fieldset>
    <FormError message={error} />
    <button className="tc-btn tc-btn--primary">Save profile</button>
  </form>;
}

export function ChefHome() {
  const {boot, run, refresh, go} = useApp();
  const [submitError, setSubmitError] = useState('');
  const c = boot.chef;
  if (!c) return <div style={{maxWidth: 760, margin: '0 auto'}}><div className="page-head"><div><h1 className="t-display">Set up your chef profile</h1>
    <p>Households are matched to you on area, services, diets and allergy training.</p></div></div><Card><ChefForm /></Card></div>;
  const mine = boot.visits.filter((v: any) => v.relation === 'assigned' && ACTIVE_STATES.includes(v.status));
  const offers = boot.visits.filter((v: any) => v.relation === 'offer');
  const backup = boot.visits.filter((v: any) => v.relation === 'backup');
  const past = boot.visits.filter((v: any) => v.relation !== 'backup' && v.relation !== 'offer' && !ACTIVE_STATES.includes(v.status)).reverse();
  const standby = boot.availability.filter((a: any) => a.kind === 'standby');
  const weekEnd = addDays(boot.today, 7);
  const weekPay = mine.filter((v: any) => v.date <= weekEnd).reduce((t: number, v: any) => t + (v.labor || 0), 0);
  const respond = async (id: string, accept: boolean) => {
    const r = await run(() => api(`visits/${id}/offer`, {method: 'POST', body: {accept}}));
    if (r.accepted) await go(`/visit/${id}`, 'You\'re covering this visit. Send a menu next.'); else { await refresh(); }
  };
  const pending = c.pending_changes && Object.keys(c.pending_changes).length > 0;
  return <>
    {c.status !== 'active' && <div style={{marginBottom: 16}}><CoverStatus tone="waiting" title={c.status === 'draft' ? 'Finish your profile' : `Profile ${c.status}`}
      action={c.status === 'draft' ? <div style={{marginTop: 12}}><FormError message={submitError} />
        <div className="row">{c.dishes.length < 3 && <LinkButton href="/profile" small kind="primary">Add dishes ({c.dishes.length} of 3)</LinkButton>}
        <Button kind={c.dishes.length < 3 ? 'secondary' : 'primary'} small onClick={async () => { setSubmitError(''); if (await run(() => api('chef/submit', {method: 'POST', body: {}}), 'Submitted. We\'ll email you to schedule a tasting.', setSubmitError).catch(() => null)) await refresh(); }}>Submit for review</Button></div></div> : undefined}>
      {c.status === 'draft' ? 'Add at least three dishes with allergen tags, then submit. Next: a tasting with our team, your food handler card and a background check.' : c.status === 'pending' ? 'Submitted. Next we\'ll email you to schedule a tasting and ask for your food handler card and background-check consent. Meanwhile, add your available hours.' : 'Your profile is paused, so clients can\'t book you right now.'}</CoverStatus></div>}
    {pending && <div style={{marginBottom: 16}}><CoverStatus tone="waiting" title="Changes waiting for review">
      {Object.entries(c.pending_changes).map(([k, v]: any) => `${k.replace('_', ' ')}: ${v.join(', ')}`).join('; ')}. You'll be matched for these once approved.</CoverStatus></div>}
    <div className="page-head"><div><h1 className="t-display">Your schedule</h1><p>{c.name} · {hood(c.home_neighborhood)}</p></div>
      <LinkButton href="/availability">Add availability</LinkButton></div>
    {offers.length > 0 && <Card style={{marginBottom: 16, borderColor: 'var(--brand-strong)'}}><h2 className="section-title">A household needs a chef</h2>
      <p className="muted">First to accept gets the visit. Their price stays the same; you're paid your own rate.</p>
      <ul className="list list--flush">{offers.map((v: any) => <li key={v.id} className="spread">
        <div><strong>{v.household_name}</strong> · {dateLabel(v.date)} {clock(v.start_min)} · {Math.round(v.minutes / 60)}h<div className="wait-text">Answer by {timeOf(v.offer_expires_at)}</div></div>
        <div className="row"><Link prefetch={false} className="tc-btn tc-btn--quiet tc-btn--sm" href={`/visit/${v.id}`}>Read brief</Link>
          <Button small kind="primary" onClick={() => respond(v.id, true)}>Accept</Button><Button small onClick={() => respond(v.id, false)}>Decline</Button></div></li>)}</ul></Card>}
    <div className="metrics" style={{marginBottom: 16}}>
      <div className="metric"><strong>{money(weekPay)}</strong><span>Your pay, next 7 days</span></div>
      <div className="metric"><strong>{mine.length}</strong><span>Upcoming visits</span></div>
      <div className="metric"><strong>{backup.length}</strong><span>Backup duties</span></div>
      <div className="metric"><strong>{standby.length}</strong><span>Paid standby blocks</span></div>
      <div className="metric"><strong>{c.stats.completed}</strong><span>Completed · {plural(c.stats.cancelled, 'call-out')}</span></div>
    </div>
    <div className="cols cols--even">
      <Card><h2 className="section-title">Your visits</h2>{mine.length ? <ul className="list list--flush">{mine.map((v: any) => <VisitRow key={v.id} v={v} who="household" pay />)}</ul>
        : <Empty title="No visits yet" action={<LinkButton href="/availability">Add availability</LinkButton>}>Add work blocks so households can book you.</Empty>}</Card>
      <Card><h2 className="section-title">You're the backup for</h2><p className="muted">Read these playbooks so you're ready to step in.</p>
        {backup.length ? <ul className="list list--flush">{backup.map((v: any) => <VisitRow key={v.id} v={v} who="household" />)}</ul> : <p className="muted">None right now.</p>}</Card>
    </div>
    {past.length > 0 && <Card style={{marginTop: 16}}><h2 className="section-title">History</h2><ul className="list list--flush">{past.slice(0, 10).map((v: any) => <VisitRow key={v.id} v={v} who="household" pay={v.relation === 'assigned' && v.status === 'completed'} />)}</ul></Card>}
  </>;
}

// Availability works like Rover's and Airbnb's host calendars: a usual week, then a month view where you tap or drag days
// to mark them off or add hours. Booked visits show on the calendar and keep their time.
export function Availability() {
  const {boot, run, refresh, toast} = useApp();
  const [error, setError] = useState('');
  const [month, setMonth] = useState(() => boot.today.slice(0, 7));
  const [selected, setSelected] = useState<string[]>([]);
  const [drag, setDrag] = useState<null | 'add' | 'remove'>(null);
  const [usual, setUsual] = useState({days: [1, 2, 3, 4, 5] as number[], start: '09:00', end: '17:00', kind: 'work', weeks: 4});
  if (!boot.chef) return <Empty title="Set up your profile first" action={<LinkButton href="/" kind="primary">Set up</LinkButton>} />;
  const byDate: Record<string, any[]> = {};
  for (const a of boot.availability) (byDate[a.date] ||= []).push(a);
  const visitsByDate: Record<string, any[]> = {};
  for (const v of boot.visits.filter((v: any) => ['assigned', 'backup'].includes(v.relation) && ACTIVE_STATES.includes(v.status))) (visitsByDate[v.date] ||= []).push(v);
  const [y, m] = month.split('-').map(Number);
  const first = `${month}-01`, daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (weekday(first) + 6) % 7; // Monday first
  const cells = [...Array(lead).fill(null), ...Array.from({length: daysIn}, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  const shift = (n: number) => { const d = new Date(Date.UTC(y, m - 1 + n, 1)); setMonth(d.toISOString().slice(0, 7)); };
  const canBack = month > boot.today.slice(0, 7);
  const state = (d: string) => visitsByDate[d]?.some((v: any) => v.relation === 'assigned') ? 'booked' : byDate[d]?.length ? (visitsByDate[d] ? 'partly' : 'free') : 'off';
  const toggle = (d: string, mode?: 'add' | 'remove') => setSelected(sel => (mode ?? (sel.includes(d) ? 'remove' : 'add')) === 'add' ? (sel.includes(d) ? sel : [...sel, d]) : sel.filter(x => x !== d));
  const mins = (t: string) => timeToMin(t);
  const confirmed = boot.chef.availability_confirmed_at;
  const markOff = async () => {
    const r = await run(() => api('availability/clear', {method: 'POST', body: {dates: selected}}));
    toast(r.kept.length ? `Marked off. ${plural(r.kept.length, 'day')} with a booked visit kept its hours: call out of the visit instead.` : `Marked ${plural(selected.length, 'day')} off.`);
    setSelected([]); await refresh();
  };
  const addHours = async () => {
    let added = 0, skipped = 0, why = '';
    for (const d of selected) {
      try { await api('availability', {method: 'POST', body: {date: d, start_min: mins(usual.start), end_min: mins(usual.end), kind: usual.kind, repeat_weeks: 1}}); added++; }
      catch (e: any) { skipped++; why = why || e?.message || ''; }
    }
    toast(`Added ${clock(mins(usual.start))}–${clock(mins(usual.end))} on ${plural(added, 'day')}${skipped ? `; skipped ${plural(skipped, 'day')}${why ? ` (${why.replace(/\.$/, '')})` : ''}` : ''}.`);
    setSelected([]); await refresh();
  };
  const one = selected.length === 1 ? selected[0] : null;
  return <>
    <div className="page-head"><div><h1 className="t-display">Availability</h1><p>Set your usual week, then tap or drag days on the calendar to mark them off or add hours. Households can only book you inside work hours.</p></div>
      <div className="confirm-cal"><Button onClick={async () => { await run(() => api('availability/confirm', {method: 'POST', body: {}}), 'Thanks. Your profile shows your calendar is up to date.'); await refresh(); }}>My calendar is up to date</Button>
        <span className="muted">{confirmed ? `Last confirmed ${dateLabel(confirmed.slice(0, 10))}` : 'Not confirmed yet'}</span></div></div>
    <div className="cols cols--calendar">
      <div className="stack">
        <Card as="form" onSubmit={async (e: any) => {
          e.preventDefault(); setError('');
          const r = await run(() => api('availability/week', {method: 'POST', body: {weekdays: usual.days, start_min: mins(usual.start), end_min: mins(usual.end), kind: usual.kind, weeks: usual.weeks}}), undefined, setError).catch(() => null);
          if (r) { toast(`Added ${plural(r.added, 'block')}${r.skipped ? `; skipped ${plural(r.skipped, 'day')} that already had overlapping time` : ''}.`); await refresh(); }
        }}><h2 className="section-title">Your usual week</h2>
          <div className="tc-slots" role="group" aria-label="Days you usually work">{[1, 2, 3, 4, 5, 6, 0].map(d =>
            <button key={d} type="button" className="tc-slot" aria-pressed={usual.days.includes(d)} onClick={() => setUsual(u => ({...u, days: u.days.includes(d) ? u.days.filter(x => x !== d) : [...u.days, d]}))}>{DAY_NAMES[d].slice(0, 3)}</button>)}</div>
          <div className="grid2" style={{marginTop: 12}}>
            <Field label="From"><input type="time" value={usual.start} onChange={e => setUsual({...usual, start: e.target.value})} required /></Field>
            <Field label="To"><input type="time" value={usual.end} onChange={e => setUsual({...usual, end: e.target.value})} required /></Field>
            <Field label="Type"><select value={usual.kind} onChange={e => setUsual({...usual, kind: e.target.value})}><option value="work">Work (bookable)</option><option value="standby">Standby (paid on call)</option></select></Field>
            <Field label="For the next"><select value={usual.weeks} onChange={e => setUsual({...usual, weeks: Number(e.target.value)})}>{[1, 2, 4, 8, 12].map(n => <option key={n} value={n}>{plural(n, 'week')}</option>)}</select></Field>
          </div>
          <FormError message={error} />
          <button className="tc-btn tc-btn--primary">Add my usual week</button>
          <p className="muted" style={{fontSize: 13, margin: '8px 0 0'}}>Days that already have overlapping time are skipped. The same hours are used when you add hours to days on the calendar.</p></Card>
        {one && <Card><h2 className="section-title">{longDateOf(one)}</h2>
          {(visitsByDate[one] || []).map((v: any) => <p key={v.id} style={{margin: '0 0 8px'}}><Link prefetch={false} href={`/visit/${v.id}`}>{clock(v.start_min)} · {v.household_name}{v.relation === 'backup' ? ' (you’re the backup)' : ''}</Link></p>)}
          {(byDate[one] || []).length ? <ul className="list list--flush">{byDate[one].map(a => <li key={a.id} className="spread">
            <span>{clock(a.start_min)}–{clock(a.end_min)} <Pill tone={a.kind === 'standby' ? 'brand' : 'ok'}>{a.kind === 'standby' ? 'Standby' : 'Work'}</Pill></span>
            <Button small kind="quiet" aria-label={`Remove ${dateLabel(one)} ${clock(a.start_min)} block`} onClick={async () => { await run(() => api('availability/' + a.id, {method: 'DELETE'}), 'Block removed.'); await refresh(); }}>Remove</Button></li>)}</ul>
            : <p className="muted">No hours this day.</p>}</Card>}
      </div>
      <Card className="calendar-card"><div className="cal-head">
          <Button small kind="quiet" aria-label="Previous month" onClick={() => shift(-1)} disabled={!canBack}>‹</Button>
          <h2 className="section-title" style={{margin: 0}}>{new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', {month: 'long', year: 'numeric', timeZone: 'UTC'})}</h2>
          <Button small kind="quiet" aria-label="Next month" onClick={() => shift(1)}>›</Button></div>
        <div className="cal-legend" aria-hidden="true"><span className="cal-key cal-key--free" />Free to book<span className="cal-key cal-key--partly" />Some time booked<span className="cal-key cal-key--booked" />Visit booked<span className="cal-key cal-key--off" />Off</div>
        <div className="cal-grid" role="group" aria-label="Calendar days. Select days, then choose an action below." onPointerUp={() => setDrag(null)} onPointerLeave={() => setDrag(null)}>
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <div key={d} className="cal-dow" aria-hidden="true">{d}</div>)}
          {cells.map((d, i) => d === null ? <div key={'x' + i} /> : (() => {
            const past = d < boot.today, st = state(d), sel = selected.includes(d);
            const hours = (byDate[d] || []).map(a => `${clock(a.start_min)}–${clock(a.end_min)}${a.kind === 'standby' ? ' standby' : ''}`).join(', ');
            const vs = visitsByDate[d] || [];
            return <button key={d} type="button" disabled={past} aria-pressed={sel}
              className={`cal-day cal-day--${past ? 'past' : st}${sel ? ' is-selected' : ''}${d === boot.today ? ' is-today' : ''}`}
              onPointerDown={e => { if (past) return; e.preventDefault(); const mode = sel ? 'remove' : 'add'; setDrag(mode); toggle(d, mode); }}
              onPointerEnter={() => { if (drag && !past) toggle(d, drag); }}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(d); } }}>
              <span className="cal-num">{Number(d.slice(8))}</span>
              <span className="sr-only">{`${longDateOf(d)}: ${vs.length ? plural(vs.length, 'visit') + ', ' : ''}${hours || 'off'}`}</span>
              {vs.length > 0 && <span className="cal-dot" aria-hidden="true">{vs.length}</span>}
            </button>; })())}
        </div>
        <div className="cal-actions" aria-live="polite">{selected.length ? <>
          <span><strong>{plural(selected.length, 'day')}</strong> selected</span>
          <div className="row"><Button small onClick={addHours}>Add {clock(mins(usual.start))}–{clock(mins(usual.end))}</Button><Button small onClick={markOff}>Mark off</Button><Button small kind="quiet" onClick={() => setSelected([])}>Clear</Button></div></>
          : <span className="muted">Tap a day to see its hours, or drag across days to change several at once.</span>}</div>
      </Card>
    </div>
  </>;
}
const longDateOf = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', {weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC'});

export function ChefProfile() {
  const {boot, run, refresh} = useApp();
  const [dishError, setDishError] = useState('');
  const [postPhoto, setPostPhoto] = useState('');
  const [removed, setRemoved] = useState<any>(null);
  const c = boot.chef;
  if (!c) return <Empty title="Set up your profile first" action={<LinkButton href="/" kind="primary">Set up</LinkButton>} />;
  const cat = boot.catalog;
  return <>
    <div className="page-head"><div><h1 className="t-display">Profile and dishes</h1><p>Menus are built from your dishes. Allergen tags block a dish for allergic households, so be precise.</p></div>
      <LinkButton href={`/chef/${c.id}`}>See public profile</LinkButton></div>
    <div className="cols cols--profile">
      <div className="stack">
        <Card><h2 className="section-title">Your photo</h2>
          <p className="muted">A clear, friendly photo of you. Clients book people they can picture in their kitchen.</p>
          <PhotoPicker label="your photo" shape="round" current={c.photo} onUploaded={async url => { await run(() => api('chef/photo', {method: 'POST', body: {photo: url}}), 'Photo saved.'); await refresh(); }} /></Card>
        <Card><h2 className="section-title">Profile</h2><ChefForm c={c} /></Card>
      </div>
      <div className="stack">
        <Card><h2 className="section-title">Dishes</h2>
          {removed && <div className="undo-bar" role="status"><span>Removed {removed.name}.</span>
            <Button small onClick={async () => { await run(() => api(`dishes/${removed.id}/restore`, {method: 'POST', body: {}}), 'Dish restored.'); setRemoved(null); await refresh(); }}>Undo</Button></div>}
          {c.dishes.length ? <ul className="list list--flush">{c.dishes.map((d: any) => <li key={d.id} className="spread dish-row">
            <PhotoPicker label="photo" name={d.name} current={d.photo} onUploaded={async url => { await run(() => api(`dishes/${d.id}/photo`, {method: 'POST', body: {photo: url}}), 'Dish photo saved.'); await refresh(); }} />
            <div style={{flex: 1}}>
            <strong>{d.name}</strong> {d.times_cooked > 0 && <span className="tc-badge"><Check className="tc-icon-sm" aria-hidden="true" />Cooked on {d.times_cooked} Tava {d.times_cooked === 1 ? 'visit' : 'visits'}</span>}
            <div className="muted" style={{fontSize: 13}}>{d.cuisine} · {d.tags.join(', ') || 'no diet tags'}</div>
            {d.allergens.length > 0 && <div className="row" style={{marginTop: 6}}>{d.allergens.map((x: string) => <Allergen key={x} name={x} />)}</div>}</div>
            <Button small kind="quiet" aria-label={`Remove ${d.name}`} onClick={async () => { await run(() => api('dishes/' + d.id, {method: 'DELETE'})); setRemoved(d); await refresh(); }}>Remove</Button></li>)}</ul>
            : <Empty title="No dishes yet">Add at least three to submit your profile.</Empty>}
          <form style={{marginTop: 16, borderTop: '1px solid var(--line)', paddingTop: 16}} onSubmit={async e => {
            e.preventDefault(); const form = e.currentTarget; setDishError('');
            if (await run(() => api('dishes', {method: 'POST', body: formData(form)}), 'Dish added.', setDishError).catch(() => null)) { form.reset(); await refresh(); }
          }}><div className="grid2">
              <Field label="Dish"><input type="text" name="name" required maxLength={80} /></Field>
              <Field label="Cuisine"><select name="cuisine">{cat.cuisines.map((x: string) => <option key={x}>{x}</option>)}</select></Field></div>
            <fieldset><legend>Fits diets</legend><Checks name="tags" options={cat.diets} /></fieldset>
            <fieldset><legend>Contains allergens <span className="muted">· a tagged dish is blocked for allergic clients, so be precise</span></legend><Checks name="allergens" options={cat.allergens} /></fieldset>
            <FormError message={dishError} />
            <button className="tc-btn tc-btn--secondary">Add dish</button></form></Card>
        <Card as="form" onSubmit={async (e: any) => {
          e.preventDefault(); const form = e.currentTarget;
          if (await run(() => api('posts', {method: 'POST', body: {...formData(form), photo: postPhoto}}), 'Posted.').catch(() => null)) { form.reset(); setPostPhoto(''); }
        }}><h2 className="section-title">Post to your portfolio</h2>
          <p className="muted">Posts from rated visits are marked verified and show first. Only photos of your food: no clients, faces or their homes.</p>
          <PhotoPicker label="photo" current={postPhoto} onUploaded={async url => setPostPhoto(url)} />
          <Field label="Dish"><select name="dish_id"><option value="">(none)</option>{c.dishes.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
          <Field label="Caption"><input type="text" name="caption" required maxLength={280} /></Field>
          <button className="tc-btn tc-btn--secondary">Post</button></Card>
      </div>
    </div>
  </>;
}
