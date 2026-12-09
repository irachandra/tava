'use client';
import Link from '../AppLink';
import {useRouter, useSearchParams} from 'next/navigation';
import {useEffect, useState} from 'react';
import {Check, UtensilsCrossed} from 'lucide-react';
import {TIERS, GROCERY_MODES, DAY_NAMES, ACTIVE_STATES, NEIGHBORHOODS, PLAN_BACKUP_INCLUDED, money, clock, weekday} from '../../lib/domain.mjs';
import {api, dateLabel, dollarsToCents, firstName, formData, hood, plural, uid, useApp, useLoad, peekSearch, takeReturn, track} from '../lib';
import {Allergen, Avatar, Button, Card, Checks, CoverStatus, Empty, Field, FitScore, FormError, LinkButton, PeopleStepper, Pill, PriceBox, PriceLine, ReviewQuote, Stars, TrustBadges, VisitRow} from '../ui';

// ---------- Profile form (onboarding and playbook page) ----------
// Neighborhood first (out-of-area people learn it before filling anything else), then the safety essentials,
// then everything optional folded away. A new profile starts from what they already searched for.
export function HouseholdForm({h = {} as any, onSaved}: {h?: any, onSaved: (had: boolean) => void}) {
  const {boot, run, refresh} = useApp();
  const c = boot.catalog;
  const searched = h.id ? {} : peekSearch();
  const [hoodKey, setHood] = useState<string>(h.neighborhood || (NEIGHBORHOODS as any)[searched.neighborhood || '']?.pilot && searched.neighborhood || 'noe-valley');
  const [error, setError] = useState('');
  const outside = !(NEIGHBORHOODS as any)[hoodKey]?.pilot;
  const tierDefault = h.tier || ((TIERS as any)[searched.service || ''] ? searched.service : 'meal_prep');
  return <form onSubmit={async e => {
    e.preventDefault(); setError('');
    const f = formData(e.currentTarget);
    const body = {...f, version: f.version === '' ? null : Number(f.version), people: Number(f.people), budget: f.budget_dollars ? dollarsToCents(f.budget_dollars) : 0};
    const had = !!boot.household;
    await run(() => api('household', {method: 'PUT', body}), had ? 'Saved.' : (outside ? "Saved. You're on the waitlist." : 'Saved. Here are your matches.'), setError).catch(() => null) && (await refresh(), onSaved(had));
  }}>
    <input type="hidden" name="version" value={h.version ?? ''} />
    <Field label="Your neighborhood"><select name="neighborhood" value={hoodKey} onChange={e => setHood(e.target.value)}>
      {Object.entries(c.neighborhoods).map(([k, n]: any) => <option key={k} value={k}>{n.name}{n.pilot ? '' : ' (waitlist)'}</option>)}</select></Field>
    {outside && !h.id && <div style={{margin: '-4px 0 16px'}}><CoverStatus tone="waiting" title="We're not cooking there yet">The pilot covers Noe Valley, Glen Park and Bernal Heights. Add your name below and we'll email you when we open near you. The rest is optional.</CoverStatus></div>}
    <div className="grid2">
      <Field label="Your name" hint="Or a household name, shown to your chef."><input type="text" name="name" required maxLength={80} defaultValue={h.name || boot.user?.name || ''} placeholder="Alex Chen" autoComplete="name" /></Field>
      <PeopleStepper name="people" value={h.people || 2} />
    </div>
    <fieldset><legend>Allergies <span className="muted">· we only show chefs set up for every one</span></legend><Checks name="allergies" options={c.allergens} selected={h.allergies} />
      <Field label="Other allergies" hint="Anything not listed, such as mustard or kiwi. Every chef sees it and must confirm their menu avoids it."><input type="text" name="other_allergies" maxLength={200} defaultValue={h.other_allergies || ''} placeholder="None" /></Field></fieldset>
    <fieldset><legend>Your goals <span className="muted">· optional, shared with your chef</span></legend><Checks name="goals" options={c.goals || []} selected={h.goals} /></fieldset>
    <fieldset><legend>Diets <span className="muted">· chefs must cook every one you pick</span></legend><Checks name="diets" options={c.diets} selected={h.diets} /></fieldset>
    <fieldset><legend>Service you want most</legend><div className="choice-cards">{Object.entries(c.tiers).map(([k, t]: any) =>
      <label key={k} className="choice"><input type="radio" name="tier" value={k} defaultChecked={tierDefault === k} /><div><strong>{t.name}</strong><span>{t.blurb}{t.mealsPerPerson ? ` About ${plural(t.mealsPerPerson, 'meal')} per person.` : ''}</span></div></label>)}</div></fieldset>
    <details className="more-prefs" open={!!h.id}>
      <summary>More preferences <span className="muted">(optional: cuisines, groceries, budget, kitchen notes)</span></summary>
      <fieldset><legend>Cuisines you love</legend><Checks name="cuisines" options={c.cuisines} selected={h.cuisines} /></fieldset>
      <div className="grid2">
        <Field label="Groceries"><select name="grocery_mode" defaultValue={h.grocery_mode || 'chef_shops'}>{Object.entries(c.groceryModes).map(([k, g]: any) => <option key={k} value={k}>{g.name}: {g.blurb}</option>)}</select></Field>
        <Field label="Weekly budget" hint="Including groceries."><input type="number" name="budget_dollars" min={0} step={10} inputMode="numeric" placeholder="$" defaultValue={h.budget ? h.budget / 100 : ''} /></Field>
      </div>
      <Field label="Dislikes"><input type="text" name="dislikes" maxLength={300} defaultValue={h.dislikes || ''} placeholder="Cilantro, very spicy food" /></Field>
      <Field label="Kitchen notes" hint="Shared with your chef and any backup."><textarea name="kitchen_notes" maxLength={500} defaultValue={h.kitchen_notes || ''} placeholder="Small kitchen, induction stove, glass containers in the top cupboard" /></Field>
    </details>
    {h.id ? <div className="grid2">
      <Field label="Address" hint="Only your assigned chef and our team see this."><input type="text" name="address" maxLength={160} autoComplete="street-address" defaultValue={h.address || ''} /></Field>
      <Field label="Access notes" hint="Only your assigned chef sees these."><input type="text" name="access_notes" maxLength={300} defaultValue={h.access_notes || ''} /></Field>
    </div> : <p className="muted" style={{fontSize: 14}}>We'll ask for your address when you book, not before.</p>}
    <FormError message={error} />
    <button className="tc-btn tc-btn--primary">{h.id ? 'Save profile' : outside ? 'Join the waitlist' : 'Save and see my matches'}</button>
  </form>;
}

// ---------- Home ----------
export function HouseholdHome() {
  const {boot} = useApp();
  const router = useRouter();
  const h = boot.household;
  if (!h) return <div style={{maxWidth: 760, margin: '0 auto'}}>
    <div className="page-head"><div><h1 className="t-display">Tell us what you eat</h1><p>About a minute. Allergies are a hard filter: we only show chefs set up for every one.</p></div></div>
    <Card><HouseholdForm onSaved={() => router.push(takeReturn() || '/match')} /></Card></div>;
  const upcoming = boot.visits.filter((v: any) => ACTIVE_STATES.includes(v.status));
  const past = boot.visits.filter((v: any) => !ACTIVE_STATES.includes(v.status)).reverse();
  const plan = boot.plans.find((p: any) => p.status !== 'ended');
  const todo = [
    ...boot.visits.filter((v: any) => v.coverage === 'fallback_offered' && v.status === 'uncovered').map((v: any) => ({id: v.id, tone: 'danger', text: <><strong>No chef is free on {dateLabel(v.date)}.</strong> Choose a refund or have us keep looking.</>})),
    ...boot.visits.filter((v: any) => v.status === 'menu_proposed').map((v: any) => ({id: v.id, tone: 'waiting', text: <><strong>Approve the menu</strong> for {dateLabel(v.date)}</>})),
    ...boot.visits.filter((v: any) => v.status === 'completed' && !v.rating && v.chef_id).slice(0, 2).map((v: any) => ({id: v.id, tone: 'neutral', text: <><strong>Rate</strong> your {dateLabel(v.date)} visit</>})),
  ];
  const next = upcoming[0];
  return <>
    {h.waitlisted && <div style={{marginBottom: 16}}><CoverStatus tone="waiting" title={`You're on the waitlist for ${hood(h.neighborhood)}`}
      action={<div className="row" style={{marginTop: 12}}><LinkButton href="/details">Change neighborhood</LinkButton><LinkButton href="/chefs">Browse chefs</LinkButton></div>}>
      The pilot serves Noe Valley, Glen Park and Bernal Heights so every household has a backup chef nearby. We'll email {boot.user?.email || 'you'} when we open near you.</CoverStatus></div>}
    <div className="page-head">
      <div><h1 className="t-display">{h.name}</h1>
        <p>{hood(h.neighborhood)} · cooking for {h.people}</p>
        <div className="row" style={{marginTop: 10}}>{h.allergies.length || h.other_allergies ? <>{h.allergies.map((a: string) => <Allergen key={a} name={a} />)}{h.other_allergies && <Allergen name={`Also: ${h.other_allergies}`} />}</> : <span className="muted" style={{fontSize: 14}}>No allergies listed</span>}</div></div>
      <div className="row"><LinkButton href="/details">Edit details</LinkButton>{!h.waitlisted && !plan && <LinkButton href="/match" kind="primary">Find a chef</LinkButton>}</div>
    </div>
    {todo.length > 0 && <Card className="card--sunk" style={{marginBottom: 16}}><h2 className="section-title">Needs you</h2>
      <ul className="list list--flush">{todo.map((t, i) => <li key={i}><Link prefetch={false} href={`/visit/${t.id}`} className="spread" style={{color: 'inherit', textDecoration: 'none'}}><span>{t.text}</span><Pill tone={t.tone}>Open</Pill></Link></li>)}</ul></Card>}
    <div className="cols">
      <div className="stack">
        {next && <NextVisit v={next} />}
        <Card><h2 className="section-title">Upcoming</h2>{upcoming.length ? <ul className="list list--flush">{upcoming.map((v: any) => <VisitRow key={v.id} v={v} />)}</ul>
          : <Empty title="Nothing scheduled">Book a trial or start a weekly plan.</Empty>}</Card>
        {past.length > 0 && <Card><h2 className="section-title">Past visits</h2><ul className="list list--flush">{past.slice(0, 8).map((v: any) => <VisitRow key={v.id} v={v} />)}</ul></Card>}
      </div>
      <PlanCard plan={plan} />
    </div>
  </>;
}

function NextVisit({v}: {v: any}) {
  const title = v.status === 'uncovered' ? (v.coverage === 'fallback_offered' ? 'We couldn\'t confirm a chef yet' : 'Finding your backup chef') : `${v.chef_name || 'Your chef'} is cooking`;
  return <Link prefetch={false} href={`/visit/${v.id}`} className="card" style={{display: 'block', color: 'inherit', textDecoration: 'none', background: 'var(--fig)', borderColor: 'transparent'}}>
    <p className="t-caption" style={{color: 'var(--on-fig)', opacity: .8, textTransform: 'uppercase'}}>Next visit</p>
    <p className="t-title" style={{color: 'var(--on-fig)', marginTop: 4}}>{dateLabel(v.date)}, {clock(v.start_min)}</p>
    <p style={{color: 'var(--on-fig)', margin: '4px 0 0'}}>{title} · {(TIERS as any)[v.tier].name}</p>
  </Link>;
}

function PlanCard({plan}: {plan: any}) {
  const {boot, run, refresh, openModal, closeModal, toast} = useApp();
  if (!plan) return <Card><h2 className="section-title">Your plan</h2><p className="muted">No plan yet. You can start with one trial visit, then switch to weekly with the same chef.</p>
    {boot.household?.waitlisted ? <LinkButton href="/chefs">Browse chefs</LinkButton> : <LinkButton href="/match" kind="primary">See my matches</LinkButton>}</Card>;
  const change = (op: 'pause' | 'resume' | 'end') => {
    const words = {pause: ['Pause plan', 'Visits more than 48 hours away are cancelled at no charge. Visits inside 48 hours stay on, so your chef is paid.'],
      resume: ['Resume plan', 'We\'ll book your next 4 visits with the same chef.'], end: ['End plan', 'Visits more than 48 hours away are cancelled at no charge. This can\'t be undone.']}[op];
    openModal({title: words[0], body: <p>{words[1]}</p>, submitLabel: words[0], cancelLabel: op === 'resume' ? 'Not now' : 'Keep plan', danger: op === 'end', submit: async () => {
      const r = await run(() => api(`plans/${plan.id}/${op}`, {method: 'POST', body: {}}));
      closeModal(); await refresh();
      toast(r.kept?.length ? `Done. ${r.kept.map(dateLabel).join(', ')} stays on (inside 48 hours).` : 'Done.');
    }});
  };
  const changeBackup = async () => {
    const m = await run(() => api(`matches?tier=${plan.tier}&grocery_mode=${plan.grocery_mode}`));
    const options = m.results.filter((r: any) => r.chef.id !== plan.chef_id);
    openModal({title: 'Change backup chef', submit: async f => { await run(() => api(`plans/${plan.id}/backup`, {method: 'POST', body: f})); closeModal(); await refresh(); toast('Backup updated.'); },
      body: <><p className="muted">Only chefs who say they can cook around {boot.household.allergies.join(', ') || 'your allergies'} and who cover your area are listed.</p>
        <div className="choice-cards" style={{gridTemplateColumns: '1fr'}}>{options.map((r: any) => <label key={r.chef.id} className="choice">
          <input type="radio" name="backup_chef_id" value={r.chef.id} defaultChecked={r.chef.id === plan.backup_chef_id} />
          <div><strong>{r.chef.name}</strong><span>{r.reasons.slice(0, 2).join(' · ')}</span></div></label>)}</div></>});
  };
  return <Card><h2 className="section-title">Your plan</h2>
    <div className="row" style={{gap: 12, alignItems: 'center'}}><Avatar name={plan.chef_name} size={44} ring={false} />
      <div><strong>{plan.chef_name}</strong><div className="muted" style={{fontSize: 14}}>{(TIERS as any)[plan.tier].name} · {plan.cadence === 'biweekly' ? 'every other' : 'every'} {DAY_NAMES[plan.weekday]} at {clock(plan.start_min)}</div></div></div>
    <div style={{marginTop: 16}}>{plan.backup_name
      ? <CoverStatus tone="confirmed" title={`${firstName(plan.backup_name)} is your backup`}>Briefed on your playbook. Steps in at the same price if {firstName(plan.chef_name)} can't make it.</CoverStatus>
      : <CoverStatus tone="waiting" title="No named backup">We'll ask standby chefs if your chef can't come.</CoverStatus>}</div>
    {plan.status === 'paused' && <p style={{marginTop: 12}}><Pill tone="waiting">Paused</Pill></p>}
    <div className="row" style={{marginTop: 16}}>
      <Button small onClick={changeBackup}>Change backup</Button>
      {plan.status === 'active' ? <Button small onClick={() => change('pause')}>Pause</Button> : <Button small onClick={() => change('resume')}>Resume</Button>}
      <Button small kind="quiet" onClick={() => change('end')}>End plan</Button>
    </div></Card>;
}

// ---------- Matching ----------
const WINDOWS: Record<string, [string, number, number]> = {any: ['Any time', 0, 1439], morning: ['Morning', 540, 720], afternoon: ['Afternoon', 720, 960], evening: ['Evening', 960, 1140]};

export function Match() {
  const {boot, cache} = useApp();
  const params = useSearchParams();
  const wanted = params?.get('chef') || '';
  // From the "Keep your chef every week?" card: the trial's weekday and time come along, so the same slot is picked.
  const preferDay = params?.get('day') != null && params.get('day') !== '' ? Number(params.get('day')) : null;
  const preferAt = params?.get('at') ? Number(params.get('at')) : null;
  const h = boot.household;
  const [f, setF] = useState(() => preferDay != null ? {tier: params?.get('tier') || h?.tier, grocery_mode: h?.grocery_mode, window: 'any', days: [preferDay]}
    : cache.matchFilters || {tier: h?.tier, grocery_mode: h?.grocery_mode, window: 'any', days: [] as number[]});
  const [showAll, setShowAll] = useState(false);
  const [wideScreen] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches);
  const [, from, to] = WINDOWS[f.window];
  const [m, error] = useLoad(() => api(`matches?tier=${f.tier}&grocery_mode=${f.grocery_mode}&days=${f.days.join(',')}&from=${from}&to=${to}`), [f.tier, f.grocery_mode, f.window, f.days.join(',')]);
  if (!h) return <Empty title="Tell us about your household first" action={<LinkButton href="/" kind="primary">Start</LinkButton>} />;
  const set = (patch: any) => { const next = {...f, ...patch}; cache.matchFilters = next; setF(next); setShowAll(false); };
  useEffect(() => { if (m && !m.waitlisted) track('matches_view', {source: 'account', results: String(m.results.length)}); }, [!!m]); // eslint-disable-line react-hooks/exhaustive-deps
  if (m?.waitlisted) return <Card><h1 className="t-title">We're not in {m.neighborhood} yet</h1><p className="muted" style={{marginTop: 8}}>You're on the waitlist. The pilot covers Noe Valley, Glen Park and Bernal Heights so every household has a backup chef nearby. We'll email {boot.user?.email || 'you'} when we open near you.</p>
    <div className="row" style={{marginTop: 12}}><LinkButton href="/details" kind="primary">Change neighborhood</LinkButton><LinkButton href="/chefs">Browse chefs anyway</LinkButton></div></Card>;
  // A chef they picked before signing up goes first, so they land where they left off.
  const ordered = m ? (wanted ? [...m.results.filter((r: any) => r.chef.id === wanted), ...m.results.filter((r: any) => r.chef.id !== wanted)] : m.results) : [];
  const wantedMissing = !!(m && wanted && !m.results.some((r: any) => r.chef.id === wanted));
  const shown = showAll ? ordered : ordered.slice(0, 5);
  return <>
    <div className="page-head"><div><h1 className="t-display">Your matches</h1>
      <p>{h.allergies.length ? `Chefs who say they can cook around ${h.allergies.join(', ')}` : 'Chefs who fit your profile'}{h.diets.length ? ` · ${h.diets.join(', ')}` : ''} · {plural(h.people, 'person', 'people')}. Prices include estimated groceries.</p></div></div>
    {wantedMissing && <div style={{marginBottom: 12}}><CoverStatus tone="waiting" title="The chef you picked isn't a match for your profile">They may not cover your area or every allergy and diet you listed. Here are the chefs who do.</CoverStatus></div>}
    <details className="filters" open={wideScreen}>
      <summary className="filters__summary"><span>Filters</span><span className="muted">{(TIERS as any)[f.tier]?.name} · {(GROCERY_MODES as any)[f.grocery_mode]?.name} · {WINDOWS[f.window][0]}{f.days.length ? ` · ${f.days.map((d: number) => DAY_NAMES[d].slice(0, 3)).join(', ')}` : ''}</span></summary>
      <div className="filters__grid">
        <Field label="Service"><select value={f.tier} onChange={e => set({tier: e.target.value})}>{Object.entries(TIERS).map(([k, t]: any) => <option key={k} value={k}>{t.name} ({t.hours}h)</option>)}</select></Field>
        <Field label="Groceries"><select value={f.grocery_mode} onChange={e => set({grocery_mode: e.target.value})}>{Object.entries(GROCERY_MODES).map(([k, g]: any) => <option key={k} value={k}>{g.name}</option>)}</select></Field>
        <Field label="Time of day"><select value={f.window} onChange={e => set({window: e.target.value})}>{Object.entries(WINDOWS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      </div>
      <div className="field__label" style={{marginBottom: 6}}>Days that work</div>
      <div className="tc-slots" role="group" aria-label="Days that work">{[1, 2, 3, 4, 5, 6, 0].map(d =>
        <button key={d} type="button" className="tc-slot" aria-pressed={f.days.includes(d)} onClick={() => set({days: f.days.includes(d) ? f.days.filter((x: number) => x !== d) : [...f.days, d]})}>{DAY_NAMES[d].slice(0, 3)}</button>)}</div>
    </details>
    {m?.excluded > 0 && <p className="muted" style={{fontSize: 14, margin: '0 0 12px'}}>{plural(m.excluded, 'chef')} hidden: they don't cover your area, service, allergies or diet.</p>}
    {error ? <Empty title="Couldn't load matches">{error}</Empty> : !m ? <div className="stack"><div className="skeleton" /><div className="skeleton" /></div>
      : !m.results.length ? <Empty title="No chefs fit yet">Try another service or more days. Allergies always stay a hard filter.</Empty>
      : <div className="stack">{shown.map((r: any, i: number) => <ChefMatch key={r.chef.id} r={r} best={i === 0 && r.chef.id !== wanted} chosen={!!wanted && r.chef.id === wanted} m={m} preferAt={r.chef.id === wanted ? preferAt : null} />)}
        {m.results.length > shown.length && <div style={{textAlign: 'center'}}><Button onClick={() => setShowAll(true)}>Show {plural(m.results.length - shown.length, 'more chef')}</Button></div>}</div>}
  </>;
}

function PlanDates({input}: {input: Record<string, string>}) {
  const [cadence, setCadence] = useState('weekly');
  const query = new URLSearchParams({...input, cadence}).toString();
  const [preview, error] = useLoad(async () => ({query, dates: await api('plans/preview?' + query)}), [query]);
  const dates = preview?.query === query ? preview.dates : null;
  const ready = dates?.every((d: any) => d.available && !d.householdConflict);
  return <>
    <Field label="How often"><select name="cadence" value={cadence} onChange={e => setCadence(e.target.value)}><option value="weekly">Every week</option><option value="biweekly">Every other week</option></select></Field>
    <fieldset>
      <legend>Your first four visits</legend>
      <div aria-live="polite">{error ? <FormError message={error} /> : !dates ? <p>Checking availability…</p> :
        <ul>{dates.map((d: any) => <li key={d.date}>{dateLabel(d.date)} · {d.householdConflict ? 'You already have a visit' : d.available ? 'Available' : 'Chef unavailable'}</li>)}</ul>}</div>
      <input type="hidden" name="dates_available" value={ready ? cadence : ''} />
    </fieldset>
  </>;
}

// onGuest: a visitor without an account. Booking buttons hand off to sign-up instead of opening a sheet.
export function ChefMatch({r, best, chosen = false, m, onGuest, preferAt = null}: {r: any, best: boolean, chosen?: boolean, m: any, onGuest?: (r: any) => void, preferAt?: number | null}) {
  const {boot, run, openModal, closeModal, go} = useApp();
  const [slot, setSlot] = useState(() => { if (preferAt == null) return 0; const i = r.openings.findIndex((o: any) => o.start_min === preferAt); return i >= 0 ? i : 0; });
  const q = r.quote, first = firstName(r.chef.name), picked = r.openings[slot];
  const addressFields = boot.household?.address ? null : <>
    <Field label="Address where your chef will cook"><input type="text" name="address" required maxLength={160} autoComplete="street-address" /></Field>
    <Field label="Access notes" hint="Gate codes, parking. Only your chef sees these."><input type="text" name="access_notes" maxLength={300} /></Field></>;
  const bookTrial = () => {
    if (onGuest) return onGuest(r);
    track('booking_sheet_open', {chef_id: r.chef.id, kind: 'trial'});
    const key = uid();  // one key per sheet: a double submit can't book twice
    openModal({title: 'Book a trial visit', submitLabel: 'Book trial', body: <>
      <p>{(TIERS as any)[m.tier].name} with <strong>{r.chef.name}</strong> on <strong>{dateLabel(picked.date)} at {clock(picked.start_min)}</strong>.</p>
      <p className="muted">One visit to see if it's a fit. Afterwards you can start a weekly plan with {first}.</p>
      {addressFields}
      <PriceBox q={q} />
      <p className="muted" style={{fontSize: 14}}>Free cancellation up to 48 hours before. Pilot: no card is charged in the app yet.</p></>,
      submit: async f => {
        const v = await run(() => api('trials', {method: 'POST', body: {chef_id: r.chef.id, tier: m.tier, grocery_mode: m.grocery_mode, date: picked.date, start_min: picked.start_min, reliability: !!f.reliability, address: f.address, access_notes: f.access_notes, request_key: key}}));
        closeModal(); await go(`/visit/${v.id}`, `Trial booked. ${first} will send a menu for you to approve.`);
      }});
  };
  const startPlan = () => {
    if (onGuest) return onGuest(r);
    track('booking_sheet_open', {chef_id: r.chef.id, kind: 'plan'});
    const key = uid();
    const others = m.results.filter((x: any) => x.chef.id !== r.chef.id);
    openModal({title: 'Start a weekly plan', submitLabel: 'Start plan', body: <>
      <p><strong>{r.chef.name}</strong> · {(TIERS as any)[m.tier].name} · {DAY_NAMES[weekday(picked.date)]}s at {clock(picked.start_min)}, starting {dateLabel(picked.date)}.</p>
      <PlanDates input={{chef_id: r.chef.id, tier: m.tier, grocery_mode: m.grocery_mode, first_date: picked.date, start_min: String(picked.start_min)}} />
      <Field label="Backup chef" hint={`We’ll ask this chef first if ${first} can’t make it and they’re available.`}><select name="backup_chef_id"><option value="">Choose the best available for me</option>
        {others.map((o: any) => <option key={o.chef.id} value={o.chef.id}>{o.chef.name}</option>)}</select></Field>
      {addressFields}
      <PriceBox q={q} perVisitNote="per visit" plan />
      <p className="muted" style={{fontSize: 14}}>We book your next 4 visits now and keep 4 ahead. Pause or end anytime; visits within 48 hours stay on so your chef is paid. Pilot: no card is charged in the app yet.</p></>,
      submit: async f => {
        await run(() => {
          if (f.dates_available !== f.cadence) throw new Error('Choose a time available for all four visits.');
          return api('plans', {method: 'POST', body: {chef_id: r.chef.id, tier: m.tier, grocery_mode: m.grocery_mode, first_date: picked.date, start_min: picked.start_min, cadence: f.cadence, backup_chef_id: f.backup_chef_id || null, reliability: !!f.reliability, address: f.address, access_notes: f.access_notes, request_key: key}});
        });
        closeModal(); await go('/', `Plan started with ${first}. Your next 4 visits are booked.`);
      }});
  };
  const verified = r.chef.dishes.filter((d: any) => d.times_cooked > 0);
  const tiles = [...verified, ...r.chef.dishes.filter((d: any) => !d.times_cooked)].slice(0, 3);
  return <article className={'card match' + (chosen ? ' match--picked' : '')}>
    <div className="photos" aria-hidden="true">{[0, 1, 2].map(i => <div key={i} className={tiles[i]?.photo ? 'has-photo' : ''}>{tiles[i] ? (tiles[i].photo
      ? <><img src={tiles[i].photo} alt="" loading="lazy" />{tiles[i].times_cooked > 0 && i === 0 && <span className="tile-verified">Cooked on {tiles[i].times_cooked} Tava {tiles[i].times_cooked === 1 ? 'visit' : 'visits'}</span>}<span className="photo-caption">{tiles[i].name}</span></>
      : <span>{tiles[i].times_cooked > 0 && i === 0 && <span className="tile-verified">Cooked on {tiles[i].times_cooked} Tava {tiles[i].times_cooked === 1 ? 'visit' : 'visits'}</span>}
      <UtensilsCrossed className="tc-icon" />{tiles[i].name}</span>) : <UtensilsCrossed className="tc-icon" />}</div>)}</div>
    <div className="match__body">
      <div className="match__head"><Avatar name={r.chef.name} photo={r.chef.photo} />
        <div className="match__who"><div className="row" style={{gap: 8}}><h2 className="tc-card__name">{r.chef.name}</h2>{chosen && <span className="tc-badge tc-badge--brand">The chef you picked</span>}</div>
          <p className="tc-card__meta">{money(r.chef.hourly_rate)}/hr · {hood(r.chef.home_neighborhood)} · <Stars rating={r.stats.rating} n={r.stats.reviews} /></p></div>
        <FitScore score={r.score} /></div>
      <TrustBadges chef={r.chef} stats={r.stats} />
      <ul className="tc-reasons">{r.reasons.slice(0, 3).map((x: string) => <li key={x}><Check className="tc-icon-sm" aria-hidden="true" />{x}</li>)}</ul>
      {r.review && <ReviewQuote r={r.review} compact />}
      {r.openings.length ? <>
        <div className="tc-slots" role="group" aria-label={`Openings with ${first}`}>{r.openings.map((o: any, j: number) =>
          <button key={o.date + o.start_min} type="button" className="tc-slot" aria-pressed={j === slot} onClick={() => setSlot(j)}>{dateLabel(o.date)}<small>{clock(o.start_min)}</small></button>)}</div>
        <PriceLine q={q} />
        <div className="match__actions"><Button kind="primary" onClick={bookTrial}>Book one trial</Button>{!onGuest && <Button onClick={startPlan}>Start weekly plan</Button>}</div>
        {PLAN_BACKUP_INCLUDED && <p className="plan-perk-note"><Check className="tc-icon-sm" aria-hidden="true" />We’ll look for a replacement if your chef calls out.</p>}
      </> : <p className="muted" style={{margin: 0}}>No openings at those times. Try more days or another time of day.</p>}
      <details className="more"><summary>Menu, price breakdown and more about {first}</summary>
        <p style={{margin: '0 0 12px'}}>{r.chef.bio}</p>
        {r.reasons.length > 3 && <ul className="tc-reasons" style={{marginBottom: 12}}>{r.reasons.slice(3).map((x: string) => <li key={x}><Check className="tc-icon-sm" aria-hidden="true" />{x}</li>)}</ul>}
        <div className="dish-chips">{r.chef.dishes.map((d: any) => <span key={d.id} className="dish-chip">{d.times_cooked > 0 && <Check className="tc-icon-sm" aria-label="cooked on Tava visits" />}{d.name}</span>)}</div>
        <table className="lines" style={{marginTop: 12}}><tbody>
          <tr><td>Chef labor ({(q.minutes / 60).toFixed(1)}h)</td><td>{money(q.labor)}</td></tr>
          <tr><td>Platform fee</td><td>{money(q.fee)}</td></tr>
          {q.groceryDeposit > 0 && <tr><td>Groceries <span className="muted">(estimate, billed at cost from receipts)</span></td><td>{money(q.groceryDeposit)}</td></tr>}
          <tr className="total"><td>Estimated total per visit</td><td>{money(q.labor + q.fee + q.groceryDeposit)}</td></tr>
          <tr><td>Replacement search</td><td>Included · subject to availability</td></tr></tbody></table>
        <Link prefetch={false} href={`/chef/${r.chef.id}`} style={{display: 'inline-block', marginTop: 8, fontWeight: 650}}>Full profile and dishes</Link>
      </details>
    </div>
  </article>;
}

// ---------- Playbook ----------
const KINDS: Record<string, [string, string]> = {favorite: ['Favorite', 'ok'], avoid: ['Avoid', 'danger'], note: ['Note', 'neutral']};
export function Playbook() {
  const {boot, run, refresh} = useApp();
  const h = boot.household;
  if (!h) return <Empty title="Tell us about your household first" action={<LinkButton href="/" kind="primary">Start</LinkButton>} />;
  return <>
    <div className="page-head"><div><h1 className="t-display">Playbook</h1><p>Every chef who cooks for you, including a backup, reads this before arriving.</p></div></div>
    <div className="cols">
      <Card><h2 className="section-title">What your chefs should know</h2>
        <form className="row" style={{alignItems: 'flex-end', marginBottom: 12}} onSubmit={async e => {
          e.preventDefault(); const form = e.currentTarget;
          if (await run(() => api('playbook', {method: 'POST', body: formData(form)}), 'Added to your playbook.').catch(() => null)) { form.reset(); await refresh(); }
        }}>
          <label style={{width: 130}}><span className="sr-only">Kind</span><select name="kind">{Object.entries(KINDS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label style={{flex: 1, minWidth: 180}}><span className="sr-only">Entry</span><input type="text" name="text" required maxLength={300} placeholder="Loves the miso salmon, double portions" /></label>
          <button className="tc-btn tc-btn--primary">Add</button>
        </form>
        {h.playbook.length ? <ul className="list">{h.playbook.map((p: any) => <li key={p.id} className="spread">
          <div><Pill tone={KINDS[p.kind][1]}>{KINDS[p.kind][0]}</Pill> {p.text}<div className="muted" style={{fontSize: 13}}>by {p.author_name}</div></div>
          <Button small kind="quiet" aria-label={`Remove ${p.text}`} onClick={async () => { await run(() => api('playbook/' + p.id, {method: 'DELETE'}), 'Removed.'); await refresh(); }}>Remove</Button></li>)}</ul>
          : <Empty title="Nothing yet">Add favorites, things to avoid and kitchen notes.</Empty>}
      </Card>
      <Card><h2 className="section-title">Allergies, address and details</h2><p className="muted">These live on their own page now.</p><LinkButton href="/details">Edit your details</LinkButton></Card>
    </div>
  </>;
}

// Allergies, address, people and preferences: settings, kept apart from the Playbook notes.
export function Details() {
  const {boot} = useApp();
  const h = boot.household;
  if (!h) return <Empty title="Tell us about your household first" action={<LinkButton href="/" kind="primary">Start</LinkButton>} />;
  return <>
    <div className="page-head"><div><h1 className="t-display">Your details</h1><p>Allergies, address, household size and what you like. Chefs see what they need before each visit.</p></div></div>
    <Card><HouseholdForm h={h} onSaved={() => {}} /></Card>
  </>;
}
