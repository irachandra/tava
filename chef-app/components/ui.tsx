'use client';
// Design-system components (classes from app/styles/components.css) plus small layout helpers.
import Link from './AppLink';
import {BadgeCheck, Check, Hourglass, Leaf, Repeat2, ShieldCheck, Star, TriangleAlert, UserRoundCheck, UtensilsCrossed} from 'lucide-react';
import {fitScore, fitBand, money, clock, TIERS} from '../lib/domain.mjs';
import {initials, dateLabel, hood} from './lib';

export const Icon = {ShieldCheck, BadgeCheck, Leaf, Repeat2, UserRoundCheck, Hourglass, TriangleAlert, Check, UtensilsCrossed, Star};

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {kind?: 'primary' | 'secondary' | 'quiet' | 'danger', small?: boolean};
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

export const Avatar = ({name, size = 52, ring = true}: {name: string, size?: number, ring?: boolean}) =>
  <span className="tc-avatar" aria-hidden="true" style={{width: size, height: size, fontSize: size / 2.9, marginTop: 0, boxShadow: ring ? undefined : 'none'}}>{initials(name)}</span>;

export function FitScore({score, label = 'Fit'}: {score: number, label?: string}) {
  const fit = fitScore(score);
  return <span className={`tc-fit tc-fit--${fitBand(fit)}`} title="How well this chef fits your household: allergies, diet, cuisines, track record and timing.">
    <span className="tc-fit__bubble">{fit.toFixed(1)}</span><span className="tc-fit__label">{label}</span></span>;
}

export const Badge = ({icon: I = ShieldCheck, tone, children}: {icon?: any, tone?: 'brand' | 'neutral', children: React.ReactNode}) =>
  <span className={`tc-badge${tone ? ' tc-badge--' + tone : ''}`}><I className="tc-icon-sm" aria-hidden="true" />{children}</span>;

export function TrustBadges({chef, stats}: {chef: any, stats?: any}) {
  return <div className="tc-badges">
    <Badge icon={ShieldCheck}>Vetted</Badge>
    {chef.food_handler !== 0 && <Badge icon={BadgeCheck}>Food handler card</Badge>}
    {chef.allergy_safe?.length > 0 && <Badge icon={Leaf}>Allergy trained</Badge>}
    {stats?.repeat_households > 0 && <Badge icon={Repeat2} tone="brand">{stats.repeat_households} rebook</Badge>}
  </div>;
}

export function Stars({rating, n}: {rating: number | null, n?: number}) {
  if (!rating) return <span className="badge-new">New</span>;
  return <span className="stars"><Star className="tc-icon-sm" aria-hidden="true" fill="currentColor" /> {rating.toFixed(1)}{n ? <span className="muted"> ({n})</span> : null}</span>;
}

export const Allergen = ({name, state}: {name: string, state?: 'safe' | 'conflict'}) =>
  <span className={`tc-allergen${state ? ' tc-allergen--' + state : ''}`}>
    {state === 'conflict' ? <TriangleAlert className="tc-icon-sm" aria-hidden="true" /> : state === 'safe' ? <Check className="tc-icon-sm" aria-hidden="true" /> : null}{name}</span>;

export function AllergenAlert({title, children}: {title: string, children?: React.ReactNode}) {
  return <div className="tc-alert" role="alert"><TriangleAlert className="tc-icon" aria-hidden="true" /><div><strong>{title}</strong>{children && <p>{children}</p>}</div></div>;
}

// Where a cover request stands. "Confirmed" only after a chef accepts.
export function CoverStatus({tone, title, children, action}: {tone: 'waiting' | 'confirmed' | 'unfilled', title: string, children?: React.ReactNode, action?: React.ReactNode}) {
  const I = tone === 'waiting' ? Hourglass : tone === 'confirmed' ? UserRoundCheck : TriangleAlert;
  return <div className={`tc-status tc-status--${tone}`} role="status">
    <span className="tc-status__icon"><I className="tc-icon" aria-hidden="true" /></span>
    <div><h4>{title}</h4>{children && <p>{children}</p>}{action}</div></div>;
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

export const Empty = ({title, children, action}: {title: string, children?: React.ReactNode, action?: React.ReactNode}) =>
  <div className="empty"><UtensilsCrossed className="tc-icon" aria-hidden="true" /><strong>{title}</strong>{children && <p>{children}</p>}{action}</div>;

export const Card = ({children, className = '', as: As = 'section', ...p}: any) => <As className={`card ${className}`} {...p}>{children}</As>;

export function Field({label, hint, children}: {label: React.ReactNode, hint?: React.ReactNode, children: React.ReactNode}) {
  return <label className="field"><span className="field__label">{label}{hint && <span className="field__hint">{hint}</span>}</span>{children}</label>;
}
export function Checks({name, options, selected = [], label = (x: string) => x}: {name: string, options: string[], selected?: string[], label?: (x: string) => string}) {
  return <div className="checks">{options.map(x => <label key={x} className="check-chip"><input type="checkbox" name={name} value={x} defaultChecked={selected.includes(x)} /><span>{label(x)}</span></label>)}</div>;
}

export function VisitRow({v, who = 'chef'}: {v: any, who?: 'chef' | 'household'}) {
  const name = who === 'chef' ? (v.chef_name || 'Finding a chef') : v.household_name;
  return <li><Link prefetch={false} className="visit-row" href={`/visit/${v.id}`}>
    <span className="visit-row__date"><strong>{dateLabel(v.date)}</strong><span>{clock(v.start_min)} · {Math.round(v.minutes / 60)}h</span></span>
    <span className="visit-row__main"><strong>{name}</strong>
      <span className="muted"> · {(TIERS as any)[v.tier]?.name}{v.trial ? ' · trial' : ''}{v.relation === 'backup' ? ' · you’re the backup' : ''}</span>
      {v.coverage === 'covered' && <span className="ok-text">Covered by your backup</span>}
      {v.coverage === 'offered' && v.status === 'uncovered' && <span className="wait-text">Asking backup chefs now</span>}
      {v.coverage === 'fallback_offered' && <span className="danger-text">Choose groceries or a refund</span>}
    </span>
    <StatusPill status={v.status} /></Link></li>;
}

export const Money = ({cents}: {cents: number}) => <>{money(cents)}</>;
export const Hood = ({k}: {k: string}) => <>{hood(k)}</>;
export function Loading() { return <div className="loading" aria-busy="true"><span /><span /><span /></div>; }
