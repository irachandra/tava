'use client';
import Link from '../AppLink';
import {TIERS, money, clock} from '../../lib/domain.mjs';
import {api, dateLabel, formData, hood, plural, useApp, useLoad} from '../lib';
import {Button, Card, Empty, Field, Loading, Pill, StatusPill} from '../ui';
import {assignChef} from './Visit';

const pct = (x: number | null) => x == null ? '—' : Math.round(x * 100) + '%';

export function OpsHome() {
  const app = useApp();
  const {run, openModal, closeModal, toast} = app;
  const [o, error, reload] = useLoad(() => api('ops'), []);
  if (error) return <Empty title="Couldn't load operations">{error}</Empty>;
  if (!o) return <Loading />;
  const m = o.metrics;
  const vet = (c: any) => {
    const pending = Object.keys(c.pending_changes || {}).length > 0;
    openModal({title: `Review ${c.name}`, body: <>
      <p>{c.bio}</p><p className="muted">{plural(c.dish_count, 'dish', 'dishes')} · {c.tiers.map((t: string) => (TIERS as any)[t].name).join(', ')}</p>
      <Field label="Background check"><select name="background_check" defaultValue={c.background_check}>{['pending', 'clear', 'failed'].map(x => <option key={x}>{x}</option>)}</select></Field>
      <label className="check-line"><input type="checkbox" name="tasting_passed" defaultChecked={!!c.tasting_passed} /> Tasting passed</label>
      <label className="check-line"><input type="checkbox" name="food_handler" defaultChecked={!!c.food_handler} /> Food handler card on file</label>
      <Field label="Status"><select name="status" defaultValue={c.status}>{['pending', 'active', 'paused'].map(x => <option key={x}>{x}</option>)}</select></Field>
      {pending && <fieldset className="card card--sunk"><legend>Requested additions</legend>
        <p>{Object.entries(c.pending_changes).map(([k, v]: any) => `${k.replace('_', ' ')}: ${v.join(', ')}`).join('; ')}</p>
        <p className="muted">Allergy training should be backed by a certificate or a supervised tasting.</p>
        <div className="checks" style={{marginTop: 8}}>{[['', 'Decide later'], ['approve', 'Approve'], ['reject', 'Reject']].map(([v, l]) =>
          <label key={v} className="check-chip"><input type="radio" name="changes" value={v} defaultChecked={!v} /><span>{l}</span></label>)}</div></fieldset>}</>,
      submit: async f => {
        await run(() => api(`ops/chefs/${c.id}`, {method: 'POST', body: {...f, tasting_passed: !!f.tasting_passed, food_handler: !!f.food_handler, approve_changes: f.changes === 'approve', reject_changes: f.changes === 'reject'}}));
        closeModal(); toast('Chef updated.'); reload();
      }});
  };
  const resolve = (i: any) => openModal({title: 'Resolve issue', submitLabel: 'Resolve', body: <>
    <p className="muted">{i.summary}</p><Field label="What was done?" hint="The household sees this."><textarea name="resolution" required maxLength={400} /></Field></>,
    submit: async f => { await run(() => api(`ops/issues/${i.id}/resolve`, {method: 'POST', body: {resolution: f.resolution, version: i.version}})); closeModal(); toast('Resolved.'); reload(); }});
  return <>
    <div className="page-head"><div><h1 className="t-display">Operations</h1><p>Backups, vetting and anything that needs a person.</p></div>
      <Button onClick={async () => { const r = await run(() => api('ops/scheduler', {method: 'POST', body: {}})); toast(`Scheduler created ${plural(r.created, 'visit')}.`); reload(); }}>Run scheduler now</Button></div>
    <div className="metrics">
      <div className="metric"><strong>{m.active_plans}</strong><span>Active plans</span></div>
      <div className="metric"><strong>{pct(m.backup_fill_rate)}</strong><span>Backup fill rate ({m.covered}/{m.coverage_events})</span></div>
      <div className="metric"><strong>{pct(m.week8_retention)}</strong><span>Week-8 retention ({m.week8_retained}/{m.week8_cohort})</span></div>
      <div className="metric"><strong>{m.open_offers}</strong><span>Cover requests out · {m.fallbacks} unfilled</span></div>
      <div className="metric"><strong>{m.call_outs}</strong><span>Chef call-outs</span></div>
      <div className="metric"><strong>{m.completed_visits}</strong><span>Completed visits</span></div>
      <div className="metric"><strong>{money(m.platform_revenue)}</strong><span>Net fees of {money(m.gross_booking_value)} · {money(m.absorbed)} absorbed</span></div>
      <div className="metric"><strong>{m.avg_rating ? m.avg_rating.toFixed(1) : '—'}</strong><span>Average rating</span></div>
    </div>
    {o.funnel && <Card style={{marginTop: 16}}><h2 className="section-title">Pilot funnel, last {o.funnel.days} days</h2>
      <p className="muted" style={{marginTop: -4}}>The first four steps count browsers that sent page events. The rest count real records, which include people who skipped earlier steps (for example, signing up straight from the sign-in page). So a step can be higher than the one before it; those show “—”. Small numbers swing a lot, so read the counts first.</p>
      <div className="table-wrap"><table className="data funnel"><thead><tr><th>Step</th><th>Count</th><th>From the step before</th></tr></thead><tbody>
        {o.funnel.steps.map((st: any, i: number) => { const prev = i ? o.funnel.steps[i - 1].n : null;
          return <tr key={st.label}><td>{st.label}</td><td>{st.n}</td><td>{prev && st.n <= prev ? `${Math.round(100 * st.n / prev)}%` : '—'}</td></tr>; })}
      </tbody></table></div></Card>}
    <div className="cols cols--even" style={{marginTop: 16}}>
      <Card><h2 className="section-title">Visits without a chef</h2>{o.uncovered.length ? <ul className="list list--flush">{o.uncovered.map((v: any) => <li key={v.id} className="spread">
        <div><strong>{v.household_name}</strong> · {dateLabel(v.date)} {clock(v.start_min)}
          <div className={v.coverage === 'offered' ? 'wait-text' : 'danger-text'}>{(TIERS as any)[v.tier].name} · {v.coverage === 'offered' ? `${plural(v.open_offers, 'request')} out` : 'nobody accepted'}</div></div>
        <div className="row"><Link prefetch={false} className="tc-btn tc-btn--quiet tc-btn--sm" href={`/visit/${v.id}`}>Open</Link><Button small kind="primary" onClick={() => assignChef(app, v.id, reload)}>Assign</Button></div></li>)}</ul>
        : <p className="muted">Every visit has a chef.</p>}</Card>
      <Card><h2 className="section-title">Open issues</h2>{o.issues.length ? <ul className="list list--flush">{o.issues.map((i: any) => <li key={i.id}>
        <div className="spread"><div><Pill tone={['urgent', 'high'].includes(i.priority) ? 'danger' : 'waiting'}>{i.priority} · {i.kind}</Pill> <strong>{i.household_name}</strong> · {dateLabel(i.date)}</div>
          <div className="row"><Link prefetch={false} className="tc-btn tc-btn--quiet tc-btn--sm" href={`/visit/${i.visit_id}`}>Visit</Link><Button small onClick={() => resolve(i)}>Resolve</Button></div></div>
        <p style={{margin: '6px 0 0', fontSize: 14}}>{i.summary}</p></li>)}</ul> : <p className="muted">No open issues.</p>}</Card>
    </div>
    <Card style={{marginTop: 16}}><h2 className="section-title">Chef roster and vetting</h2><div className="table-wrap"><table className="data"><thead><tr>
      <th>Chef</th><th>Status</th><th>Background</th><th>Tasting</th><th>Food handler</th><th>Dishes</th><th>Visits / call-outs</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>
      {o.chefs.map((c: any) => { const pending = Object.keys(c.pending_changes || {}).length > 0; return <tr key={c.id}>
        <td><strong>{c.name}</strong><div className="muted">{c.neighborhoods.map(hood).join(', ')}</div></td>
        <td><Pill tone={c.status === 'active' ? 'ok' : c.status === 'pending' ? 'waiting' : 'neutral'}>{c.status}</Pill></td>
        <td>{c.background_check}</td><td>{c.tasting_passed ? 'Passed' : '—'}</td><td>{c.food_handler ? 'On file' : '—'}</td><td>{c.dish_count}</td><td>{c.stats.completed} / {c.stats.cancelled}</td>
        <td><Button small kind={pending ? 'primary' : 'secondary'} onClick={() => vet(c)}>{pending ? 'Review changes' : 'Review'}</Button></td></tr>; })}
    </tbody></table></div></Card>
    <div className="cols cols--even" style={{marginTop: 16}}>
      <Card><h2 className="section-title">Today</h2>{o.today.length ? <ul className="list list--flush">{o.today.map((v: any) => <li key={v.id} className="spread">
        <span>{clock(v.start_min)} · <strong>{v.household_name}</strong> · {v.chef_name || 'no chef'}</span><StatusPill status={v.status} /></li>)}</ul> : <p className="muted">No visits today.</p>}</Card>
      <Card><h2 className="section-title">Standby, next 14 days</h2>{o.standby.length ? <ul className="list list--flush">{o.standby.slice(0, 12).map((s: any) =>
        <li key={s.id || s.date + s.chef_name + s.start_min}>{dateLabel(s.date)} {clock(s.start_min)}–{clock(s.end_min)} · <strong>{s.chef_name}</strong></li>)}</ul>
        : <p className="danger-text">No standby blocks. Fill rate will suffer.</p>}
        <div className="field__label" style={{marginTop: 16}}>Waitlist demand</div>
        <div className="row" style={{marginTop: 6}}>{o.waitlist.length ? o.waitlist.map((w: any) => <Pill key={w.neighborhood}>{hood(w.neighborhood)}: {w.n}</Pill>) : <span className="muted">None</span>}</div></Card>
    </div>
  </>;
}
