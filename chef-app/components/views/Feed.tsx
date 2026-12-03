'use client';
import Link from '../AppLink';
import {useState} from 'react';
import {Check, ChevronLeft} from 'lucide-react';
import {TIERS, CUISINES, DIETS, money} from '../../lib/domain.mjs';
import {api, hood, useApp, useLoad} from '../lib';
import {Allergen, Avatar, Card, Empty, Field, LinkButton, Loading, Stars, TrustBadges} from '../ui';

const tile = (s: string) => 'tile-' + ([...String(s)].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 6);

export function Feed() {
  const {cache} = useApp();
  const [f, setF] = useState(() => cache.feed || {cuisine: '', diet: ''});
  const [posts, error] = useLoad(() => api(`feed?cuisine=${encodeURIComponent(f.cuisine)}&diet=${encodeURIComponent(f.diet)}`), [f.cuisine, f.diet]);
  const set = (p: any) => { const n = {...f, ...p}; cache.feed = n; setF(n); };
  return <>
    <div className="page-head"><div><h1 className="t-display">Cooked this week</h1><p>Verified posts come from real visits, shared with the household's consent.</p></div>
      <div className="row">
        <label><span className="sr-only">Cuisine</span><select value={f.cuisine} onChange={e => set({cuisine: e.target.value})}><option value="">All cuisines</option>{CUISINES.map((c: string) => <option key={c}>{c}</option>)}</select></label>
        <label><span className="sr-only">Diet</span><select value={f.diet} onChange={e => set({diet: e.target.value})}><option value="">All diets</option>{DIETS.map((c: string) => <option key={c}>{c}</option>)}</select></label>
      </div></div>
    {error ? <Empty title="Couldn't load the feed">{error}</Empty> : !posts ? <Loading /> : !posts.length ? <Empty title="Nothing here yet">Try another filter.</Empty> :
      <div className="feed">{posts.map((p: any) => <article key={p.id} className="card post">
        <div className={'post__tile ' + tile(p.dish_name || p.caption)}>{p.verified ? <span className="tc-badge" style={{position: 'absolute', top: 12, left: 12}}><Check className="tc-icon-sm" aria-hidden="true" />Verified visit</span> : null}
          <div><h3>{p.dish_name || 'From the kitchen'}</h3><span style={{fontSize: 13, opacity: .85}}>{p.cuisine || ''}</span></div></div>
        <div className="post__body"><p style={{margin: 0}}>{p.caption}</p>
          <Link prefetch={false} href={`/chef/${p.chef_id}`} style={{fontWeight: 650}}>{p.chef_name} · {hood(p.home_neighborhood)}</Link></div></article>)}</div>}
  </>;
}

export function PublicChef({id}: {id: string}) {
  const {boot} = useApp();
  const [c, error] = useLoad(() => api('chefs/' + id), [id]);
  if (error) return <Empty title="Chef not found">{error}</Empty>;
  if (!c) return <Loading />;
  return <>
    <Link prefetch={false} href="/chefs" className="back"><ChevronLeft className="tc-icon-sm" aria-hidden="true" />All chefs</Link>
    <div className="cols">
      <Card><div className="row" style={{gap: 16}}><Avatar name={c.name} size={64} ring={false} />
        <div><h1 className="t-display">{c.name}</h1><p className="muted" style={{margin: 0}}>{money(c.hourly_rate)}/hr · {c.neighborhoods.map(hood).join(', ')}</p></div></div>
        <p className="t-body" style={{margin: '16px 0'}}>{c.bio}</p>
        <TrustBadges chef={c} stats={c.stats} />
        <div className="metrics" style={{marginTop: 16, gridTemplateColumns: 'repeat(3, 1fr)'}}>
          <div className="metric"><strong>{c.stats.completed}</strong><span>Visits completed</span></div>
          <div className="metric"><strong><Stars rating={c.stats.rating} /></strong><span>{c.stats.reviews} reviews</span></div>
          <div className="metric"><strong>{c.stats.cancelled}</strong><span>Call-outs</span></div></div>
        <div className="field__label" style={{marginTop: 16}}>Services</div><p style={{margin: '4px 0 0'}}>{c.tiers.map((t: string) => (TIERS as any)[t].name).join(' · ')}</p>
        {c.diets.length > 0 && <><div className="field__label" style={{marginTop: 12}}>Diets</div><div className="row" style={{marginTop: 6}}>{c.diets.map((d: string) => <Allergen key={d} name={d} />)}</div></>}
        {c.allergy_safe.length > 0 && <><div className="field__label" style={{marginTop: 12}}>Trained for allergy-safe kitchens</div><div className="row" style={{marginTop: 6}}>{c.allergy_safe.map((d: string) => <Allergen key={d} name={d} state="safe" />)}</div></>}
        {boot.user?.role === 'household' && <div style={{marginTop: 20}}><LinkButton href="/match" kind="primary">See if we match</LinkButton></div>}
        {!boot.user && <div className="row" style={{marginTop: 20}}><LinkButton href="/signin?new=1" kind="primary">Book a trial dinner</LinkButton><span className="muted" style={{fontSize: 14}}>Free account. You approve the menu first.</span></div>}
      </Card>
      <Card><h2 className="section-title">Dishes</h2><ul className="list list--flush">{c.dishes.map((d: any) => <li key={d.id}><strong>{d.name}</strong> {d.times_cooked > 0 && <span className="tc-badge"><Check className="tc-icon-sm" aria-hidden="true" />{d.times_cooked}×</span>}
        <div className="muted" style={{fontSize: 13}}>{d.cuisine}{d.allergens.length ? ` · contains ${d.allergens.join(', ')}` : ''}</div></li>)}</ul></Card>
    </div>
  </>;
}
