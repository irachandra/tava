'use client';
import Link from '../AppLink';
import {ChevronLeft, Phone, Star, TriangleAlert} from 'lucide-react';
import {BRAND, TIERS, CHECKLIST, DAY_NAMES, money, clock, allergenConflicts, weekday as weekdayOf} from '../../lib/domain.mjs';
import {api, dateLabel, dollarsToCents, firstName, formData, hood, longDate, timeOf, useApp, useLoad} from '../lib';
import {Allergen, AllergenAlert, Avatar, Button, Card, CoverStatus, Empty, Field, Loading, Pill, StatusPill, VisitSteps} from '../ui';

export function Visit({id}: {id: string}) {
  const app = useApp();
  const {boot, run, refresh, openModal, closeModal, go, toast} = app;
  const [v, error, reload] = useLoad(() => api('visits/' + id), [id]);
  if (error) return <Empty page title="Couldn't open this visit" action={<Link prefetch={false} className="tc-btn tc-btn--secondary" href="/">Go home</Link>}>{error}</Empty>;
  if (!v) return <Loading />;
  const a = v.access, h = v.household;
  const done = async (message: string) => { toast(message); await Promise.all([refresh(), reload()]); };
  const post = (path: string, body: any = {}) => run(() => api(`visits/${v.id}/${path}`, {method: 'POST', body: {version: v.version, ...body}}));
  const isChefSide = a === 'chef' || a === 'briefing' || a === 'offer';

  // ---- Actions ----
  const actions: React.ReactNode[] = [];
  if (a === 'household') {
    if (v.status === 'uncovered' && v.coverage === 'offered') actions.push(<CoverStatus key="c" tone="waiting" title="Finding your backup chef">
      {v.chef_id === null && v.original_chef_id ? 'Your chef can\'t make it. ' : ''}We’re checking which eligible chefs can help. We’ll let you know if someone accepts. No charge unless a chef is confirmed.</CoverStatus>);
    if (v.status === 'uncovered' && v.coverage === 'fallback_offered') actions.push(<CoverStatus key="f" tone="unfilled" title="We couldn't confirm a backup chef"
      action={<div className="row" style={{marginTop: 12}}>
        <Button kind="primary" onClick={async () => { await post('fallback', {choice: 'refund'}); await done('Refund issued.'); }}>Full refund</Button>
        <Button onClick={async () => { await post('fallback', {choice: 'keep_looking'}); await done('We\'ll keep looking and tell you the moment a chef accepts.'); }}>Keep looking</Button></div>}>
      We're sorry. Our team is still calling chefs directly. What would you like?</CoverStatus>);
    if (v.coverage === 'covered' && v.chef) actions.push(<CoverStatus key="ok" tone="confirmed" title={`${firstName(v.chef.name)} is cooking instead`}>Same price, and they have your playbook. They'll send a menu for you to approve.</CoverStatus>);
    if (v.status === 'menu_proposed') actions.push(<Card key="m" className="card--sunk"><h2 className="section-title">Approve this week's menu?</h2>
      <p className="muted">Every dish below was checked against your household's allergies.</p>
      <div className="row"><Button kind="primary" onClick={async () => { await post('menu-response', {approve: true}); await done('Menu approved.'); }}>Approve menu</Button>
        <Button onClick={() => openModal({title: 'Request menu changes', submitLabel: 'Send to chef', body: <Field label="What should change?"><textarea name="feedback" required maxLength={400} /></Field>,
          submit: async f => { await post('menu-response', {approve: false, feedback: f.feedback}); closeModal(); await done('Sent to your chef.'); }})}>Request changes</Button></div></Card>);
    if (v.grocery_overage_pending) actions.push(<CoverStatus key="g" tone="waiting" title="Approve extra grocery spend?"
      action={<div className="row" style={{marginTop: 12}}><Button kind="primary" onClick={async () => { await post('groceries', {approve: true}); await done('Approved.'); }}>Approve {money(v.grocery_overage_pending)}</Button>
        <Button onClick={async () => { await post('groceries', {approve: false}); await done('Disputed. Our team will review it.'); }}>Dispute</Button></div>}>
      Receipts came to {money(v.grocery_actual)}, which is {money(v.grocery_overage_pending)} over your {money(v.grocery_cap)} limit.</CoverStatus>);
    // After a trial the next step is the weekly plan, so it comes first, pre-set to the trial's day and time.
    if (v.status === 'completed' && v.chef && v.trial && !boot.plans?.some((p: any) => p.chef_id === v.chef_id && p.status === 'active')) actions.push(<Card key="again" className="card--keep"><h2 className="section-title">Keep {firstName(v.chef.name)} every week?</h2>
      <p className="muted">Same day and time as your trial: {DAY_NAMES[weekdayOf(v.date)]}s at {clock(v.start_min)}. You can change it before you confirm. If your chef calls out, we’ll look for a replacement based on availability.</p>
      <Link prefetch={false} className="tc-btn tc-btn--primary" href={`/match?chef=${v.chef.id}&tier=${v.tier}&day=${weekdayOf(v.date)}&at=${v.start_min}`}>Start a weekly plan with {firstName(v.chef.name)}</Link></Card>);
    if (v.status === 'completed' && !v.rating && v.chef) actions.push(<RateCard key="r" v={v} onDone={done} />);
    if (v.rating) actions.push(<Card key="rated" className="card--sunk"><p style={{margin: 0}}>You rated this visit {v.rating} out of 5.{v.review ? ` "${v.review}"` : ''}</p></Card>);
  }
  if (a === 'chef') {
    const go_ = v.grocery_mode === 'chef_shops' ? 'Start shopping' : 'Start cooking';
    const next = ({menu_proposed: v.hours_until <= 24 ? `${go_} with the menu you sent` : null, menu_approved: v.hours_until <= 24 ? go_ : null, shopping: 'Start cooking', cooking: 'Complete visit'} as any)[v.status];
    if (v.status === 'scheduled' || (v.status === 'menu_proposed' && v.menu_feedback)) actions.push(<Card key="pm" className="card--sunk"><h2 className="section-title">{v.menu_feedback ? 'The household asked for changes' : 'Send a menu'}</h2>
      <p className="muted">{v.menu_feedback || 'The household approves it before you shop. Dishes with their allergens are blocked.'}</p>
      <Button kind="primary" onClick={() => proposeMenu(app, v, reload)}>{v.menu.length ? 'Revise menu' : 'Propose menu'}</Button></Card>);
    if (v.status === 'menu_approved' && v.hours_until > 24) actions.push(<p key="w" className="muted">You can start shopping within 24 hours of the visit.</p>);
    const needsApproval = v.allergy_recheck || (v.status === 'menu_proposed' && (v.household.allergies.length || v.household.other_allergies));
    if (next) actions.push(<Button key="n" kind="primary" onClick={async () => {
      if (needsApproval) {
        openModal({title: 'Confirm menu approval', submitLabel: 'Record approval and continue', body: <>
          <p>Talk through the current menu and every listed allergy with the household. If they approved the menu by phone, text, or in person, record that here. If you’re still waiting, close this dialog and contact them before continuing.</p>
          <label className="check-line"><input name="confirmed" type="checkbox" required /> The household approved this menu and we discussed their allergies.</label></>,
          submit: async f => { await post('advance', {household_approved_offline: f.confirmed === 'on'}); closeModal(); await done('Approval recorded.'); }});
        return;
      }
      await post('advance'); await done('Updated.');
    }}>{needsApproval ? 'Confirm household approval' : next}</Button>);
    if (['shopping', 'cooking'].includes(v.status)) actions.push(<Card key="cl" as="form" onSubmit={async (e: any) => {
      e.preventDefault(); await post('checklist', {items: formData(e.currentTarget)}); await done('Checklist saved.'); }}>
      <h2 className="section-title">Before you leave</h2>
      {CHECKLIST.map((c: any) => <label key={c.id} className="check-line"><input type="checkbox" name={c.id} defaultChecked={!!v.checklist[c.id]} /> {c.label}</label>)}
      <button className="tc-btn tc-btn--secondary tc-btn--sm" style={{marginTop: 8}}>Save checklist</button></Card>);
  }
  if (a === 'briefing') actions.push(<CoverStatus key="b" tone="confirmed" title="You're the backup for this visit">Read the playbook so you're ready. If the main chef can't make it, you'll get a request to accept.</CoverStatus>);
  if (a === 'offer') actions.push(<CoverStatus key="o" tone="waiting" title="Can you cover this visit?"
    action={<div className="row" style={{marginTop: 12}}>
      <Button kind="primary" onClick={async () => { const r = await run(() => api(`visits/${v.id}/offer`, {method: 'POST', body: {accept: true}})); if (r.accepted) await done('You\'re covering this visit. Send a menu next.'); }}>Accept</Button>
      <Button onClick={async () => { await run(() => api(`visits/${v.id}/offer`, {method: 'POST', body: {accept: false}})); await go('/', 'Thanks for letting us know.'); }}>I can't</Button></div>}>
    Answer by {timeOf(v.my_offer.expires_at)}. The household's price stays the same; you're paid your own rate.</CoverStatus>);
  if (a === 'history') actions.push(<Card key="h" className="card--sunk"><p style={{margin: 0}}>You're no longer on this visit, so household details are hidden.</p></Card>);
  if (a === 'ops' && ['uncovered', 'scheduled', 'menu_proposed', 'menu_approved'].includes(v.status)) actions.push(<Button key="as" kind="primary" onClick={() => assignChef(app, v.id, reload)}>Assign a chef</Button>);
  if (a === 'ops' && v.offers.length) actions.push(<Card key="offers"><h2 className="section-title">Cover requests</h2><ul className="list list--flush">{v.offers.map((o: any) =>
    <li key={o.id} className="spread"><span><strong>{o.chef_name}</strong> <span className="muted">· {o.rung}</span></span><Pill tone={o.status === 'accepted' ? 'ok' : o.status === 'offered' ? 'waiting' : 'neutral'}>{o.status}</Pill></li>)}</ul></Card>);

  // ---- Sections ----
  const menu = <Card><h2 className="section-title">Menu</h2>
    {v.menu.length ? <ul className="list list--flush">{v.menu.map((m: any) => <li key={m.id}><strong>{m.name}</strong> <span className="muted">· {m.cuisine}</span>
      {m.allergens.length > 0 && <div className="row" style={{marginTop: 6}}><span className="muted" style={{fontSize: 13}}>Contains</span>{m.allergens.map((x: string) => <Allergen key={x} name={x} />)}</div>}</li>)}</ul>
      : <p className="muted">No menu yet. {a === 'household' ? 'Your chef sends one for you to approve before shopping.' : ''}</p>}
    {v.menu_note && <p className="muted" style={{marginTop: 8}}>Chef's note: {v.menu_note}</p>}
    {a === 'chef' && v.menu.length > 0 && ['menu_proposed', 'menu_approved'].includes(v.status) && !v.menu_feedback && <Button small style={{marginTop: 12}} onClick={() => proposeMenu(app, v, reload)}>Revise menu</Button>}
  </Card>;
  // One name per charge, the same as the booking sheet; a total the household can compare with what they booked.
  const shops = v.grocery_mode === 'chef_shops';
  const settled = v.grocery_true_up != null;
  const groceries = shops ? (settled ? v.grocery_actual : v.grocery_deposit) : 0;
  const total = v.labor + v.fee + (v.reliability_fee || 0) + groceries;
  const moneyCard = <Card><h2 className="section-title">{a === 'chef' ? 'Your pay' : 'Money'}</h2>
    {a === 'chef' ? <><table className="lines"><tbody>
      <tr className="total"><td>You earn</td><td>{money(v.status === 'cancelled' ? v.cancel_labor : v.labor)}</td></tr>
      {shops && <tr><td>Groceries paid back to you</td><td>{v.receipts.length ? `${money(v.grocery_actual)} (your receipts)` : `up to ${money(v.grocery_cap || v.grocery_deposit)} with receipts`}</td></tr>}
    </tbody></table><p className="muted" style={{fontSize: 13, margin: '8px 0 0'}}>Tava's fee is paid by the household on top of your rate.</p></>
    : <table className="lines"><tbody>
      <tr><td>Chef</td><td>{money(v.labor)}</td></tr><tr><td>Platform fee</td><td>{money(v.fee)}</td></tr>
      {v.reliability_fee > 0 && <tr><td>Backup add-on (previously booked)</td><td>{money(v.reliability_fee)}</td></tr>}
      {shops ? <tr><td>{settled ? 'Groceries (from receipts)' : v.receipts.length ? 'Groceries (receipts so far)' : 'Groceries (estimate, billed at cost)'}</td><td>{money(settled || !v.receipts.length ? groceries : v.grocery_actual)}</td></tr>
        : <tr><td>Groceries</td><td>You provide them</td></tr>}
      {v.status !== 'cancelled' && <tr className="total"><td>{settled ? 'Final total' : 'Total booked'}</td><td>{money(total)}</td></tr>}
      {settled && v.grocery_true_up !== 0 && <tr><td>{v.grocery_true_up > 0 ? 'Grocery balance due' : 'Grocery refund'}</td><td>{money(Math.abs(v.grocery_true_up))}</td></tr>}
      {v.status === 'cancelled' && <tr className="total"><td>Cancellation charge</td><td>{money(v.cancel_labor)}</td></tr>}
    </tbody></table>}
    {v.receipts.length > 0 && <ul className="list" style={{marginTop: 8}}>{v.receipts.map((r: any) => <li key={r.id} className="spread"><span>{r.store}</span><span>{money(r.amount)}</span></li>)}</ul>}
    {a === 'chef' && v.grocery_mode === 'chef_shops' && ['shopping', 'cooking', 'completed'].includes(v.status) && <form className="row" style={{alignItems: 'flex-end', marginTop: 12}} onSubmit={async e => {
      e.preventDefault(); const f = formData(e.currentTarget);
      await run(() => api(`visits/${v.id}/receipts`, {method: 'POST', body: {store: f.store, amount: dollarsToCents(f.amount)}})); await done('Receipt added.'); }}>
      <label style={{flex: 1, minWidth: 140}}><span className="field__label">Store</span><input type="text" name="store" required maxLength={80} /></label>
      <label style={{width: 120}}><span className="field__label">Amount, $</span><input type="number" name="amount" step="0.01" min="0.01" required inputMode="decimal" /></label>
      <button className="tc-btn tc-btn--secondary">Add receipt</button></form>}
    {a === 'household' && v.cancellation && !['shopping', 'cooking'].includes(v.status) && <div style={{marginTop: 16, borderTop: '1px solid var(--line)', paddingTop: 12}}>
      <p className="muted" style={{fontSize: 14, margin: '0 0 8px'}}>{v.cancellation.policy} {v.cancellation.labor ? `Cancelling now costs ${money(v.cancellation.labor)}.` : 'Cancelling now is free.'}</p>
      <Button small kind="quiet" onClick={() => openModal({title: 'Cancel this visit?', danger: true, submitLabel: 'Cancel visit', cancelLabel: 'Keep visit', body: <>
        <p>{v.cancellation.policy}</p><p>Charge: <strong>{money(v.cancellation.labor)}</strong>. Groceries are refunded unless already bought.</p>
        <Field label="Reason (optional)"><input type="text" name="reason" maxLength={200} /></Field></>,
        submit: async f => { await post('cancel', {reason: f.reason}); closeModal(); await done('Visit cancelled.'); }})}>Cancel visit</Button></div>}
  </Card>;
  const chefCard = v.chef && <Card><div className="row" style={{gap: 12}}><Avatar name={v.chef.name} size={48} ring={false} />
    <div><strong>{v.chef.name}</strong><div className="muted" style={{fontSize: 14}}>{v.chef_id !== v.original_chef_id ? 'Covering chef' : a === 'household' ? 'Your chef' : 'Assigned chef'}{v.backup && v.backup_chef_id !== v.chef_id ? ` · backup: ${v.backup.name}` : ''}</div></div></div></Card>;
  const conflicts = allergenConflicts(v.menu, h.allergies);
  const brief = <Card><h2 className="section-title">{isChefSide ? 'Household brief' : 'What your chef sees'}</h2>
    {conflicts.length > 0 && <AllergenAlert title="Menu conflicts with an allergy">{conflicts.map((c: any) => `${c.dish} contains ${c.allergen}`).join('. ')}.</AllergenAlert>}
    <div className="field__label" style={{marginTop: 4}}>Allergies</div>
    <div className="row" style={{margin: '6px 0 12px'}}>{h.allergies.length ? h.allergies.map((x: string) => <Allergen key={x} name={x} state={conflicts.some((c: any) => c.allergen === x) ? 'conflict' : undefined} />) : !h.other_allergies && <span className="muted">None listed</span>}</div>
    {h.other_allergies && <AllergenAlert title="Other allergies">{h.other_allergies}. {isChefSide ? 'Not covered by the automatic check: read every dish yourself. You confirm this when you send the menu.' : 'Your chef confirms their menu avoids these before sending it.'}</AllergenAlert>}
    {h.goals?.length > 0 && <><div className="field__label">Goals</div><div className="row" style={{margin: '6px 0 12px'}}>{h.goals.map((x: string) => <Allergen key={x} name={x} />)}</div></>}
    {h.diets.length > 0 && <><div className="field__label">Diets</div><div className="row" style={{margin: '6px 0 12px'}}>{h.diets.map((x: string) => <Allergen key={x} name={x} />)}</div></>}
    {h.dislikes && <p><strong>Dislikes:</strong> {h.dislikes}</p>}
    {h.kitchen_notes && <p><strong>Kitchen:</strong> {h.kitchen_notes}</p>}
    {h.access_notes && <p><strong>Access:</strong> {h.access_notes}</p>}
    {h.address && <p><strong>Address:</strong> {h.address}</p>}
    <div className="field__label" style={{marginTop: 8}}>Playbook</div>
    {v.playbook.length ? <ul className="list">{v.playbook.map((p: any) => <li key={p.id}><Pill tone={p.kind === 'avoid' ? 'danger' : p.kind === 'favorite' ? 'ok' : 'neutral'}>{({favorite: 'Favorite', avoid: 'Avoid', note: 'Note'} as any)[p.kind]}</Pill> {p.text}</li>)}</ul> : <p className="muted">Empty</p>}
    {(a === 'chef' || a === 'briefing') && <form className="row" style={{marginTop: 8}} onSubmit={async e => {
      e.preventDefault(); const form = e.currentTarget;
      await run(() => api('playbook', {method: 'POST', body: {kind: 'note', text: formData(form).text, household_id: h.id}})); form.reset(); await done('Note added.'); }}>
      <label style={{flex: 1, minWidth: 180}}><span className="sr-only">Kitchen note for future chefs</span><input type="text" name="text" required maxLength={300} placeholder="Add a note for future chefs" /></label>
      <button className="tc-btn tc-btn--secondary tc-btn--sm">Add note</button></form>}
  </Card>;
  const issues = v.issues.length > 0 && <Card><h2 className="section-title">Issues</h2><ul className="list list--flush">{v.issues.map((i: any) =>
    <li key={i.id}><Pill tone={i.status === 'open' ? 'danger' : 'ok'}>{i.kind} · {i.status}</Pill> {i.summary}{i.resolution && <div className="muted">Resolution: {i.resolution}</div>}</li>)}</ul></Card>;
  const openReport = (kind: string) => openModal({title: kind === 'allergy' ? 'Allergy or safety problem' : 'Report an issue', submitLabel: kind === 'allergy' ? 'Send to our team now' : 'Report', body: <>
    {kind === 'allergy' && <p><strong>If someone is having a severe allergic reaction, call 911 first.</strong></p>}
    <Field label="What kind?"><select name="kind" defaultValue={kind}><option value="quality">Food or service quality</option><option value="allergy">Allergy or safety concern (urgent)</option><option value="other">Something else</option></select></Field>
    <Field label="What happened?"><textarea name="summary" required maxLength={500} /></Field></>,
    submit: async f => { await run(() => api(`visits/${v.id}/issues`, {method: 'POST', body: f})); closeModal(); await done('Reported. Our team will follow up.'); }});
  const report = (a === 'household' || a === 'chef') && <Button small kind="quiet" onClick={() => openReport('quality')}>Report an issue</Button>;
  // Always visible, not buried in a dropdown: the allergy promise needs an obvious way to raise a problem.
  const safety = (a === 'household' || a === 'chef') && !['cancelled'].includes(v.status) && <Card className="safety-card"><div className="row" style={{alignItems: 'flex-start', gap: 12}}>
    <TriangleAlert className="tc-icon" aria-hidden="true" /><div style={{flex: 1}}><h2 className="section-title" style={{margin: 0}}>Allergy or safety problem?</h2>
      <p className="muted" style={{margin: '4px 0 12px'}}>In an emergency, call 911 first. Then tell us right away.</p>
      <div className="row"><Button kind="allergy" small onClick={() => openReport('allergy')}>Report it now</Button>
        {BRAND.supportPhone && <a className="tc-btn tc-btn--secondary tc-btn--sm" href={`tel:${BRAND.supportPhone}`}><Phone className="tc-icon-sm" aria-hidden="true" />Call {BRAND.name}</a>}</div></div></div></Card>;
  const callOut = a === 'chef' && ['scheduled', 'menu_proposed', 'menu_approved'].includes(v.status) && <Card className="card--sunk"><h2 className="section-title">Can't make it?</h2>
    <p className="muted">Calling out sends this visit to your backup right away, then standby chefs. It counts against your reliability.</p>
    <Button small kind="danger" onClick={() => openModal({title: 'Call out of this visit', danger: true, submitLabel: 'Call out', body: <>
      <p>The household and the backup are told right away.</p><Field label="Reason"><input type="text" name="reason" required maxLength={200} placeholder="Sick" /></Field></>,
      submit: async f => { const r = await post('call-out', {reason: f.reason}); closeModal(); await go('/', r.result.searching ? 'Thanks for the notice. We\'re asking backup chefs now.' : 'No backup is free. The household and our team have been told.'); }})}>Call out</Button></Card>;

  return <>
    <Link prefetch={false} href="/" className="back"><ChevronLeft className="tc-icon-sm" aria-hidden="true" />Back</Link>
    <div className="page-head"><div><h1 className="t-display">{longDate(v.date)}</h1>
      <p>{clock(v.start_min)} · {(TIERS as any)[v.tier].name}{v.trial ? ' (trial)' : ''} · {h.name} · {hood(h.neighborhood)} · {v.people} people · {Math.round(v.minutes / 60)}h</p></div>
      <StatusPill status={v.status} /></div>
    <div style={{marginBottom: 20}}><VisitSteps status={v.status} /></div>
    <div className="cols">
      <div className="stack">{actions}{menu}{moneyCard}{issues}{callOut}{safety}{report && <div>{report}</div>}</div>
      <div className="stack">{chefCard}{brief}
        <Card><h2 className="section-title">Activity</h2><ul className="timeline">{v.events.map((e: any) => <li key={e.id}><strong>{e.actor_name}</strong> {e.message}<div className="muted" style={{fontSize: 13}}>{dateLabel(e.created_at.slice(0, 10))}, {timeOf(e.created_at)}</div></li>)}</ul></Card>
      </div>
    </div>
  </>;
}

function RateCard({v, onDone}: {v: any, onDone: (m: string) => Promise<void>}) {
  const {run} = useApp();
  return <Card as="form" onSubmit={async (e: any) => {
    e.preventDefault(); const f = formData(e.currentTarget);
    await run(() => api(`visits/${v.id}/rate`, {method: 'POST', body: {rating: Number(f.rating), review: f.review, review_public: !!f.review_public, share_consent: !!f.share_consent, version: v.version}}));
    await onDone('Thanks for rating.');
  }}><h2 className="section-title">How was {firstName(v.chef.name)}'s cooking?</h2>
    <div className="tc-slots" role="radiogroup" aria-label="Rating">{[5, 4, 3, 2, 1].map(n => <label key={n} className="check-chip"><input type="radio" name="rating" value={n} defaultChecked={n === 5} />
      <span><Star className="tc-icon-sm" aria-hidden="true" fill="currentColor" style={{marginRight: 4}} />{n}</span></label>)}</div>
    <Field label="Review (optional)"><textarea name="review" maxLength={500} placeholder="What did you love? What would you change?" /></Field>
    <label className="check-line"><input type="checkbox" name="review_public" defaultChecked /> Show my review on {firstName(v.chef.name)}'s profile. We show only your neighborhood and the month, never your name.</label>
    <label className="check-line"><input type="checkbox" name="share_consent" /> Let {firstName(v.chef.name)} show these dishes on their profile. No names, faces or photos of your home.</label>
    <button className="tc-btn tc-btn--primary" style={{marginTop: 8}}>Submit rating</button></Card>;
}

async function proposeMenu(app: any, v0: any, reload: () => void) {
  const {run, openModal, closeModal, toast, refresh} = app;
  const v = await run(() => api('visits/' + v0.id));
  const chosen = new Set(v.menu.map((m: any) => m.id));
  openModal({title: 'Propose a menu', wide: true, submitLabel: 'Send menu', body: <>
    {v.household.other_allergies && <AllergenAlert title="Other allergies">{v.household.other_allergies}. The automatic check can't see these: read each dish yourself.</AllergenAlert>}
    <p className="muted">Dishes containing {v.household.allergies.join(', ') || 'a household allergen'} are blocked.{v.household.diets.length ? ` Diets: ${v.household.diets.join(', ')}.` : ''}</p>
    {v.menu_feedback && <p><strong>Household asked:</strong> {v.menu_feedback}</p>}
    <div>{v.chef_dishes.map((d: any) => {
      const bad = allergenConflicts([d], v.household.allergies), gap = v.household.diets.filter((x: string) => !d.tags.includes(x));
      return <label key={d.id} className={'dish-pick' + (bad.length ? ' blocked' : '')}><input type="checkbox" name="dish_ids" value={d.id} disabled={bad.length > 0} defaultChecked={!bad.length && chosen.has(d.id)} />
        <div><strong>{d.name}</strong><span className="muted" style={{fontSize: 13}}>{d.cuisine}{d.allergens.length ? ` · contains ${d.allergens.join(', ')}` : ''}</span>
          {bad.length > 0 ? <span className="allergy-text">Blocked: contains {bad.map((b: any) => b.allergen).join(', ')}</span> : gap.length > 0 && <span className="wait-text">Not tagged {gap.join(', ')}</span>}</div></label>;
    })}<input type="checkbox" name="dish_ids" value="" hidden readOnly /></div>
    {v.household.other_allergies && <label className="check-row ack-row"><input type="checkbox" name="ack_other_allergies" required />
      <span>I've checked: none of these dishes contain <strong>{v.household.other_allergies}</strong>.</span></label>}
    <Field label="Note to the household"><textarea name="note" maxLength={400} placeholder="Swapped in a lighter soup this week" /></Field></>,
    submit: async (f: any) => {
      const r = await run(() => api(`visits/${v.id}/menu`, {method: 'POST', body: {dish_ids: (f.dish_ids || []).filter(Boolean), note: f.note, version: v.version, ack_other_allergies: !!f.ack_other_allergies}}));
      closeModal(); toast(r.warnings.length ? `Menu sent. Note: ${r.warnings.join(', ')} not tagged for every household diet.` : 'Menu sent for approval.');
      await refresh(); reload();
    }});
}

export async function assignChef(app: any, visitId: string, reload: () => void) {
  const {run, openModal, closeModal, toast, refresh} = app;
  const list = await run(() => api(`ops/visits/${visitId}/eligible`));
  const firstFree = list.findIndex((c: any) => c.free);
  openModal({title: 'Assign a chef', submitLabel: 'Assign', body: list.length ? <>
    <p className="muted">Eligible for this household's area, service, allergies and diet. Assigning skips the accept step, so call the chef first.</p>
    <div className="choice-cards" style={{gridTemplateColumns: '1fr'}}>{list.map((c: any, i: number) => <label key={c.id} className="choice">
      <input type="radio" name="chef_id" value={c.id} defaultChecked={i === firstFree} disabled={!c.free} />
      <div><strong>{c.name}</strong><span>{c.free ? (c.standby ? 'On standby' : 'Free then') : 'Not free then'} · match score {c.score}</span></div></label>)}</div></> : <p>No eligible chefs.</p>,
    submit: async (f: any) => { await run(() => api(`ops/visits/${visitId}/assign`, {method: 'POST', body: f})); closeModal(); toast('Chef assigned.'); await refresh(); reload(); }});
}
