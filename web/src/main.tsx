import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/barlow-condensed/700-italic.css'
import './style.css'
import './commerce.css'

import {Status,useResource,type Game} from './store'
import {useCart,price} from './cart'
import {Product} from './Product'
import {ShoppingCart} from './ShoppingCart'
import {Account,Orders,useSession} from './Account'

type Section = { kind: 'featured' | 'deals' | 'arrivals'; title: string; games: Game[] }
type Facets = { platforms: string[]; regions: string[] }
const params = new URLSearchParams(location.search)
const isStore = location.pathname === '/store'
const value = (name: string) => params.get(name) || ''

function Search() {
  return <form className="search" action="/store" role="search">
    <input type="search" name="q" defaultValue={value('q')} aria-label="Search games by title" placeholder="Search games by title" maxLength={150}/>
    <button type="submit" aria-label="Search"><span aria-hidden="true" className="lens"/></button>
  </form>
}

function GameCards({ games }: {games: Game[]}) {
  return <div className="grid">{games.map(game => {
    const best = game.offers[0]
    return <a className="card" key={game.slug} href={'/games/'+game.slug} aria-label={'Compare offers for ' + game.title}>
      <div className="card-art"><img src={game.artwork} alt="" loading="lazy" width="360" height="360" />
        {best.stock > 0 && best.originalCents && best.originalCents > best.priceCents &&
          <span className="discount">−{Math.round(100 * (1 - best.priceCents / best.originalCents))}%</span>}
      </div>
      <div className="card-body"><small>{game.genre}</small><h3>{game.title}</h3>
        <p className="card-format">{best.platform} · {best.region}</p>
        <div className="price">{best.stock > 0 ? <><span>From</span><strong>{price(best.priceCents)}</strong>
          {best.originalCents && <del aria-label="Previous price">{price(best.originalCents)}</del>}</> : <strong>Sold out</strong>}
        </div>
      </div>
    </a>
  })}</div>
}

function Featured({section}: {section: Section}) {
  const [index, setIndex] = useState(0)
  const game = section.games[index]
  return <section className="hero" aria-label={section.title}>
    <img className="hero-art" src={game.banner || game.artwork} alt=""/>
    <div className="hero-copy"><span className="kicker chip">{section.title}</span>
      <h1>{game.title}</h1><p>{game.description}</p>
      <a className="action" href={'/games/'+game.slug}>View offers <span>{game.offers[0].stock ? 'from '+price(game.offers[0].priceCents) : 'Sold out'}</span></a>
    </div>
    {section.games.length > 1 && <div className="pager" aria-label="Choose featured game">
      {section.games.map((pick, i) => <button key={pick.slug} aria-label={'Feature ' + pick.title} aria-pressed={i === index} onClick={() => setIndex(i)}><i/></button>)}
    </div>}
  </section>
}

function Home() {
  const {data, error, retry} = useResource<Section[]>('/api/home')
  if (!data || error) return <Status error={error} retry={retry} loading="Loading featured games and deals…"/>
  return <>{data.filter(section => section.games.length > 0).map(section =>
    section.kind === 'featured' ? <Featured key={section.kind} section={section}/> :
      <section className="shelf" key={section.kind} aria-labelledby={'title-' + section.kind}>
        <h2 id={'title-' + section.kind}>{section.title}</h2>
        <GameCards games={section.games}/>
      </section>
  )}</>
}

function Filters({options}: {options: Facets}) {
  return <form className="filters" action="/store">
    <input type="hidden" name="q" value={value('q')}/>
    <label>Platform<select name="platform" defaultValue={value('platform')}><option value="">All platforms</option>
      {options.platforms.map(p => <option key={p}>{p}</option>)}</select></label>
    <label>Region<select name="region" defaultValue={value('region')}><option value="">All regions</option>
      {options.regions.map(r => <option key={r}>{r}</option>)}</select></label>
    <label>Min price (€)<input type="number" step=".01" min="0" name="min" defaultValue={value('min')} placeholder="0.00"/></label>
    <label>Max price (€)<input type="number" step=".01" min="0" name="max" defaultValue={value('max')} placeholder="Any"/></label>
    <label>Sort by<select name="sort" defaultValue={value('sort') || 'relevance'}>
      <option value="relevance">Relevance</option><option value="price-asc">Price · low to high</option>
      <option value="price-desc">Price · high to low</option><option value="title">Title · A–Z</option><option value="newest">Newest first</option>
    </select></label>
    <button className="apply" type="submit">Apply</button><a href="/store">Reset</a>
  </form>
}

function Catalog() {
  const apiParams = new URLSearchParams(params)
  for (const bound of ['min', 'max']) {
    const raw = value(bound)
    if (raw) apiParams.set(bound, /^\d+(?:\.\d{1,2})?$/.test(raw) ? String(Math.round(Number(raw) * 100)) : 'invalid')
  }
  const filters = useResource<Facets>('/api/filters')
  const listing = useResource<Game[]>('/api/games?' + apiParams)
  return <section id="catalog" aria-labelledby="catalog-title">
    <div className="catalog-head"><div className="title-line"><h1 id="catalog-title">{value('q') ? 'Search results' : 'Game catalog'}</h1>
      {listing.data && <span className="count">{listing.data.length} {listing.data.length === 1 ? 'game' : 'games'}</span>}</div></div>
    {value('q') && <p className="query-label">Matching “{value('q')}”</p>}
    {filters.data ? <Filters options={filters.data}/> : <Status error={filters.error} retry={filters.retry}/>}
    {!listing.data || listing.error ? <Status error={listing.error} retry={listing.retry}/> : listing.data.length > 0 ?
      <GameCards games={listing.data}/> : <div className="empty" role="status"><h2>No games match this search.</h2><p>Try a shorter title or clear your filters.</p><a className="buy" href="/store">Browse all games</a></div>}
  </section>
}

function App() {
  const cart=useCart()
  const session=useSession()
  const accountPage=location.pathname==='/account'
  const ordersPage=/^\/orders(?:\/[^/]+)?$/.test(location.pathname)
  const cartPage=location.pathname==='/cart'
  const homePage=location.pathname==='/'
  const slug=location.pathname.match(/^\/games\/([^/]+)$/)?.[1]
  const count=cart.items.reduce((sum,i)=>sum+i.quantity,0)
  useEffect(()=>{
    const title=isStore?'Game catalog':cartPage?'Your cart':accountPage?'Account':ordersPage?'Your orders':slug?'Game details':homePage?'Game marketplace':'Page not found'
    document.title=title+' · Night Arcade'
  },[cartPage,accountPage,ordersPage,slug,homePage])
  function content(){
    if(accountPage || ordersPage){
      if(session.error || session.data===undefined)return <Status error={session.error} retry={session.retry} loading="Checking your session…"/>
      return accountPage ? <Account user={session.data}/> : <Orders user={session.data}/>
    }
    if(slug)return <Product slug={slug} cart={cart}/>
    if(cartPage)return <ShoppingCart cart={cart} user={session.data} sessionError={session.error} retrySession={session.retry}/>
    if(isStore)return <Catalog/>
    if(homePage)return <Home/>
    return <section className="shop-page"><h1>Page not found</h1><p className="empty">This link doesn’t lead to a store page. <a className="back" href="/store">Browse games</a></p></section>
  }
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <header><nav className="wrap" aria-label="Main navigation">
      <a className="brand" href="/" aria-label="Night Arcade home"><i className="mark" aria-hidden="true"><i/><i/><i/></i>Night Arcade</a>
      <a className="navlink" href="/store" aria-current={isStore ? 'page' : undefined}>Game store</a>
      <Search/>
      <a className="account-link" aria-current={accountPage?'page':undefined} href="/account">{session.data===null?'Sign in':'Account'}</a>
      <a className="cart-link" aria-current={cartPage?'page':undefined} href="/cart" aria-label={'Cart, '+count+(count===1 ? ' item' : ' items')}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2 4h3l2.2 11h11l2.2-8H6"/><circle cx="9" cy="19" r="1"/><circle cx="18" cy="19" r="1"/></svg>
        <span>Cart</span><b className={count ? 'badge filled' : 'badge'}>{count}</b>
      </a>
    </nav></header>
    <main className="wrap" id="main">{cart.storageError && <p role="alert">{cart.storageError}</p>}
      {content()}</main>
  </>
}
createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>)
