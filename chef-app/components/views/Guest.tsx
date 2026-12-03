'use client';
import {useEffect, useRef, useState} from 'react';
import {useRouter} from 'next/navigation';
import {Leaf, Repeat2, UserRoundCheck} from 'lucide-react';
import {api, formData, useApp} from '../lib';
import {Button, Field, Loading} from '../ui';
import {DemoAccounts} from '../App';

export function Landing() {
  const {boot, run, refresh, toast} = useApp();
  const router = useRouter();
  const [accounts, setAccounts] = useState<any[]>([]);
  const [sent, setSent] = useState(false);
  useEffect(() => { if (boot.demo) api('accounts').then(setAccounts).catch(() => {}); }, [boot.demo]);
  const signInAs = async (id: string) => { await run(() => api('session', {method: 'POST', body: {user_id: id}})); await refresh(); router.push('/'); };

  return <div className="landing">
    <section className="hero-band">
      <p className="t-caption" style={{textTransform: 'uppercase'}}>Personal chefs · San Francisco pilot</p>
      <h1 className="t-display-xl" style={{marginTop: 12}}>Same chef every week. A backup when they can't.</h1>
      <p className="t-body muted" style={{marginTop: 16, maxWidth: '46ch'}}>Tidy matches your household with a vetted personal chef in Noe Valley, Glen Park or Bernal Heights, and keeps a second chef briefed on your kitchen in case the first can't come.</p>
      <ul className="promise">
        <li><Leaf className="tc-icon" aria-hidden="true" /><span>Matched on your allergies, diet and the dishes each chef has actually cooked for families like yours.</span></li>
        <li><Repeat2 className="tc-icon" aria-hidden="true" /><span>Weekly meal prep, ingredient prep, prep plus dinner, or a one-off event.</span></li>
        <li><UserRoundCheck className="tc-icon" aria-hidden="true" /><span>If your chef cancels, a pre-briefed backup steps in at the same price. No charge unless a chef is confirmed.</span></li>
      </ul>
    </section>
    <section className="card">
      <h2 className="t-title">Sign in</h2>
      {sent ? <p className="t-body" style={{marginTop: 12}}>If that email has an account, a sign-in link is on its way. It works once and expires soon.</p> :
        <form style={{marginTop: 16}} onSubmit={async e => {
          e.preventDefault();
          const r = await run(() => api('auth/link', {method: 'POST', body: formData(e.currentTarget)})).catch(() => null);
          if (!r) return;
          if (r.link) router.push(new URL(r.link).pathname); else setSent(true);
        }}>
          <Field label="Email"><input type="email" name="email" required maxLength={120} autoComplete="email" /></Field>
          <button className="tc-btn tc-btn--primary" style={{width: '100%'}}>Email me a sign-in link</button>
          <p className="muted" style={{fontSize: 14, marginTop: 8}}>No password. The link works once.</p>
        </form>}
      {boot.demo && accounts.length > 0 && <><div className="divider">or try a pilot account (fictional)</div><DemoAccounts accounts={accounts} onPick={signInAs} /></>}
      <div className="divider">new to Tidy</div>
      <form onSubmit={async e => {
        e.preventDefault();
        const r = await run(() => api('accounts', {method: 'POST', body: formData(e.currentTarget)})).catch(() => null);
        if (!r) return;
        if (r.check_email) { setSent(true); toast('Check your email for a sign-in link.'); return; }
        await refresh(); toast('Welcome to Tidy.'); router.push('/');
      }}>
        <div className="grid2">
          <Field label="Your name"><input type="text" name="name" required maxLength={80} autoComplete="name" /></Field>
          <Field label="Email"><input type="email" name="email" required maxLength={120} autoComplete="email" /></Field>
        </div>
        <fieldset><legend>I'm joining as</legend><div className="choice-cards">
          <label className="choice"><input type="radio" name="role" value="household" defaultChecked /><div><strong>A household</strong><span>Find a chef for your family.</span></div></label>
          <label className="choice"><input type="radio" name="role" value="chef" /><div><strong>A chef</strong><span>Cook for families near you.</span></div></label>
        </div></fieldset>
        <button className="tc-btn tc-btn--secondary" style={{width: '100%'}}>Create account</button>
      </form>
    </section>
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
    <p className="muted" style={{marginTop: 8}}>{failed} Ask for a new one below.</p><Button kind="primary" onClick={() => router.replace('/')}>Get a new link</Button></div>;
  return <Loading />;
}
