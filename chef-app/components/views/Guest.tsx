'use client';
import Link from '../AppLink';
import {useEffect, useRef, useState} from 'react';
import {useRouter, useSearchParams} from 'next/navigation';
import {ArrowRight, CalendarCheck, ChefHat, Leaf, MapPin, Repeat2, Search, ShieldCheck, UserRoundCheck} from 'lucide-react';
import {api, formData, hood, plural, useApp, useLoad} from '../lib';
import {Avatar, Button, Empty, Field, Loading, Stars} from '../ui';
import {BRAND, NEIGHBORHOODS, PILOT_NEIGHBORHOODS, TIERS, money} from '../../lib/domain.mjs';
import {DemoAccounts} from '../App';

const SERVICES = ['meal_prep', 'meal_prep_dinner', 'prep', 'event'];
const SERVICE_ICON: Record<string, any> = {meal_prep: Repeat2, meal_prep_dinner: ChefHat, prep: Leaf, event: CalendarCheck};
const browseUrl = (neighborhood: string, service: string) => `/chefs?neighborhood=${encodeURIComponent(neighborhood)}&service=${encodeURIComponent(service)}`;

// The search card: what you need and where. Tiles on wide screens, a dropdown on phones (CSS swaps them).
function ChefSearch({initial = {}, compact = false, onSearch}: {initial?: {neighborhood?: string, service?: string}, compact?: boolean, onSearch: (neighborhood: string, service: string) => void}) {
  const [service, setService] = useState(initial.service && (TIERS as any)[initial.service] ? initial.service : 'meal_prep');
  const [neighborhood, setNeighborhood] = useState(initial.neighborhood && (NEIGHBORHOODS as any)[initial.neighborhood] ? initial.neighborhood : PILOT_NEIGHBORHOODS[0]);
  return <form className={'search-card' + (compact ? ' search-card--compact' : '')} onSubmit={e => { e.preventDefault(); onSearch(neighborhood, service); }}>
    <fieldset className="search-card__services">
      <legend>What do you need?</legend>
      <div className="service-tiles">{SERVICES.map(k => { const I = SERVICE_ICON[k];
        return <label key={k} className="service-tile"><input type="radio" name="service" value={k} checked={service === k} onChange={() => setService(k)} />
          <span><I className="tc-icon" aria-hidden="true" />{(TIERS as any)[k].name}</span></label>; })}</div>
      <label className="service-select"><span className="sr-only">Service</span>
        <select value={service} onChange={e => setService(e.target.value)}>{SERVICES.map(k => <option key={k} value={k}>{(TIERS as any)[k].name}</option>)}</select></label>
    </fieldset>
    <div className="search-card__row">
      <label className="field" style={{margin: 0}}><span className="field__label">Your neighborhood</span>
        <select value={neighborhood} onChange={e => setNeighborhood(e.target.value)}>
          {PILOT_NEIGHBORHOODS.map((k: string) => <option key={k} value={k}>{hood(k)}</option>)}</select></label>
      <button className="tc-btn tc-btn--primary search-card__go"><Search className="tc-icon" aria-hidden="true" />{compact ? 'Update' : 'See chefs near you'}</button>
    </div>
    <p className="search-card__note">Pilot neighborhoods: {PILOT_NEIGHBORHOODS.map(hood).join(', ')}. More of San Francisco soon.</p>
  </form>;
}

function ChefTile({c}: {c: any}) {
  return <Link prefetch={false} href={`/chef/${c.id}`} className="chef-tile">
    <div className="chef-tile__head"><Avatar name={c.name} size={48} ring={false} />
      <div><strong>{c.name}</strong><span className="muted">{hood(c.home_neighborhood)} · {money(c.hourly_rate)}/hr</span></div>
      <span className="chef-tile__rating"><Stars rating={c.stats.rating} n={c.stats.reviews} /></span></div>
    {c.dishes.length > 0 && <p className="chef-tile__dishes"><span className="muted">Signature dishes:</span> {c.dishes.join(', ')}</p>}
    <div className="chef-tile__meta">
      <span><ShieldCheck className="tc-icon-sm" aria-hidden="true" />Vetted</span>
      {c.allergy_safe.length > 0 && <span><Leaf className="tc-icon-sm" aria-hidden="true" />Allergy trained</span>}
      {c.stats.completed > 0 && <span>{plural(c.stats.completed, 'visit')}</span>}
    </div>
  </Link>;
}

export function Landing() {
  const router = useRouter();
  const [preview] = useLoad(() => api('chefs?limit=3&service=meal_prep'), []);
  return <div className="home">
    <section className="hero">
      <div className="hero__copy">
        <p className="eyebrow">Personal chefs · San Francisco pilot</p>
        <h1 className="hero__title">Same chef <span className="hl">every week</span>. A backup when they can't.</h1>
        <p className="hero__lede">A vetted personal chef cooks in your kitchen, matched to your family's allergies and tastes. If they can't make it, a second chef who already knows your kitchen steps in.</p>
        <ChefSearch onSearch={(n, s) => router.push(browseUrl(n, s))} />
      </div>
      <div className="hero__preview" aria-label="Chefs cooking in the pilot">
        <p className="hero__preview-label">Chefs in the pilot</p>
        {preview ? preview.chefs.map((c: any) => <ChefTile key={c.id} c={c} />) : <Loading />}
      </div>
    </section>

    <ul className="trust-strip">
      <li><ShieldCheck className="tc-icon" aria-hidden="true" /><span><strong>Vetted chefs</strong>Background check, tasting and food-handler card before anyone cooks.</span></li>
      <li><Leaf className="tc-icon" aria-hidden="true" /><span><strong>Allergy-safe matching</strong>A dish with your allergen can't be put on your menu.</span></li>
      <li><UserRoundCheck className="tc-icon" aria-hidden="true" /><span><strong>A backup at the same price</strong>A second chef is briefed on your kitchen in advance.</span></li>
      <li><CalendarCheck className="tc-icon" aria-hidden="true" /><span><strong>Pay only when it happens</strong>No charge unless a chef is confirmed.</span></li>
    </ul>

    <section id="how" className="how">
      <h2 className="section-heading">How it works</h2>
      <ol className="steps">
        <li><span className="steps__n">1</span><strong>Get matched</strong><p>Tell us about your household: allergies, diets, what you love. We rank the chefs who fit.</p></li>
        <li><span className="steps__n">2</span><strong>Book a trial dinner</strong><p>You approve the menu, then your chef cooks in your kitchen and cleans up. Groceries: they shop, or you do.</p></li>
        <li><span className="steps__n">3</span><strong>Same chef every week</strong><p>Keep the chef you like on a weekly plan, with a backup chef named. Pause whenever you need to.</p></li>
      </ol>
    </section>

    <section className="promise-band">
      <div><h2>Your chef can't make it? You still eat.</h2>
        <p>Every plan has a backup chef who has read your kitchen notes and allergies. If your chef calls out, the backup is offered the visit first, at the same price, and you see who's coming.</p></div>
      <Link prefetch={false} href="/chefs" className="tc-btn promise-band__cta">Browse chefs<ArrowRight className="tc-icon" aria-hidden="true" /></Link>
    </section>

    <section className="services">
      <h2 className="section-heading">What a chef can do for you</h2>
      <div className="service-cards">{SERVICES.map(k => { const t = (TIERS as any)[k], I = SERVICE_ICON[k];
        return <Link prefetch={false} key={k} href={browseUrl(PILOT_NEIGHBORHOODS[0], k)} className="service-card">
          <I className="tc-icon" aria-hidden="true" /><strong>{t.name}</strong><p>{t.blurb}</p><span className="service-card__more">About {t.hours} hours · See chefs<ArrowRight className="tc-icon-sm" aria-hidden="true" /></span></Link>; })}</div>
    </section>

    <section className="cook-band">
      <ChefHat className="tc-icon" aria-hidden="true" />
      <div><h2>Are you a chef?</h2><p>Cook for the same families every week, close to home. You set your rate, areas and hours.</p></div>
      <Link prefetch={false} href="/join" className="tc-btn tc-btn--secondary">Apply to cook</Link>
    </section>

    <footer className="site-foot"><span>{BRAND.name} · San Francisco pilot</span><Link prefetch={false} href="/feed">Feed</Link><Link prefetch={false} href="/signin">Sign in</Link></footer>
  </div>;
}

// Public chef browsing: no account needed. Booking asks for an account.
export function BrowseChefs() {
  const {boot} = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const neighborhood = params?.get('neighborhood') || '', service = params?.get('service') || '';
  const [r, error] = useLoad(() => api(`chefs?limit=24&neighborhood=${encodeURIComponent(neighborhood)}&service=${encodeURIComponent(service)}`), [neighborhood, service]);
  const role = boot.user?.role;
  const where = (NEIGHBORHOODS as any)[neighborhood] ? hood(neighborhood) : 'the pilot area';
  const what = (TIERS as any)[service]?.name.toLowerCase() || 'any service';
  return <div className="browse">
    <div className="browse__head">
      <div><h1 className="t-display">Chefs in {where}</h1><p className="muted">{r ? `${plural(r.total, 'vetted chef')} for ${what}.` : ' '}</p></div>
      <ChefSearch key={neighborhood + service} compact initial={{neighborhood, service}} onSearch={(n, s) => router.replace(browseUrl(n, s))} />
    </div>
    <div className="book-nudge"><MapPin className="tc-icon" aria-hidden="true" />
      {role === 'household' ? <><span>See how each chef fits your household's allergies and tastes.</span><Link prefetch={false} href="/match" className="tc-btn tc-btn--primary tc-btn--sm">See my matches</Link></>
        : role ? <span>You're signed in as a {role}. Households book chefs from their own account.</span>
        : <><span>Create a free account to see your fit with each chef and book a trial dinner.</span><Link prefetch={false} href="/signin?new=1" className="tc-btn tc-btn--primary tc-btn--sm">Get started</Link></>}
    </div>
    {error ? <Empty title="Couldn't load chefs">{error}</Empty> : !r ? <Loading /> : !r.chefs.length ?
      <Empty title="No chefs here yet">Try another service or neighborhood.</Empty> :
      <div className="chef-grid">{r.chefs.map((c: any) => <ChefTile key={c.id} c={c} />)}</div>}
  </div>;
}

// Sign in with a one-time email link, or create an account. /join opens the chef sign-up.
export function SignIn({chef = false}: {chef?: boolean}) {
  const {boot, run, refresh, toast} = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<'in' | 'new'>(chef || params?.get('new') ? 'new' : 'in');
  const [accounts, setAccounts] = useState<any[]>([]);
  const [sent, setSent] = useState(false);
  useEffect(() => { if (boot.demo) api('accounts').then(setAccounts).catch(() => {}); }, [boot.demo]);
  const signInAs = async (id: string) => { await run(() => api('session', {method: 'POST', body: {user_id: id}})); await refresh(); router.push('/'); };

  return <div className="auth">
    <section className="card auth__card">
      <div className="auth__tabs" role="tablist">
        <button role="tab" aria-selected={mode === 'in'} onClick={() => { setMode('in'); setSent(false); }}>Sign in</button>
        <button role="tab" aria-selected={mode === 'new'} onClick={() => { setMode('new'); setSent(false); }}>Create account</button>
      </div>
      {sent ? <p className="t-body" style={{marginTop: 16}}>Check your email. If that address has an account, a sign-in link is on its way. It works once and expires soon.</p>
        : mode === 'in' ? <form style={{marginTop: 20}} onSubmit={async e => {
          e.preventDefault();
          const r = await run(() => api('auth/link', {method: 'POST', body: formData(e.currentTarget)})).catch(() => null);
          if (!r) return;
          if (r.link) router.push(new URL(r.link).pathname); else setSent(true);
        }}>
          <h1 className="t-title">Welcome back</h1>
          <Field label="Email"><input type="email" name="email" required maxLength={120} autoComplete="email" /></Field>
          <button className="tc-btn tc-btn--primary" style={{width: '100%'}}>Email me a sign-in link</button>
          <p className="muted" style={{fontSize: 14, marginTop: 8}}>No password. The link works once.</p>
        </form>
        : <form style={{marginTop: 20}} onSubmit={async e => {
          e.preventDefault();
          const r = await run(() => api('accounts', {method: 'POST', body: formData(e.currentTarget)})).catch(() => null);
          if (!r) return;
          if (r.check_email) { setSent(true); toast('Check your email for a sign-in link.'); return; }
          await refresh(); toast(`Welcome to ${BRAND.name}.`); router.push('/');
        }}>
          <h1 className="t-title">{chef ? 'Cook with ' + BRAND.name : 'Join ' + BRAND.name}</h1>
          <fieldset><legend>I'm joining as</legend><div className="choice-cards">
            <label className="choice"><input type="radio" name="role" value="household" defaultChecked={!chef} /><div><strong>A household</strong><span>Find a chef for your family.</span></div></label>
            <label className="choice"><input type="radio" name="role" value="chef" defaultChecked={chef} /><div><strong>A chef</strong><span>Cook for families near you.</span></div></label>
          </div></fieldset>
          <Field label="Your name"><input type="text" name="name" required maxLength={80} autoComplete="name" /></Field>
          <Field label="Email"><input type="email" name="email" required maxLength={120} autoComplete="email" /></Field>
          <button className="tc-btn tc-btn--primary" style={{width: '100%'}}>Create account</button>
          <p className="muted" style={{fontSize: 14, marginTop: 8}}>Free. We email you a link to sign in; no password.</p>
        </form>}
    </section>
    {boot.demo && accounts.length > 0 && <section className="card card--sunk auth__demo">
      <h2 className="section-title">Try the demo</h2>
      <p className="muted" style={{marginTop: -4}}>Sign in as a fictional pilot account to look around.</p>
      <DemoAccounts accounts={accounts} onPick={signInAs} />
    </section>}
  </div>;
}

export function LoginLink({token}: {token: string}) {
  const {run, refresh} = useApp();
  const router = useRouter();
  const done = useRef(false);
  const [failed, setFailed] = useState('');
  useEffect(() => {
    if (done.current) return; done.current = true;   // the link works once: never verify it twice
    run(() => api('auth/verify', {method: 'POST', body: {token}}), 'Signed in.')
      .then(async () => { await refresh(); router.replace('/'); })
      .catch(e => setFailed(e.message));
  }, [token, run, refresh, router]);
  if (failed) return <div className="card" style={{maxWidth: 480, margin: '0 auto'}}><h1 className="t-title">This link didn't work</h1>
    <p className="muted" style={{marginTop: 8}}>{failed} Ask for a new one below.</p><Button kind="primary" onClick={() => router.replace('/signin')}>Get a new link</Button></div>;
  return <Loading />;
}
