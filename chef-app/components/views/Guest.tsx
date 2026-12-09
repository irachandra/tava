'use client';
import Link from '../AppLink';
import {useEffect, useRef, useState} from 'react';
import {useRouter, useSearchParams} from 'next/navigation';
import {ArrowRight, BadgeCheck, CalendarCheck, ChefHat, Leaf, MapPin, Repeat2, Search, UserRoundCheck, Wallet} from 'lucide-react';
import {api, formData, hood, plural, useApp, useLoad, rememberSearch, peekSearch, searchPeople, DEFAULT_PEOPLE, takeReturn, rememberReturn, track, rememberQuiz, peekQuiz, clearQuiz, peekReturn} from '../lib';
import {Avatar, Button, Checks, CoverStatus, Empty, Field, FormError, Loading, PriceLine, PeopleStepper, ReviewQuote, Stars, TrustBadges} from '../ui';
import {ChefMatch} from './Household';
import {BRAND, NEIGHBORHOODS, PILOT_NEIGHBORHOODS, TIERS, money, quote} from '../../lib/domain.mjs';
import {DemoAccounts} from '../App';

const SERVICES = ['meal_prep', 'meal_prep_dinner', 'prep', 'event'];
const SERVICE_ICON: Record<string, any> = {meal_prep: Repeat2, meal_prep_dinner: ChefHat, prep: Leaf, event: CalendarCheck};
const browseUrl = (neighborhood: string, service: string, people?: number) => `/chefs?neighborhood=${encodeURIComponent(neighborhood)}&service=${encodeURIComponent(service)}${people ? `&people=${people}` : ''}`;
const BROWSE_KEY = 'tava_browse';
// Guests have no household yet, so card prices assume 2 people with the chef shopping (the most common setup).
const guestQuote = (c: any, tier: string, people: number) => quote({tier, groceryMode: 'chef_shops', people, hourlyRate: c.hourly_rate, reliability: true});

// The search card: what you need and where. Tiles on wide screens, a dropdown on phones (CSS swaps them).
function ChefSearch({initial = {}, compact = false, onSearch}: {initial?: {neighborhood?: string, service?: string, people?: number}, compact?: boolean, onSearch: (neighborhood: string, service: string, people: number) => void}) {
  const [service, setService] = useState(initial.service && (TIERS as any)[initial.service] ? initial.service : 'meal_prep');
  const [neighborhood, setNeighborhood] = useState(initial.neighborhood && (NEIGHBORHOODS as any)[initial.neighborhood] ? initial.neighborhood : PILOT_NEIGHBORHOODS[0]);
  const [people, setPeople] = useState(initial.people || DEFAULT_PEOPLE);
  return <form className={'search-card' + (compact ? ' search-card--compact' : '')} onSubmit={e => { e.preventDefault(); rememberSearch({neighborhood, service, people}); track('search_submit', {service, neighborhood}); onSearch(neighborhood, service, people); }}>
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
      <label className="field search-card__people" style={{margin: 0}}><span className="field__label">People</span>
        <select value={people} onChange={e => setPeople(Number(e.target.value))}>{[1, 2, 3, 4, 5, 6, 7, 8].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
      <button className="tc-btn tc-btn--primary search-card__go"><Search className="tc-icon" aria-hidden="true" />{compact ? 'Update' : 'See chefs and prices'}</button>
    </div>
    <p className="search-card__note">Pilot neighborhoods: {PILOT_NEIGHBORHOODS.map(hood).join(', ')}. More of San Francisco soon.</p>
  </form>;
}

function ChefTile({c, tier = 'meal_prep', people = DEFAULT_PEOPLE, area}: {c: any, tier?: string, people?: number, area?: string}) {
  const offers = c.tiers?.includes(tier) ? tier : (c.tiers?.[0] || 'meal_prep');
  return <Link prefetch={false} href={`/chef/${c.id}`} className="chef-tile">
    {c.dish_photos?.length > 0 && <div className="chef-tile__photos" aria-hidden="true">{c.dish_photos.slice(0, 3).map((u: string) => <img key={u} src={u} alt="" loading="lazy" />)}</div>}
    <div className="chef-tile__head"><Avatar name={c.name} size={48} ring={false} photo={c.photo} />
      <div><strong>{c.name}</strong><span className="muted">{area && area !== c.home_neighborhood ? `Serves ${hood(area)}` : hood(c.home_neighborhood)} · {money(c.hourly_rate)}/hr</span></div>
      <span className="chef-tile__rating"><Stars rating={c.stats.rating} n={c.stats.reviews} /></span></div>
    <PriceLine q={guestQuote(c, offers, people)} note={`for ${plural(people, 'person', 'people')}, ${(TIERS as any)[offers].name.toLowerCase()}`} />
    {c.dishes.length > 0 && <p className="chef-tile__dishes"><span className="muted">Signature dishes:</span> {c.dishes.join(', ')}</p>}
    {c.review && <ReviewQuote r={c.review} compact />}
    <TrustBadges chef={c} />
    {c.stats.completed > 0 && <p className="chef-tile__visits muted">{plural(c.stats.completed, 'Tava visit')}</p>}
  </Link>;
}

export function Landing() {
  const router = useRouter();
  const [preview] = useLoad(() => api('chefs?limit=3&service=meal_prep'), []);
  const [homePeople] = useState(() => typeof window === 'undefined' ? DEFAULT_PEOPLE : searchPeople());
  useEffect(() => { track('landing_view'); }, []);
  return <div className="home">
    <section className="hero">
      <div className="hero__copy">
        <p className="eyebrow">Personal chefs · San Francisco pilot</p>
        <h1 className="hero__title">Same chef <span className="hl">every week</span>. Help finding a backup.</h1>
        <p className="hero__lede">A personal chef cooks fresh meals in your kitchen every week, built around your goals, diet and allergies. If they can’t make it, we’ll look for an eligible replacement.</p>
        <ChefSearch initial={{people: homePeople}} onSearch={(n, s, p) => router.push(browseUrl(n, s, p))} />
        <p className="hero__quiz">Have allergies or goals? <Link prefetch={false} href="/start">Find your best match in about a minute</Link>, no account needed.</p>
      </div>
      <div className="hero__preview" aria-label="Chefs cooking in the pilot">
        <p className="hero__preview-label">Chefs in the pilot · prices for 2 people</p>
        {preview ? preview.chefs.map((c: any) => <ChefTile key={c.id} c={c} people={homePeople} />) : <Loading />}
      </div>
    </section>

    <ul className="trust-strip">
      <li><BadgeCheck className="tc-icon" aria-hidden="true" /><span><strong>Checks you can see</strong>Each chef's profile lists exactly which checks they've passed.</span></li>
      <li><Leaf className="tc-icon" aria-hidden="true" /><span><strong>Allergy-safe menus</strong>A dish with your allergen can't be put on your menu.</span></li>
      <li><UserRoundCheck className="tc-icon" aria-hidden="true" /><span><strong>Replacement search included</strong>If a replacement is available, your price stays the same.</span></li>
      <li><Wallet className="tc-icon" aria-hidden="true" /><span><strong>Prices up front</strong>Chef, fee and estimated groceries before you book. Groceries billed at cost.</span></li>
    </ul>

    <section id="how" className="how">
      <h2 className="section-heading">How it works</h2>
      <ol className="steps">
        <li><span className="steps__n">1</span><strong>Get matched</strong><p>Tell us your goals, diet and allergies. We show the chefs who fit, with prices.</p></li>
        <li><span className="steps__n">2</span><strong>Book one trial visit</strong><p>Approve the menu first. Your chef cooks in your kitchen and cleans up. Groceries: they shop, or you do.</p></li>
        <li><span className="steps__n">3</span><strong>Same chef every week</strong><p>Keep the chef you like on a weekly plan. Pause whenever you need to.</p></li>
      </ol>
    </section>

    <section className="promise-band">
      <div><h2>Your chef can't make it? You still eat.</h2>
        <p>If your chef calls out, we’ll look for an eligible replacement at the same price. We’ll tell you when someone accepts. Coverage depends on who’s available.</p></div>
      <Link prefetch={false} href="/chefs" className="tc-btn promise-band__cta">Browse chefs<ArrowRight className="tc-icon" aria-hidden="true" /></Link>
    </section>

    <section className="services">
      <h2 className="section-heading">What a chef can do for you</h2>
      <div className="service-cards">{SERVICES.map(k => { const t = (TIERS as any)[k], I = SERVICE_ICON[k];
        return <Link prefetch={false} key={k} href={browseUrl(PILOT_NEIGHBORHOODS[0], k)} className="service-card">
          <I className="tc-icon" aria-hidden="true" /><strong>{t.name}</strong><p>{t.blurb}</p>
          <span className="service-card__more">About {t.hours} hours{t.mealsPerPerson ? ` · about ${plural(t.mealsPerPerson, 'meal')} per person` : ''} · See chefs<ArrowRight className="tc-icon-sm" aria-hidden="true" /></span></Link>; })}</div>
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
  const people = (n => n >= 1 && n <= 20 ? n : searchPeople())(Number(params?.get('people')));
  const [sort, setSort] = useState('recommended');
  const [r, error] = useLoad(() => api(`chefs?limit=24&neighborhood=${encodeURIComponent(neighborhood)}&service=${encodeURIComponent(service)}`), [neighborhood, service]);
  useEffect(() => { try { sessionStorage.setItem(BROWSE_KEY, location.pathname + location.search); } catch { /* storage off */ } track('browse_view', {service, neighborhood}); }, [neighborhood, service]);
  const role = boot.user?.role;
  const where = (NEIGHBORHOODS as any)[neighborhood] ? hood(neighborhood) : 'the pilot area';
  const tier = (TIERS as any)[service] ? service : 'meal_prep';
  const what = (TIERS as any)[service]?.name.toLowerCase() || 'any service';
  const chefs = r ? [...r.chefs].sort(SORTS[sort][1]) : [];
  return <div className="browse">
    <div className="browse__head">
      <div><h1 className="t-display">Chefs in {where}</h1><p className="muted">{r ? `${plural(r.total, 'chef')} for ${what}. Prices are for ${plural(people, 'person', 'people')} with the chef shopping.` : ' '}</p></div>
      <ChefSearch key={neighborhood + service + people} compact initial={{neighborhood, service, people}} onSearch={(n, s, p) => router.replace(browseUrl(n, s, p))} />
    </div>
    <div className="book-nudge"><MapPin className="tc-icon" aria-hidden="true" />
      {role === 'household' ? <><span>See how each chef fits your diet, goals and allergies.</span><Link prefetch={false} href="/match" className="tc-btn tc-btn--primary tc-btn--sm">See my matches</Link></>
        : role ? <span>You're signed in as a {role}. Households book chefs from their own account.</span>
        : <><span>Tell us your allergies and goals to see which chefs fit you, with real openings. No account needed.</span><Link prefetch={false} href="/start" className="tc-btn tc-btn--primary tc-btn--sm">Find my match</Link></>}
    </div>
    {r && r.chefs.length > 1 && <label className="sort-by"><span>Sort by</span><select value={sort} onChange={e => setSort(e.target.value)}>
      {Object.entries(SORTS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}</select></label>}
    {error ? <Empty title="Couldn't load chefs">{error}</Empty> : !r ? <Loading /> : !r.chefs.length ?
      <Empty title="No chefs here yet">Try another service or neighborhood.</Empty> :
      <div className="chef-grid">{chefs.map((c: any) => <ChefTile key={c.id} c={c} tier={tier} people={people} area={(NEIGHBORHOODS as any)[neighborhood] ? neighborhood : undefined} />)}</div>}
  </div>;
}
export const lastBrowseUrl = () => { try { return sessionStorage.getItem(BROWSE_KEY) || '/chefs'; } catch { return '/chefs'; } };

// After signing in: a new household who took the quiz gets their answers saved as their profile (no second form);
// a new household without quiz answers goes to the short profile form; everyone else goes where they were headed.
export async function finishSignIn(b: any, refresh: () => Promise<any>): Promise<string> {
  const draft = b?.booking_draft;
  if (draft?.quiz) rememberQuiz(draft.quiz);
  if (draft?.chef) rememberReturn(`/match?chef=${draft.chef}`);
  if (b?.user?.role === 'household' && !b.household) {
    const q = peekQuiz();
    if (!q) return '/';
    try {
      await api('household', {method: 'PUT', body: {...q, name: b.user.name, version: null}});
      clearQuiz(); await refresh();
    } catch { return '/'; }
  }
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
  const quiz = peekQuiz();
  const draft = {quiz, chef: new URLSearchParams(peekReturn().split('?')[1]).get('chef')};
  useEffect(() => { if (boot.demo) api('accounts').then(setAccounts).catch(() => {}); }, [boot.demo]);
  useEffect(() => { if (mode === 'new') track('signup_view', {source: quiz ? 'quiz' : 'direct'}); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const switchMode = (m: 'in' | 'new') => { setMode(m); setSent(''); setError(''); setExists(false); };
  const signInAs = async (id: string) => { await run(() => api('session', {method: 'POST', body: {user_id: id}})); const b = await refresh(); router.push(await finishSignIn(b, refresh)); };
  const requestLink = async (address: string) => {
    setError('');
    const r = await run(() => api('auth/link', {method: 'POST', body: {email: address, booking_draft: draft}}), undefined, setError).catch(() => null);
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
          <p className="t-body">If <strong>{sent}</strong> has an account, a sign-in link is on its way. It works once and expires soon. Open it to pick up where you left off.</p>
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
          const r = await run(() => api('accounts', {method: 'POST', body: {...f, booking_draft: draft}}), undefined, m => { setError(m); setExists(/already have an account/i.test(m)); }).catch(() => null);
          if (!r) return;
          track('signup_complete', {kind: f.role, source: quiz ? 'quiz' : 'direct'});
          if (r.check_email) { setSent(f.email); return; }
          const b = await refresh(); toast(`Welcome to ${BRAND.name}.`); router.push(await finishSignIn(b, refresh));
        }}>
          <h1 className="t-title">{chef ? 'Cook with ' + BRAND.name : quiz ? 'Create your free account to book' : 'Join ' + BRAND.name}</h1>
          {quiz && !chef && <p className="muted" style={{margin: '4px 0 12px'}}>Your answers are saved: allergies, diets and goals carry over, so there's no second form.</p>}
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
      .then(async verified => { const b = await refresh(); router.replace(await finishSignIn({...b, booking_draft: verified.booking_draft}, refresh)); })
      .catch(e => setFailed(e.message));
  }, [token, run, refresh, router]);
  if (failed) return <div className="card" style={{maxWidth: 480, margin: '0 auto'}}><h1 className="t-title">This link didn't work</h1>
    <p className="muted" style={{marginTop: 8}}>{failed} Sign-in links work once and expire after a short time.</p><Button kind="primary" onClick={() => router.replace('/signin')}>Get a new link</Button></div>;
  return <Loading />;
}

// Chef recruiting: what the work is, what we check and what happens next, before asking for details.
export function CookPage() {
  useEffect(() => { track('cook_page_view'); }, []);
  const apply = () => track('chef_apply_start');
  return <div className="cook-page">
    <section className="card">
      <p className="eyebrow">Cook with {BRAND.name} · San Francisco pilot</p>
      <h1 className="t-display">Cook for the same clients every week, close to home.</h1>
      <p className="t-body" style={{marginTop: 12}}>You cook in clients' kitchens in {PILOT_NEIGHBORHOODS.map(hood).join(', ')}. Clients book a trial visit, then keep you on a weekly plan.</p>
      <div className="row" style={{marginTop: 20}}><Link prefetch={false} href="/join" className="tc-btn tc-btn--primary" onClick={apply}>Apply to cook</Link></div>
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
      <Link prefetch={false} href="/join" className="tc-btn tc-btn--primary" style={{marginTop: 16}} onClick={apply}>Apply to cook</Link></section>
  </div>;
}

// Guest quiz: the few answers matching needs, then real matches with prices and openings, no account.
// The account is asked for only when they choose to book, and the answers become their profile.
export function GuestStart() {
  const {boot} = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const wanted = params?.get('chef') || '';
  const c = boot.catalog;
  const saved = peekQuiz() || {};
  const searched = peekSearch();
  const [q, setQ] = useState<any>(() => ({neighborhood: saved.neighborhood || (NEIGHBORHOODS as any)[searched.neighborhood || '']?.pilot && searched.neighborhood || PILOT_NEIGHBORHOODS[0],
    tier: saved.tier || ((TIERS as any)[searched.service || ''] ? searched.service : 'meal_prep'), people: saved.people || searchPeople(),
    allergies: saved.allergies || [], other_allergies: saved.other_allergies || '', diets: saved.diets || [], goals: saved.goals || []}));
  const [m, setM] = useState<any>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const results = useRef<HTMLDivElement>(null);
  useEffect(() => { track('quiz_start', {source: wanted ? 'chef_profile' : 'direct'}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (k: string, v: string) => setQ((x: any) => ({...x, [k]: x[k].includes(v) ? x[k].filter((y: string) => y !== v) : [...x[k], v]}));
  const run = async (e?: React.FormEvent) => {
    e?.preventDefault(); setBusy(true); setError('');
    const answers = {...q, grocery_mode: 'chef_shops'};
    rememberQuiz(answers); rememberSearch({neighborhood: q.neighborhood, service: q.tier, people: q.people});
    try {
      const r = await api(`guest/matches?neighborhood=${q.neighborhood}&tier=${q.tier}&people=${q.people}&allergies=${encodeURIComponent(q.allergies.join(','))}&diets=${encodeURIComponent(q.diets.join(','))}`);
      setM(r); track('quiz_complete', {tier: q.tier, neighborhood: q.neighborhood, results: String(r.results.length)});
      if (!r.waitlisted && r.results.length) track('matches_view', {source: 'quiz', results: String(r.results.length)});
      setTimeout(() => results.current?.scrollIntoView({behavior: 'smooth', block: 'start'}), 50);
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  };
  const book = (r: any) => {
    rememberQuiz({...q, grocery_mode: 'chef_shops'}); rememberReturn(`/match?chef=${r.chef.id}`);
    track('booking_sheet_open', {chef_id: r.chef.id, source: 'quiz'});
    router.push('/signin?new=1');
  };
  const ordered = m ? (wanted ? [...m.results.filter((r: any) => r.chef.id === wanted), ...m.results.filter((r: any) => r.chef.id !== wanted)] : m.results) : [];
  const outside = !(NEIGHBORHOODS as any)[q.neighborhood]?.pilot;
  return <div className="quiz">
    <div className="page-head"><div><h1 className="t-display">Find your chef</h1><p>About a minute. No account needed to see your matches and prices.</p></div></div>
    <form className="card quiz__form" onSubmit={run}>
      <div className="grid2">
        <Field label="Your neighborhood"><select value={q.neighborhood} onChange={e => setQ({...q, neighborhood: e.target.value})}>
          {Object.entries(c.neighborhoods).map(([k, n]: any) => <option key={k} value={k}>{n.name}{n.pilot ? '' : ' (waitlist)'}</option>)}</select></Field>
        <PeopleStepper value={q.people} onChange={n => setQ((x: any) => ({...x, people: n}))} />
      </div>
      {outside && <div style={{margin: '-4px 0 16px'}}><CoverStatus tone="waiting" title="We're not cooking there yet">The pilot covers Noe Valley, Glen Park and Bernal Heights. Create a free account and we'll email you when we open near you.</CoverStatus></div>}
      <fieldset><legend>What do you need?</legend><div className="choice-cards">{SERVICES.map(k => { const t = (TIERS as any)[k];
        return <label key={k} className="choice"><input type="radio" name="tier" checked={q.tier === k} onChange={() => setQ({...q, tier: k})} /><div><strong>{t.name}</strong><span>{t.blurb}</span></div></label>; })}</div></fieldset>
      <fieldset><legend>Allergies <span className="muted">· we only show chefs set up for every one</span></legend>
        <div className="checks">{c.allergens.map((x: string) => <label key={x} className="check-chip"><input type="checkbox" checked={q.allergies.includes(x)} onChange={() => toggle('allergies', x)} /><span>{x}</span></label>)}</div>
        <Field label="Other allergies" hint="Anything not listed, such as mustard or kiwi. Every chef sees it and must confirm their menu avoids it."><input type="text" maxLength={200} value={q.other_allergies} onChange={e => setQ({...q, other_allergies: e.target.value})} placeholder="None" /></Field></fieldset>
      <fieldset><legend>Diets <span className="muted">· optional</span></legend>
        <div className="checks">{c.diets.map((x: string) => <label key={x} className="check-chip"><input type="checkbox" checked={q.diets.includes(x)} onChange={() => toggle('diets', x)} /><span>{x}</span></label>)}</div></fieldset>
      <fieldset><legend>Your goals <span className="muted">· optional, shared with your chef</span></legend>
        <div className="checks">{(c.goals || []).map((x: string) => <label key={x} className="check-chip"><input type="checkbox" checked={q.goals.includes(x)} onChange={() => toggle('goals', x)} /><span>{x}</span></label>)}</div></fieldset>
      <FormError message={error} />
      <button className="tc-btn tc-btn--primary" disabled={busy}>{busy ? 'Finding chefs…' : m ? 'Update my matches' : 'See my matches'}</button>
    </form>
    <div ref={results} style={{scrollMarginTop: 80}}>
      {m && (m.waitlisted
        ? <div className="card" style={{marginTop: 16}}><h2 className="t-title">We're not in {m.neighborhood} yet</h2><p className="muted" style={{margin: '8px 0 12px'}}>Join the waitlist and we'll email you when chefs cover your area.</p>
            <Link prefetch={false} href="/signin?new=1" className="tc-btn tc-btn--primary">Join the waitlist</Link></div>
        : !m.results.length ? <div style={{marginTop: 16}}><Empty title="No chefs fit yet">Try another service. Allergies always stay a hard filter.</Empty></div>
        : <div style={{marginTop: 24}}>
            <h2 className="t-title">Your matches</h2>
            <p className="muted" style={{margin: '4px 0 12px'}}>{q.allergies.length ? `Chefs who say they can cook around ${q.allergies.join(', ')}` : 'Chefs who fit your answers'} · {plural(q.people, 'person', 'people')} · prices include estimated groceries. You'll create a free account when you book.{q.other_allergies.trim() ? ` Each chef will see "${q.other_allergies.trim()}" and must confirm their menu avoids it.` : ''}</p>
            {wanted && !m.results.some((r: any) => r.chef.id === wanted) && <div style={{marginBottom: 12}}><CoverStatus tone="waiting" title="The chef you picked isn't a match for these answers">They may not cover your area or every allergy and diet you chose. Here are the chefs who do.</CoverStatus></div>}
            <div className="stack">{ordered.slice(0, 6).map((r: any, i: number) => <ChefMatch key={r.chef.id} r={r} m={m} best={i === 0 && r.chef.id !== wanted} chosen={!!wanted && r.chef.id === wanted} onGuest={book} />)}</div>
          </div>)}
    </div>
  </div>;
}
