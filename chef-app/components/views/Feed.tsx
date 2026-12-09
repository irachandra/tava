'use client';
import Link from '../AppLink';
import {useEffect, useState} from 'react';
import {Check, ChevronLeft} from 'lucide-react';
import {TIERS, CUISINES, DIETS, money, quote} from '../../lib/domain.mjs';
import {api, hood, plural, useApp, useLoad, rememberReturn, track, searchPeople} from '../lib';
import {Allergen, Avatar, Card, Empty, Field, LinkButton, Loading, PriceLine, ReviewQuote, Stars, TrustBadges} from '../ui';
import {lastBrowseUrl} from './Guest';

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
        <div className={'post__tile ' + tile(p.dish_name || p.caption) + (p.photo ? ' post__tile--photo' : '')}>{p.photo && <img className="post__img" src={p.photo} alt={p.dish_name || 'Dish photo'} loading="lazy" />}{p.verified ? <span className="tc-badge" style={{position: 'absolute', top: 12, left: 12}}><Check className="tc-icon-sm" aria-hidden="true" />Verified visit</span> : null}
          <div><h2 className="post__title">{p.dish_name || 'From the kitchen'}</h2><span style={{fontSize: 13, opacity: .85}}>{p.cuisine || ''}</span></div></div>
        <div className="post__body"><p style={{margin: 0}}>{p.caption}</p>
          <Link prefetch={false} href={`/chef/${p.chef_id}`} className="post__chef-link">{p.chef_name} · {hood(p.home_neighborhood)}</Link></div></article>)}</div>}
  </>;
}

export function PublicChef({id}: {id: string}) {
  const {boot} = useApp();
  const [c, error] = useLoad(() => api('chefs/' + id), [id]);
  useEffect(() => { track('chef_profile_view', {chef_id: id}); }, [id]);
  if (error) return <Empty page title="Chef not found">{error}</Empty>;
  if (!c) return <Loading />;
  const mainTier = c.tiers.includes('meal_prep') ? 'meal_prep' : c.tiers[0];
  const guestPeople = boot.household?.people || searchPeople();
  const book = <div className="chef-book">
    {mainTier && <PriceLine q={quote({tier: mainTier, groceryMode: 'chef_shops', people: guestPeople, hourlyRate: c.hourly_rate, reliability: true})} note={`for ${plural(guestPeople, 'person', 'people')}, ${(TIERS as any)[mainTier].name.toLowerCase()}`} />}
    {boot.user?.role === 'household' && <LinkButton href={`/match?chef=${c.id}`} kind="primary">See times and book</LinkButton>}
    {!boot.user && <div className="row"><Link prefetch={false} href={`/start?chef=${c.id}`} className="tc-btn tc-btn--primary" onClick={() => rememberReturn(`/match?chef=${c.id}`)}>Book a trial visit</Link><span className="muted" style={{fontSize: 14}}>Check you're a fit and see times first. No account needed until you book.</span></div>}
  </div>;
  return <>
    <Link prefetch={false} href={lastBrowseUrl()} className="back"><ChevronLeft className="tc-icon-sm" aria-hidden="true" />All chefs</Link>
    <div className="cols">
      <Card><div className="row" style={{gap: 16}}><Avatar name={c.name} size={72} ring={false} photo={c.photo} />
        <div><h1 className="t-display">{c.name}</h1><p className="muted" style={{margin: 0}}>{money(c.hourly_rate)}/hr · {c.neighborhoods.map(hood).join(', ')}</p></div></div>
        {book}
        <p className="t-body" style={{margin: '16px 0'}}>{c.bio}</p>
        <TrustBadges chef={c} stats={c.stats} />
        <div className="metrics" style={{marginTop: 16, gridTemplateColumns: 'repeat(3, 1fr)'}}>
          <div className="metric"><strong>{c.stats.completed}</strong><span>{c.stats.completed === 1 ? 'Visit completed' : 'Visits completed'}</span></div>
          <div className="metric"><strong><Stars rating={c.stats.rating} /></strong><span>{plural(c.stats.reviews, 'review')}</span></div>
          <div className="metric"><strong>{c.stats.cancelled}</strong><span>{c.stats.cancelled === 1 ? 'Call-out' : 'Call-outs'}</span></div></div>
        <div className="field__label" style={{marginTop: 16}}>Services</div><p style={{margin: '4px 0 0'}}>{c.tiers.map((t: string) => (TIERS as any)[t].name).join(' · ')}</p>
        {c.diets.length > 0 && <><div className="field__label" style={{marginTop: 12}}>Diets</div><div className="row" style={{marginTop: 6}}>{c.diets.map((d: string) => <Allergen key={d} name={d} />)}</div></>}
        {c.allergy_safe.length > 0 && <><div className="field__label" style={{marginTop: 12}}>Allergies the chef says they can cook around</div><div className="row" style={{marginTop: 6}}>{c.allergy_safe.map((d: string) => <Allergen key={d} name={d} />)}</div>
          <p className="muted" style={{fontSize: 13, margin: '6px 0 0'}}>Chef-reported. Tava hasn't verified this yet, so tell your chef about every allergy before each visit.</p></>}

      </Card>
      <div className="stack">
        {c.reviews?.length > 0 && <Card><h2 className="section-title">What clients say</h2><div className="stack" style={{gap: 12}}>{c.reviews.map((r: any, i: number) => <ReviewQuote key={i} r={r} />)}</div>
          <p className="muted" style={{fontSize: 13, marginTop: 8}}>Only from completed visits, shown with the client's permission.</p></Card>}
        <Card><h2 className="section-title">Dishes</h2>
          {c.dishes.some((d: any) => d.photo) && <div className="dish-gallery">{c.dishes.filter((d: any) => d.photo).slice(0, 6).map((d: any) => <figure key={d.id}><img src={d.photo} alt={d.name} loading="lazy" /><figcaption>{d.name}</figcaption></figure>)}</div>}
          <ul className="list list--flush">{c.dishes.map((d: any) => <li key={d.id}><strong>{d.name}</strong> {d.times_cooked > 0 && <span className="tc-badge"><Check className="tc-icon-sm" aria-hidden="true" />Cooked on {d.times_cooked} Tava {d.times_cooked === 1 ? 'visit' : 'visits'}</span>}
          <div className="muted" style={{fontSize: 13}}>{d.cuisine}{d.allergens.length ? ` · contains ${d.allergens.join(', ')}` : ''}</div></li>)}</ul></Card>
      </div>
    </div>
  </>;
}
