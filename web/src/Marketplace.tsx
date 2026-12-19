import { useState } from 'react'
import { ArrowRight, ChevronRight, Gamepad2, Grid2X2, Monitor, Percent, Sparkles, Tag, type LucideIcon } from 'lucide-react'
import { price } from './cart'
import { Status, useResource, type Game, type Offer } from './store'

type Section = {
  kind: 'featured' | 'promotions' | 'recommended' | 'deals' | 'arrivals'
  title: string
  games: Game[]
}
export type Facets = { platforms: string[]; regions: string[]; genres: {name: string; artwork: string}[] }
const shelfLinks = {
  deals: '/store?collection=deals',
  recommended: '/store?collection=recommended',
  arrivals: '/store?sort=newest',
}

function Discount({offer}: {offer: Offer}) {
  if (!offer.stock || !offer.originalCents) return null
  return <span className="discount">−{Math.round(100 * (1 - offer.priceCents / offer.originalCents))}%</span>
}

function PlatformIcon({platform}: {platform: string}) {
  const Icon = platform === 'Steam' ? Monitor : Gamepad2
  return <Icon size={16} aria-hidden="true"/>
}

export function GameCards({ games }: {games: Game[]}) {
  return <div className="grid">{games.map(game => {
    const best = game.offers[0]
    return <a className="card" key={game.slug} href={'/games/'+game.slug} aria-label={'Compare offers for ' + game.title}>
      <div className="card-art">
        <img src={game.artwork} alt="" loading="lazy" width="360" height="360"/>
        <Discount offer={best}/>
      </div>
      <div className="card-body">
        <div className="card-format"><PlatformIcon platform={best.platform}/>{best.platform} · {best.region}</div>
        <h3>{game.title}</h3>
        <div className="price">{best.stock > 0 ? <>
          <span>From {best.originalCents && <del aria-label="Previous price">{price(best.originalCents)}</del>}</span>
          <strong>{price(best.priceCents)}</strong>
        </> : <strong>Sold out</strong>}
          <ChevronRight size={18} aria-hidden="true"/>
        </div>
      </div>
    </a>
  })}</div>
}

function Featured({section}: {section: Section}) {
  const [index, setIndex] = useState(0)
  const game = section.games[index]
  const best = game.offers[0]
  return <section className="hero" aria-label={section.title}>
    <img key={game.slug} className="hero-art" src={game.banner || game.artwork} fetchPriority="high" alt=""/>
    <div className="hero-copy">
      <span className="kicker"><Sparkles size={16} aria-hidden="true"/>{section.title}</span>
      <h1>{game.title}</h1>
      <p>{game.description}</p>
      <a className="action" href={'/games/'+game.slug}>
        View offers <span>{best.stock ? 'from '+price(best.priceCents) : 'Sold out'}</span><ArrowRight size={17} aria-hidden="true"/>
      </a>
    </div>
    {section.games.length > 1 && <div className="pager" aria-label="Choose featured game">
      {section.games.map((pick, i) => <button key={pick.slug} aria-label={'Feature ' + pick.title} aria-pressed={i === index} onClick={() => setIndex(i)}><i/></button>)}
    </div>}
  </section>
}

function Promotions({section}: {section: Section}) {
  return <section className="promotions" aria-label={section.title}>
    {section.games.map(game => {
      const offer = game.offers[0]
      return <a key={game.slug} href={'/games/'+game.slug}>
        <img src={game.artwork} alt=""/>
        <div>
          <span className="kicker">{game.genre}</span>
          <h2>{game.title}</h2>
          <div className="promo-price"><Discount offer={offer}/>{offer.stock ? price(offer.priceCents) : 'Sold out'}</div>
        </div>
      </a>
    })}
  </section>
}

function BrowseBar({platforms}: {platforms: string[]}) {
  return <nav className="browse-bar" aria-label="Browse games">
    <div className="platforms">{platforms.map(platform => <a href={'/store?platform='+encodeURIComponent(platform)} key={platform}>
      <PlatformIcon platform={platform}/>{platform}
    </a>)}</div>
    <a className="deal-link" href={shelfLinks.deals}><Percent size={16} aria-hidden="true"/>Best deals</a>
    <a href={shelfLinks.arrivals}><Sparkles size={16} aria-hidden="true"/>New arrivals</a>
    <a href="/store?max=9.99"><Tag size={16} aria-hidden="true"/>Under €10</a>
    <a href="#genres"><Grid2X2 size={16} aria-hidden="true"/>Genres</a>
  </nav>
}

function ShelfTitle({title, href, icon: Icon}: {title: string; href: string; icon: LucideIcon}) {
  return <div className="shelf-heading">
    <h2><Icon size={22} aria-hidden="true"/>{title}</h2>
    <a href={href} aria-label={'View all · '+title}>View all <ChevronRight size={16} aria-hidden="true"/></a>
  </div>
}

export function Home() {
  const {data, error, retry} = useResource<Section[]>('/api/home')
  const filters = useResource<Facets>('/api/filters')
  if (!data || error) return <Status error={error} retry={retry} loading="Loading featured games and deals…"/>
  const sections = data.filter(section => section.games.length)
  const featured = sections.find(s => s.kind === 'featured')
  const promotions = sections.find(s => s.kind === 'promotions')
  const icons = {recommended: Gamepad2, deals: Tag, arrivals: Sparkles}
  return <>
    {filters.data && <BrowseBar platforms={filters.data.platforms}/>}
    {filters.error && <Status error={filters.error} retry={filters.retry}/>}
    <div className="showcase">
      {featured && <Featured section={featured}/>}
      {promotions && <Promotions section={promotions}/>}
    </div>
    {sections.map(({kind, title, games}) => {
      if (kind === 'featured' || kind === 'promotions') return null
      return <section className="shelf" key={kind} aria-label={title}>
        <ShelfTitle title={title} icon={icons[kind]} href={shelfLinks[kind]}/>
        <GameCards games={games}/>
      </section>
    })}
    {filters.data && <section id="genres" className="shelf">
      <ShelfTitle title="Browse by genre" href="/store" icon={Grid2X2}/>
      <div className="genres">{filters.data.genres.map(genre =>
        <a key={genre.name} href={'/store?genre='+encodeURIComponent(genre.name)}>
          <img loading="lazy" src={genre.artwork} alt=""/><span>{genre.name}</span>
        </a>)}
        <a href="/store">All games <ArrowRight size={18} aria-hidden="true"/></a>
      </div>
    </section>}
  </>
}

export function Footer() {
  return <footer><div className="wrap">
    <div className="footer-brand"><a className="brand" href="/"><i className="mark" aria-hidden="true"><i/><i/><i/></i>Night Arcade</a>
      <p>Demo marketplace · Fictional game keys</p>
    </div>
    <div><h2>Explore</h2><a href="/store">All games</a><a href={shelfLinks.deals}>Best deals</a><a href={shelfLinks.arrivals}>New arrivals</a></div>
    <div><h2>Shopping</h2><a href="/cart">Your cart</a><a href="/account">My account</a><a href="/orders">Orders and keys</a></div>
  </div></footer>
}
