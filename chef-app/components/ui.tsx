'use client';
// Design-system components (classes from app/styles/components.css) plus small layout helpers.
import Link from './AppLink';
import {useEffect, useState} from 'react';
import {BadgeCheck, ChefHat, Check, Hourglass, Leaf, Repeat2, ShieldCheck, Star, TriangleAlert, UserRoundCheck, UtensilsCrossed} from 'lucide-react';
import {fitScore, fitBand, money, clock, TIERS, FIT_LABEL, visitPrice, PLAN_BACKUP_INCLUDED, RELIABILITY_FEE} from '../lib/domain.mjs';
import {initials, dateLabel, hood, uploadPhoto} from './lib';

export const Icon = {ShieldCheck, BadgeCheck, Leaf, Repeat2, UserRoundCheck, Hourglass, TriangleAlert, Check, UtensilsCrossed, Star};

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {kind?: 'primary' | 'secondary' | 'quiet' | 'danger' | 'allergy', small?: boolean};
export const Button = ({kind = 'secondary', small, className = '', ...p}: BtnProps) =>
  <button type="button" className={`tc-btn tc-btn--${kind}${small ? ' tc-btn--sm' : ''} ${className}`} {...p} />;
export const LinkButton = ({href, kind = 'secondary', small, children}: {href: string, kind?: string, small?: boolean, children: React.ReactNode}) =>
  <Link prefetch={false} href={href} className={`tc-btn tc-btn--${kind}${small ? ' tc-btn--sm' : ''}`}>{children}</Link>;

// Every status carries a word and a color; never color alone.
const STATUS: Record<string, [string, string]> = {
  scheduled: ['Scheduled', 'neutral'], menu_proposed: ['Menu to approve', 'waiting'], menu_approved: ['Menu approved', 'ok'],
  shopping: ['Shopping', 'brand'], cooking: ['Cooking', 'brand'], completed: ['Completed', 'ok'], cancelled: ['Cancelled', 'neutral'], uncovered: ['Needs a chef', 'danger'],
};
export const Pill = ({tone = 'neutral', children}: {tone?: string, children: React.ReactNode}) => <span className={`pill pill--${tone}`}>{children}</span>;
export const StatusPill = ({status}: {status: string}) => <Pill tone={STATUS[status]?.[1]}>{STATUS[status]?.[0] || status}</Pill>;

// A chef's photo when they've added one, otherwise their initials. Decorative: the name is always written next to it.
export const Avatar = ({name, size = 52, ring = true, photo}: {name: string, size?: number, ring?: boolean, photo?: string}) =>
  <span className="tc-avatar" aria-hidden="true" style={{width: size, height: size, fontSize: size / 2.9, marginTop: 0, boxShadow: ring ? undefined : 'none', overflow: 'hidden'}}>
    {photo ? <img src={photo} alt="" width={size} height={size} loading="lazy" style={{width: '100%', height: '100%', objectFit: 'cover'}} /> : initials(name)}</span>;

// Pick a photo, resize it in the browser, upload it, then hand back its URL. Shows progress and errors in place.
export function PhotoPicker({label, current, onUploaded, shape = 'square', name}: {label: string, current?: string, onUploaded: (url: string) => Promise<any>, shape?: 'square' | 'round', name?: string}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <div className={'photo-picker photo-picker--' + shape}>
    <div className="photo-picker__preview">{current ? <img src={current} alt="" /> : <span className="muted">No photo yet</span>}</div>
    <div>
      <label className="tc-btn tc-btn--secondary tc-btn--sm photo-picker__btn">
        <input type="file" accept="image/jpeg,image/png,image/webp,image/heic" className="sr-only" aria-label={name ? `${current ? 'Change' : 'Add'} photo of ${name}` : undefined} disabled={busy} onChange={async e => {
          const file = e.target.files?.[0]; e.target.value = '';
          if (!file) return;
          setBusy(true); setError('');
          try { await onUploaded(await uploadPhoto(file)); } catch (err: any) { setError(err.message || 'Upload failed.'); } finally { setBusy(false); }
        }} />{busy ? 'Uploading…' : current ? `Change ${label}` : `Add ${label}`}</label>
      {error && <p className="danger-text" role="alert" style={{margin: '6px 0 0', fontSize: 14}}>{error}</p>}
    </div>
  </div>;
}

// One review, attributed by neighborhood and month only (households chose to show it).
export function ReviewQuote({r, compact = false}: {r: any, compact?: boolean}) {
  if (!r) return null;
  const month = new Date(r.month + '-15T12:00:00').toLocaleDateString('en-US', {month: 'short', year: 'numeric'});
  return <figure className={'review-quote' + (compact ? ' review-quote--compact' : '')}>
    <blockquote>“{compact && r.text.length > 110 ? r.text.slice(0, 107).trimEnd() + '…' : r.text}”</blockquote>
    <figcaption><Star className="tc-icon-sm" aria-hidden="true" fill="currentColor" /> {r.rating}/5 · Verified client{r.neighborhood ? `, ${r.neighborhood}` : ''} · {month}</figcaption>
  </figure>;
}

// Fit as words, not a 0-10 number: a "4.3" reads as a bad chef. The reasons list under it says why.
export function FitScore({score}: {score: number}) {
  const band = fitBand(fitScore(score)) as 'high' | 'mid' | 'low';
  return <span className={`fit-word fit-word--${band}`}>{FIT_LABEL[band]}</span>;
}

export const Badge = ({icon: I = ShieldCheck, tone, children}: {icon?: any, tone?: 'brand' | 'neutral', children: React.ReactNode}) =>
  <span className={`tc-badge${tone ? ' tc-badge--' + tone : ''}`}><I className="tc-icon-sm" aria-hidden="true" />{children}</span>;

// One badge set for every screen. Green = checked by Tava, each by name (never a blanket "vetted").
// Allergies are the chef's own statement until Tava verifies them, so they get a neutral badge that says so.
export function TrustBadges({chef, stats}: {chef: any, stats?: any}) {
  const c = chef.checks || {};
  return <div className="tc-badges">
    {c.tasting && <Badge icon={ChefHat}>Tasting passed</Badge>}
    {c.food_handler && <Badge icon={BadgeCheck}>Food handler card</Badge>}
    {c.background && <Badge icon={ShieldCheck}>Background checked</Badge>}
    {chef.allergy_safe?.length > 0 && <Badge icon={Leaf} tone="neutral">Handles {chef.allergy_safe.length} {chef.allergy_safe.length === 1 ? 'allergy' : 'allergies'} (chef-reported)</Badge>}
    {stats?.repeat_households > 0 && <Badge icon={Repeat2} tone="brand">{stats.repeat_households} rebook</Badge>}
  </div>;
}

// The price line on cards. Same definition as the booking sheets (visitPrice): chef + fee + estimated groceries.
export function PriceLine({q, note}: {q: any, note?: string}) {
  const p = visitPrice(q);
  return <div className="price-line"><span><strong>{money(p.total)}</strong> per visit{note ? ` ${note}` : ''}</span>
    <span className="muted">{p.perMeal ? `about ${money(p.perMeal)} a meal · ` : ''}groceries included (estimate)</span></div>;
}

// Live price breakdown inside a booking sheet. The checkbox is part of the form (name="reliability"),
// so ticking it changes the total on screen and in what is booked.
// plan: a weekly plan. With PLAN_BACKUP_INCLUDED on, the backup chef guarantee comes included, shown as a saving.
export function PriceBox({q, backupDefault = false, perVisitNote, plan = false}: {q: any, backupDefault?: boolean, perVisitNote?: string, plan?: boolean}) {
  const included = plan && PLAN_BACKUP_INCLUDED;
  const [backup, setBackup] = useState(backupDefault || included);
  const p = visitPrice(q, {backup, plan});
  const t = (TIERS as any)[q.tier];
  return <div className="price-box">
    {included ? <div className="check-line plan-perk"><input type="hidden" name="reliability" value="on" /><Check className="tc-icon" aria-hidden="true" />
      <span><strong>Backup chef guarantee included</strong> <span className="muted">with weekly plans, a {money(RELIABILITY_FEE)} value each visit: a pre-briefed second chef and standby chefs if yours can't come</span></span></div>
    : <label className="check-line"><input type="checkbox" name="reliability" checked={backup} onChange={e => setBackup(e.target.checked)} />
      <span>Backup chef guarantee <strong>+{money(RELIABILITY_FEE)}</strong> <span className="muted">a pre-briefed second chef and standby chefs if yours can't come{PLAN_BACKUP_INCLUDED ? '. Included free with weekly plans.' : ''}</span></span></label>}
    <table className="lines"><tbody>
      <tr><td>Chef ({(q.minutes / 60).toFixed(q.minutes % 60 ? 1 : 0)} hours{q.groceryDeposit ? ', incl. shopping' : ''})</td><td>{money(p.chef)}</td></tr>
      <tr><td>Platform fee</td><td>{money(p.fee)}</td></tr>
      {p.groceries > 0 && <tr><td>Groceries <span className="muted">(estimate, billed at cost from receipts)</span></td><td>{money(p.groceries)}</td></tr>}
      {p.backup > 0 && <tr><td>Backup chef guarantee</td><td>{money(p.backup)}</td></tr>}
      {included && <tr><td>Backup chef guarantee</td><td><span className="ok-text">Included</span></td></tr>}
      <tr className="total"><td>Estimated total{perVisitNote ? ` ${perVisitNote}` : ''}</td><td aria-live="polite">{money(p.total)}</td></tr>
    </tbody></table>
    {p.perMeal ? <p className="muted price-box__meal">About {p.meals} meals for {q.people} {q.people === 1 ? 'person' : 'people'}: roughly <strong>{money(p.perMeal)} a meal</strong>, groceries included.</p>
      : !t?.mealsPerPerson ? <p className="muted price-box__meal">You cook the meals yourself with this service.</p> : null}
  </div>;
}

export function FormError({message}: {message: string}) {
  if (!message) return null;
  return <div className="tc-alert form-error" role="alert"><TriangleAlert className="tc-icon" aria-hidden="true" /><div><strong>Please check this</strong><p>{message}</p></div></div>;
}

export function Stars({rating, n}: {rating: number | null, n?: number}) {
  if (!rating) return <span className="badge-new">New</span>;
  return <span className="stars"><Star className="tc-icon-sm" aria-hidden="true" fill="currentColor" /> {rating.toFixed(1)}{n ? <span className="muted"> ({n})</span> : null}</span>;
}

export const Allergen = ({name, state}: {name: string, state?: 'safe' | 'conflict'}) =>
  <span className={`tc-allergen${state ? ' tc-allergen--' + state : ''}`}>
    {state === 'conflict' ? <TriangleAlert className="tc-icon-sm" aria-hidden="true" /> : state === 'safe' ? <Check className="tc-icon-sm" aria-hidden="true" /> : null}{name}</span>;

export function AllergenAlert({title, children}: {title: string, children?: React.ReactNode}) {
  return <div className="tc-alert tc-alert--allergy" role="alert"><TriangleAlert className="tc-icon" aria-hidden="true" /><div><strong>{title}</strong>{children && <p>{children}</p>}</div></div>;
}

// Where a cover request stands. "Confirmed" only after a chef accepts.
export function CoverStatus({tone, title, children, action}: {tone: 'waiting' | 'confirmed' | 'unfilled', title: string, children?: React.ReactNode, action?: React.ReactNode}) {
  const I = tone === 'waiting' ? Hourglass : tone === 'confirmed' ? UserRoundCheck : TriangleAlert;
  return <div className={`tc-status tc-status--${tone}`} role="status">
    <span className="tc-status__icon"><I className="tc-icon" aria-hidden="true" /></span>
    <div><h2 className="tc-status__title">{title}</h2>{children && <p>{children}</p>}{action}</div></div>;
}

const STEPS = [['scheduled', 'Booked'], ['menu_approved', 'Menu'], ['shopping', 'Shopping'], ['cooking', 'Cooking'], ['completed', 'Done']];
const ORDER = ['scheduled', 'menu_proposed', 'menu_approved', 'shopping', 'cooking', 'completed'];
export function VisitSteps({status}: {status: string}) {
  if (status === 'cancelled' || status === 'uncovered') return null;
  const at = ORDER.indexOf(status);
  return <ol className="tc-steps" aria-label="Visit progress">{STEPS.map(([k, label]) => {
    const i = ORDER.indexOf(k);
    const state = status === 'completed' || at > i ? 'done' : (at === i || (k === 'menu_approved' && status === 'menu_proposed')) ? 'now' : 'todo';
    return <li key={k} data-state={state} aria-current={state === 'now' ? 'step' : undefined}>{label}</li>;
  })}</ol>;
}

// page: the whole page is this message, so its title is the page's h1.
export const Empty = ({title, children, action, page = false}: {title: string, children?: React.ReactNode, action?: React.ReactNode, page?: boolean}) =>
  <div className="empty"><UtensilsCrossed className="tc-icon" aria-hidden="true" />{page ? <h1 className="empty__title">{title}</h1> : <strong>{title}</strong>}{children && <p>{children}</p>}{action}</div>;

export const Card = ({children, className = '', as: As = 'section', ...p}: any) => <As className={`card ${className}`} {...p}>{children}</As>;

export function Field({label, hint, children}: {label: React.ReactNode, hint?: React.ReactNode, children: React.ReactNode}) {
  return <label className="field"><span className="field__label">{label}{hint && <span className="field__hint">{hint}</span>}</span>{children}</label>;
}
// People count with - and + buttons. The field may be empty while typing; it settles on 1-20 when you leave it.
export function PeopleStepper({value, onChange, name, label = 'People to cook for'}: {value?: number, onChange?: (n: number) => void, name?: string, label?: string}) {
  const [text, setText] = useState(String(value ?? 2));
  useEffect(() => { if (value != null && Number(text) !== value) setText(String(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const settle = (raw: string) => { const n = Math.max(1, Math.min(20, Math.round(Number(raw)) || 1)); setText(String(n)); onChange?.(n); return n; };
  const step = (d: number) => settle(String((Number(text) || 1) + d));
  return <div className="field"><span className="field__label" id={name ? `${name}-label` : undefined}>{label}</span>
    <div className="stepper">
      <button type="button" className="stepper__btn" aria-label="One fewer person" onClick={() => step(-1)} disabled={Number(text) <= 1}>−</button>
      <input type="number" inputMode="numeric" min={1} max={20} name={name} aria-label={label} value={text}
        onChange={e => { setText(e.target.value); const n = Number(e.target.value); if (n >= 1 && n <= 20) onChange?.(Math.round(n)); }}
        onBlur={e => settle(e.target.value)} />
      <button type="button" className="stepper__btn" aria-label="One more person" onClick={() => step(1)} disabled={Number(text) >= 20}>+</button>
    </div></div>;
}
export function Checks({name, options, selected = [], label = (x: string) => x}: {name: string, options: string[], selected?: string[], label?: (x: string) => string}) {
  return <div className="checks">{options.map(x => <label key={x} className="check-chip"><input type="checkbox" name={name} value={x} defaultChecked={selected.includes(x)} /><span>{label(x)}</span></label>)}</div>;
}

export function VisitRow({v, who = 'chef', pay = false}: {v: any, who?: 'chef' | 'household', pay?: boolean}) {
  const name = who === 'chef' ? (v.chef_name || 'Finding a chef') : v.household_name;
  return <li><Link prefetch={false} className="visit-row" href={`/visit/${v.id}`}>
    <span className="visit-row__date"><strong>{dateLabel(v.date)}</strong><span>{clock(v.start_min)} · {Math.round(v.minutes / 60)}h</span></span>
    <span className="visit-row__main"><strong>{name}</strong>
      <span className="muted"> · {(TIERS as any)[v.tier]?.name}{v.trial ? ' · trial' : ''}{v.relation === 'backup' ? ' · you’re the backup' : ''}</span>
      {pay && v.labor > 0 && <span className="ok-text">You earn {money(v.labor)}</span>}
      {v.coverage === 'covered' && <span className="ok-text">Covered by your backup</span>}
      {v.coverage === 'offered' && v.status === 'uncovered' && <span className="wait-text">Asking backup chefs now</span>}
      {v.coverage === 'fallback_offered' && <span className="danger-text">Choose groceries or a refund</span>}
    </span>
    <StatusPill status={v.status} /></Link></li>;
}

export const Money = ({cents}: {cents: number}) => <>{money(cents)}</>;
export const Hood = ({k}: {k: string}) => <>{hood(k)}</>;
export function Loading() { return <div className="loading" aria-busy="true"><span /><span /><span /></div>; }
