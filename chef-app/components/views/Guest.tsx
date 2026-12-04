'use client';
import Link from '../AppLink';
import {useEffect, useRef, useState} from 'react';
import {useRouter, useSearchParams} from 'next/navigation';
import {ArrowRight, BadgeCheck, CalendarCheck, ChefHat, Leaf, MapPin, Repeat2, Search, UserRoundCheck, Wallet} from 'lucide-react';
import {api, formData, hood, plural, useApp, useLoad, rememberSearch, takeReturn} from '../lib';
import {Avatar, Button, Empty, Field, FormError, Loading, PriceLine, Stars} from '../ui';
import {BRAND, NEIGHBORHOODS, PILOT_NEIGHBORHOODS, TIERS, money, quote} from '../../lib/domain.mjs';
import {DemoAccounts} from '../App';

const SERVICES = ['meal_prep', 'meal_prep_dinner', 'prep', 'event'];
const SERVICE_ICON: Record<string, any> = {meal_prep: Repeat2, meal_prep_dinner: ChefHat, prep: Leaf, event: CalendarCheck};
const browseUrl = (neighborhood: string, service: string) => `/chefs?neighborhood=${encodeURIComponent(neighborhood)}&service=${encodeURIComponent(service)}`;
const BROWSE_KEY = 'tava_browse';
// Guests have no household yet, so card prices assume 2 people with the chef shopping (the most common setup).
const GUEST_PEOPLE = 2;
const guestQuote = (c: any, tier: string) => quote({tier, groceryMode: 'chef_shops', people: GUEST_PEOPLE, hourlyRate: c.hourly_rate, reliability: true});

// The search card: what you need and where. Tiles on wide screens, a dropdown on phones (CSS swaps them).
function ChefSearch({initial = {}, compact = false, onSearch}: {initial?: {neighborhood?: string, service?: string}, compact?: boolean, onSearch: (neighborhood: string, service: string) => void}) {
  const [service, setService] = useState(initial.service && (TIERS as any)[initial.service] ? initial.service : 'meal_prep');
  const [neighborhood, setNeighborhood] = useState(initial.neighborhood && (NEIGHBORHOODS as any)[initial.neighborhood] ? initial.neighborhood : PILOT_NEIGHBORHOODS[0]);
  return <form className={'search-card' + (compact ? ' search-card--compact' : '')} onSubmit={e => { e.preventDefault(); rememberSearch({neighborhood, service}); onSearch(neighborhood, service); }}>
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
      <button className="tc-btn tc-btn--primary search-card__go"><Search className="tc-icon" aria-hidden="true" />{compact ? 'Update' : 'See chefs and prices'}</button>
    </div>
    <p className="search-card__note">Pilot neighborhoods: {PILOT_NEIGHBORHOODS.map(hood).join(', ')}. More of San Francisco soon.</p>
  </form>;
}

function ChefTile({c, tier = 'meal_prep'}: {c: any, tier?: string}) {
  const k = c.checks || {};
  const offers = c.tiers?.includes(tier) ? tier : (c.tiers?.[0] || 'meal_prep');
  return <Link prefetch={false} href={`/chef/${c.id}`} className="chef-tile">
    <div className="chef-tile__head"><Avatar name={c.name} size={48} ring={false} />
      <div><strong>{c.name}</strong><span className="muted">{hood(c.home_neighborhood)} · {money(c.hourly_rate)}/hr</span></div>
      <span className="chef-tile__rating"><Stars rating={c.stats.rating} n={c.stats.reviews} /></span></div>
    <PriceLine q={guestQuote(c, offers)} note={`for ${GUEST_PEOPLE}, ${(TIERS as any)[offers].name.toLowerCase()}`} />
    {c.dishes.length > 0 && <p className="chef-tile__dishes"><span className="muted">Signature dishes:</span> {c.dishes.join(', ')}</p>}
    <div className="chef-tile__meta">
      {k.tasting && <span><ChefHat className="tc-icon-sm" aria-hidden="true" />Tasting passed</span>}
      {k.food_handler && <span><BadgeCheck className="tc-icon-sm" aria-hidden="true" />Food handler card</span>}
      {c.allergy_safe.length > 0 && <span><Leaf className="tc-icon-sm" aria-hidden="true" />Cooks for {c.allergy_safe.length} allergies</span>}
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
        <p className="hero__lede">A personal chef cooks fresh meals in your kitchen every week, built around your goals, diet and allergies. If they can't make it, a second chef who already knows your kitchen steps in.</p>
        <ChefSearch onSearch={(n, s) => router.push(browseUrl(n, s))} />
      </div>
      <div className="hero__preview" aria-label="Chefs cooking in the pilot">
        <p className="hero__preview-label">Chefs in the pilot · prices for 2 people</p>
        {preview ? preview.chefs.map((c: any) => <ChefTile key={c.id} c={c} />) : <Loading />}
      </div>
    </section>

    <ul className="trust-strip">
      <li><BadgeCheck className="tc-icon" aria-hidden="true" /><span><strong>Checks you can see</strong>Each chef's profile lists exactly which checks they've passed.</span></li>
      <li><Leaf className="tc-icon" aria-hidden="true" /><span><strong>Allergy-safe menus</strong>A dish with your allergen can't be put on your menu.</span></li>
      <li><UserRoundCheck className="tc-icon" aria-hidden="true" /><span><strong>A backup at the same price</strong>A second chef is briefed on your kitchen in advance.</span></li>
      <li><Wallet className="tc-icon" aria-hidden="true" /><span><strong>Prices up front</strong>Chef, fee and estimated groceries before you book. Groceries billed at cost.</span></li>
    </ul>

    <section id="how" className="how">
      <h2 className="section-heading">How it works</h2>
      <ol className="steps">
        <li><span className="steps__n">1</span><strong>Get matched</strong><p>Tell us your goals, diet and allergies. We show the chefs who fit, with prices.</p></li>
        <li><span className="steps__n">2</span><strong>Book one trial visit</strong><p>Approve the menu first. Your chef cooks in your kitchen and cleans up. Groceries: they shop, or you do.</p></li>
        <li><span className="steps__n">3</span><strong>Same chef every week</strong><p>Keep the chef you like on a weekly plan, with a backup chef named. Pause whenever you need to.</p></li>
      </ol>
    </section>

    <section className="promise-band">
      <div><h2>Your chef can't make it? You still eat.</h2>
        <p>Plans with the backup guarantee have a second chef who has read your kitchen notes and allergies. If your chef calls out, the backup is offered the visit first, at the same price, and you see who's coming.</p></div>
      <Link prefetch={false} href="/chefs" className="tc-btn promise-band__cta">Browse chefs<ArrowRight className="tc-icon" aria-hidden="true" /></Link>
    </section>

    <section className="services">
      <h2 className="section-heading">What a chef can do for you</h2>
      <div className="service-cards">{SERVICES.map(k => { const t = (TIERS as any)[k], I = SERVICE_ICON[k];
        return <Link prefetch={false} key={k} href={browseUrl(PILOT_NEIGHBORHOODS[0], k)} className="service-card">
          <I className="tc-icon" aria-hidden="true" /><strong>{t.name}</strong><p>{t.blurb}</p>
          <span className="service-card__more">About {t.hours} hours{t.mealsPerPerson ? ` · about ${t.mealsPerPerson} meals per person` : ''} · See chefs<ArrowRight className="tc-icon-sm" aria-hidden="true" /></span></Link>; })}</div>
    </section>

    <section className="cook-band">
      <ChefHat className="tc-icon" aria-hidden="true" />
      <div><h2>Are you a chef?</h2><p>Cook for the same clients every week, close to home. You set your rate, areas and hours.</p></div>
      <Link prefetch={false} href="/cook" className="tc-btn tc-btn--secondary">How cooking with {BRAND.name} works</Link>
    </section>

    <footer className="site-foot"><span>{BRAND.name} · San Francisco pilot</span><Link prefetch={false} href="/cook">Cook with {BRAND.name}</Link><Link prefetch={false} href="/feed">Feed</Link><Link prefetch={false} href="/signin">Sign in</Link></footer>
  </div>;
}

// Public chef browsing: no account needed, prices shown. Booking asks for an account.
const SORTS: Record<string, [string, (a: any, b: any) => number]> = {
  recommended: ['Recommended', () => 0],
  price: ['Lowest price', (a, b) => a.hourly_rate - b.hourly_rate],
  rating: ['Top rated', (a, b) => (b.stats.rating || 0) - (a.stats.rating || 0) || b.stats.reviews - a.stats.reviews],
};
export function BrowseChefs() {
  const {boot} = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const neighborhood = params?.get('neighborhood') || '', service = params?.get('service') || '';
  const [sort, setSort] = useState('recommended');
  const [r, error] = useLoad(() => api(`chefs?limit=24&neighborhood=${encodeURIComponent(neighborhood)}&service=${encodeURIComponent(service)}`), [neighborhood, service]);
  useEffect(() => { try { sessionStorage.setItem(BROWSE_KEY, location.pathname + location.search); } catch { /* storage off */ } }, [neighborhood, service]);
  const role = boot.user?.role;
  const where = (NEIGHBORHOODS as any)[neighborhood] ? hood(neighborhood) : 'the pilot area';
  const tier = (TIERS as any)[service] ? service : 'meal_prep';
  const what = (TIERS as any)[service]?.name.toLowerCase() || 'any service';
  const chefs = r ? [...r.chefs].sort(SORTS[sort][1]) : [];
  return <div className="browse">
    <div className="browse__head">
      <div><h1 className="t-display">Chefs in {where}</h1><p className="muted">{r ? `${plural(r.total, 'chef')} for ${what}. Prices are for ${GUEST_PEOPLE} people with the chef shopping.` : ' '}</p></div>
      <ChefSearch key={neighborhood + service} compact initial={{neighborhood, service}} onSearch={(n, s) => router.replace(browseUrl(n, s))} />
    </div>
    <div className="book-nudge"><MapPin className="tc-icon" aria-hidden="true" />
      {role === 'household' ? <><span>See how each chef fits your diet, goals and allergies.</span><Link prefetch={false} href="/match" className="tc-btn tc-btn--primary tc-btn--sm">See my matches</Link></>
        : role ? <span>You're signed in as a {role}. Households book chefs from their own account.</span>
        : <><span>Free account: tell us your allergies and goals to see your matches and book a trial visit.</span><Link prefetch={false} href="/signin?new=1" className="tc-btn tc-btn--primary tc-btn--sm">Get started</Link></>}
    </div>
    {r && r.chefs.length > 1 && <label className="sort-by"><span>Sort by</span><select value={sort} onChange={e => setSort(e.target.value)}>
      {Object.entries(SORTS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}</select></label>}
    {error ? <Empty title="Couldn't load chefs">{error}</Empty> : !r ? <Loading /> : !r.chefs.length ?
      <Empty title="No chefs here yet">Try another service or neighborhood.</Empty> :
      <div className="chef-grid">{chefs.map((c: any) => <ChefTile key={c.id} c={c} tier={tier} />)}</div>}
  </div>;
}
export const lastBrowseUrl = () => { try { return sessionStorage.getItem(BROWSE_KEY) || '/chefs'; } catch { return '/chefs'; } };

// Where to go after signing in: onboarding first for a new household, otherwise wherever they were headed.
export function nextPathAfterSignIn(b: any) {
  if (b?.user?.role === 'household' && !b.household) return '/';
  return takeReturn() || '/';
}

// Sign in with a one-time email link, or create an account. /join opens the chef sign-up.
export function SignIn({chef = false}: {chef?: boolean}) {
  const {boot, run, refresh, toast} = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<'in' | 'new'>(chef || params?.get('new') ? 'new' : 'in');
  const [accounts, setAccounts] = useState<any[]>([]);
  const [sent, setSent] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [exists, setExists] = useState(false);
  useEffect(() => { if (boot.demo) api('accounts').then(setAccounts).catch(() => {}); }, [boot.demo]);
  const switchMode = (m: 'in' | 'new') => { setMode(m); setSent(''); setError(''); setExists(false); };
  const signInAs = async (id: string) => { const b = await run(() => api('session', {method: 'POST', body: {user_id: id}})); await refresh(); router.push(nextPathAfterSignIn(b)); };
  const requestLink = async (address: string) => {
    setError('');
    const r = await run(() => api('auth/link', {method: 'POST', body: {email: address}}), undefined, setError).catch(() => null);
    if (!r) return;
    if (r.link) router.push(new URL(r.link).pathname); else setSent(address);
  };

  return <div className="auth">
    <section className="card auth__card">
      <div className="auth__tabs" role="group" aria-label="Sign in or create an account">
        <button type="button" aria-pressed={mode === 'in'} onClick={() => switchMode('in')}>Sign in</button>
        <button type="button" aria-pressed={mode === 'new'} onClick={() => switchMode('new')}>Create account</button>
      </div>
      {sent ? <div style={{marginTop: 16}} className="stack">
          <h1 className="t-title">Check your email</h1>
          <p className="t-body">If <strong>{sent}</strong> has an account, a sign-in link is on its way. It works once and expires soon. Open it on this device to pick up where you left off.</p>
          <div className="row"><Button onClick={() => requestLink(sent)}>Resend link</Button><Button kind="quiet" onClick={() => { setSent(''); setEmail(''); }}>Use a different email</Button></div>
          <FormError message={error} />
        </div>
        : mode === 'in' ? <form style={{marginTop: 20}} onSubmit={async e => { e.preventDefault(); await requestLink(email); }}>
          <h1 className="t-title">Welcome back</h1>
          <Field label="Email"><input type="email" name="email" required maxLength={120} autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></Field>
          <FormError message={error} />
          <button className="tc-btn tc-btn--primary" style={{width: '100%'}}>Email me a sign-in link</button>
          <p className="muted" style={{fontSize: 14, marginTop: 8}}>No password. The link works once.</p>
        </form>
        : <form style={{marginTop: 20}} onSubmit={async e => {
          e.preventDefault(); setError(''); setExists(false);
          const f = formData(e.currentTarget);
          const r = await run(() => api('accounts', {method: 'POST', body: f}), undefined, m => { setError(m); setExists(/already have an account/i.test(m)); }).catch(() => null);
          if (!r) return;
          if (r.check_email) { setSent(f.email); return; }
          const b = await refresh(); toast(`Welcome to ${BRAND.name}.`); router.push(nextPathAfterSignIn(b));
        }}>
          <h1 className="t-title">{chef ? 'Cook with ' + BRAND.name : 'Join ' + BRAND.name}</h1>
          <fieldset><legend>I'm joining as</legend><div className="choice-cards">
            <label className="choice"><input type="radio" name="role" value="household" defaultChecked={!chef} /><div><strong>Someone who wants a chef</strong><span>Fresh meals cooked in your kitchen.</span></div></label>
            <label className="choice"><input type="radio" name="role" value="chef" defaultChecked={chef} /><div><strong>A chef</strong><span>Cook for clients near you.</span></div></label>
          </div></fieldset>
          <Field label="Your name"><input type="text" name="name" required maxLength={80} autoComplete="name" /></Field>
          <Field label="Email"><input type="email" name="email" required maxLength={120} autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></Field>
          <FormError message={error} />
          {exists && <Button kind="secondary" onClick={() => { switchMode('in'); requestLink(email); }}>Email me a sign-in link instead</Button>}
          <button className="tc-btn tc-btn--primary" style={{width: '100%', marginTop: exists ? 8 : 0}}>Create account</button>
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
      .then(async () => { const b = await refresh(); router.replace(nextPathAfterSignIn(b)); })
      .catch(e => setFailed(e.message));
  }, [token, run, refresh, router]);
  if (failed) return <div className="card" style={{maxWidth: 480, margin: '0 auto'}}><h1 className="t-title">This link didn't work</h1>
    <p className="muted" style={{marginTop: 8}}>{failed} Sign-in links work once and expire after a short time.</p><Button kind="primary" onClick={() => router.replace('/signin')}>Get a new link</Button></div>;
  return <Loading />;
}

// Chef recruiting: what the work is, what we check and what happens next, before asking for details.
export function CookPage() {
  return <div className="cook-page">
    <section className="card">
      <p className="eyebrow">Cook with {BRAND.name} · San Francisco pilot</p>
      <h1 className="t-display">Cook for the same clients every week, close to home.</h1>
      <p className="t-body" style={{marginTop: 12}}>You cook in clients' kitchens in {PILOT_NEIGHBORHOODS.map(hood).join(', ')}. Clients book a trial visit, then keep you on a weekly plan.</p>
      <div className="row" style={{marginTop: 20}}><Link prefetch={false} href="/join" className="tc-btn tc-btn--primary">Apply to cook</Link></div>
    </section>
    <div className="cols cols--even" style={{marginTop: 16}}>
      <section className="card"><h2 className="section-title">How you're paid</h2>
        <ul className="list list--flush">
          <li>You set your own hourly rate (from $25 to $200 an hour).</li>
          <li>{BRAND.name}'s platform fee is added on the client's side, so your rate isn't reduced.</li>
          <li>Paid standby blocks: you can be on call to cover another chef's visit.</li>
          <li>Groceries you buy are reimbursed from your receipts.</li>
        </ul></section>
      <section className="card"><h2 className="section-title">What we check before you cook</h2>
        <ul className="list list--flush">
          <li>A tasting with our team.</li>
          <li>A California food handler card.</li>
          <li>A background check. We'll send you the details and ask for your consent first.</li>
        </ul>
        <p className="muted" style={{marginTop: 8}}>Clients see each check you've passed on your profile.</p></section>
    </div>
    <section className="card" style={{marginTop: 16}}><h2 className="section-title">What happens next</h2>
      <ol className="steps steps--compact">
        <li><span className="steps__n">1</span><strong>Apply</strong><p>Name and email. No password.</p></li>
        <li><span className="steps__n">2</span><strong>Build your profile</strong><p>Areas, services, your rate and at least 3 dishes, with allergen tags.</p></li>
        <li><span className="steps__n">3</span><strong>Tasting and checks</strong><p>We email you to schedule a tasting and start your checks.</p></li>
        <li><span className="steps__n">4</span><strong>Go live</strong><p>Add your available hours and clients can book you.</p></li>
      </ol>
      <Link prefetch={false} href="/join" className="tc-btn tc-btn--primary" style={{marginTop: 16}}>Apply to cook</Link></section>
  </div>;
}
