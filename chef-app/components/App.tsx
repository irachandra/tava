'use client';
import Link from './AppLink';
import {usePathname, useRouter} from 'next/navigation';
import {useEffect} from 'react';
import {Bell} from 'lucide-react';
import {AppProvider, useApp, api, timeOf, dateLabel, rememberReturn, initials} from './lib';
import {Avatar, Button, Empty, Loading} from './ui';
import {Landing, LoginLink, BrowseChefs, SignIn, CookPage, GuestStart} from './views/Guest';
import {Details, HouseholdHome, Match, Playbook} from './views/Household';
import {ChefHome, Availability, ChefProfile} from './views/Chef';
import {OpsHome} from './views/Ops';
import {Feed, PublicChef} from './views/Feed';
import {Visit} from './views/Visit';
import {BRAND} from '../lib/domain.mjs';

const NAV: Record<string, [string, string][]> = {
  household: [['/', 'My kitchen'], ['/match', 'Find a chef'], ['/playbook', 'Playbook'], ['/feed', 'Feed']],
  chef: [['/', 'Schedule'], ['/availability', 'Availability'], ['/profile', 'Profile'], ['/feed', 'Feed']],
  ops: [['/', 'Operations'], ['/feed', 'Feed']],
  guest: [['/', 'Home'], ['/chefs', 'Browse chefs'], ['/cook', 'For chefs']],
};

// The provider and header live in the root layout, so they persist across navigations: state, the toast and
// bootstrap data survive route changes and only the page body re-renders.
export function AppShell({children}: {children: React.ReactNode}) {
  return <AppProvider><Shell>{children}</Shell></AppProvider>;
}

// The page body for the current URL.
export default function RouteView() {
  const {boot} = useApp();
  const path = usePathname() || '/';
  if (!boot) return <Loading />;
  if (boot.error) return <Empty page title={`We couldn't load ${BRAND.name}`}>{boot.error}</Empty>;
  return <Route path={path} role={boot.user?.role || 'guest'} />;
}

function Shell({children}: {children: React.ReactNode}) {
  const {boot} = useApp();
  const path = usePathname() || '/';
  const role = boot?.user?.role || 'guest';
  useEffect(() => { window.scrollTo(0, 0); }, [path]);
  return <>
    <a className="sr-only" href="#main">Skip to content</a>
    <header className="topbar"><div className="topbar__in">
      <Link prefetch={false} href="/" className="logo" aria-label={`${BRAND.name} home`}><picture><source srcSet={BRAND.logoReversed} media="(prefers-color-scheme: dark)" /><img src={BRAND.logo} alt={BRAND.name} width={97} height={36} /></picture></Link>
      <nav className="nav" aria-label="Main">{NAV[role].map(([href, label]) =>
        <Link prefetch={false} key={href} href={href} aria-current={(href === '/' ? path === '/' : path.startsWith(href)) ? 'page' : undefined}>{label}</Link>)}</nav>
      {boot && !boot.error && (boot.user ? <Account /> : <GuestActions path={path} />)}
    </div></header>
    <main id="main" className="page">{children}</main>
  </>;
}

function Route({path, role}: {path: string, role: string}) {
  let [, a = '', b = ''] = path.split('/');
  if ((a === 'signin' || a === 'join') && role !== 'guest') a = '';   // already signed in: go home
  if (a === 'login') return <LoginLink token={b} />;
  if (a === 'feed') return <Feed />;
  if (a === 'chef' && b) return <PublicChef id={b} />;
  if (a === 'chefs') return <BrowseChefs />;
  if (a === 'cook') return <CookPage />;
  if (a === 'start') return role === 'household' ? <Match /> : <GuestStart />;
  if ((a === 'signin' || a === 'join') && role === 'guest') return <SignIn key={a} chef={a === 'join'} />;
  if (a === 'visit' && b) return role === 'guest' ? <SignInFirst path={path} /> : <Visit id={b} />;
  const views: Record<string, Record<string, () => React.ReactNode>> = {
    guest: {'': () => <Landing />},
    household: {'': () => <HouseholdHome />, match: () => <Match />, playbook: () => <Playbook />, details: () => <Details />},
    chef: {'': () => <ChefHome />, availability: () => <Availability />, profile: () => <ChefProfile />},
    ops: {'': () => <OpsHome />},
  };
  const view = views[role][a];
  if (view) return <>{view()}</>;
  return role === 'guest' && ['match', 'playbook', 'details', 'availability', 'profile'].includes(a) ? <SignInFirst path={path} />
    : <Empty page title="Page not found" action={<Link prefetch={false} className="tc-btn tc-btn--secondary" href="/">Go home</Link>}>That link may be old or mistyped.</Empty>;
}

function GuestActions({path}: {path: string}) {
  if (path === '/signin' || path === '/join') return null;
  return <div className="guest-actions">
    <Link prefetch={false} href="/cook" className="guest-actions__cook">Become a chef</Link>
    <Link prefetch={false} href="/signin" className="tc-btn tc-btn--secondary tc-btn--sm">Sign in</Link>
  </div>;
}

function SignInFirst({path}: {path: string}) {
  // Come back here after signing in (same browser).
  return <Empty page title="Sign in to see this" action={<Link prefetch={false} className="tc-btn tc-btn--primary" href="/signin" onClick={() => rememberReturn(path)}>Sign in</Link>}>Visits and plans are private to you and your chef.</Empty>;
}

function Account() {
  const {boot, openModal, closeModal, refresh, run, toast} = useApp();
  const router = useRouter();
  const u = boot.user;
  if (!u) return null;
  const notifications = async () => {
    const list = await run(() => api('notifications'));
    openModal({title: 'Notifications', body: list.length ? <div>{list.map((n: any) => <div key={n.id} className={'notif' + (n.read_at ? '' : ' unread')}>
      <strong>{n.title}</strong><p>{n.body}</p>
      <span className="muted" style={{fontSize: 13}}>{dateLabel(n.created_at.slice(0, 10))}, {timeOf(n.created_at)}{n.visit_id && <> · <Link prefetch={false} href={`/visit/${n.visit_id}`} onClick={closeModal}>Open visit</Link></>}</span>
    </div>)}</div> : <p className="muted">Nothing yet.</p>});
    await api('notifications/read', {method: 'POST', body: {}}).catch(() => {});
    refresh();
  };
  const menu = async () => {
    const accounts = boot.demo ? await api('accounts').catch(() => []) : [];
    const switchTo = async (id: string) => { await run(() => api('session', {method: 'POST', body: {user_id: id}})); closeModal(); await refresh(); router.push('/'); };
    openModal({title: u.name, body: <div className="stack">
      <p className="muted">{({household: 'Household', chef: 'Chef', ops: 'Operations'} as any)[u.role]} · {u.email}</p>
      {u.role === 'household' && <Button kind="secondary" onClick={() => { closeModal(); router.push('/details'); }}>Your details: allergies, address, household</Button>}
      <p className="muted" style={{fontSize: 14}}>Questions or a problem with a visit? Open the visit and use "Allergy or safety problem" or "Report an issue".</p>
      {boot.demo && <DemoAccounts accounts={accounts} onPick={switchTo} />}
      <Button kind="secondary" onClick={async () => { await api('session', {method: 'DELETE'}); closeModal(); await refresh(); toast('Signed out.'); router.push('/'); }}>Sign out</Button>
    </div>});
  };
  return <div className="account">
    <button className="icon-btn" aria-label={`Notifications${boot.unread ? `, ${boot.unread} unread` : ''}`} onClick={notifications}>
      <Bell className="tc-icon" aria-hidden="true" />{boot.unread > 0 && <span className="count">{boot.unread}</span>}</button>
    <button className="me" aria-label={`${initials(u.name)}: account menu for ${u.name}`} onClick={menu}><Avatar name={u.name} size={36} ring={false} /></button>
  </div>;
}

export function DemoAccounts({accounts, onPick}: {accounts: any[], onPick: (id: string) => void}) {
  const groups: [string, string][] = [['household', 'Households'], ['chef', 'Chefs'], ['ops', 'Operations']];
  return <div className="demo-accounts">{groups.map(([r, label]) => <div key={r}><h3>{label}</h3><div className="row">
    {accounts.filter(a => a.role === r).map(a => <Button key={a.id} small onClick={() => onPick(a.id)}>{a.name}</Button>)}</div></div>)}</div>;
}
