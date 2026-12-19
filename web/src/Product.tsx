import {useState} from 'react'
import {price, quote, type Cart} from './cart'
import {useResource, Status, type Game, type Offer} from './store'

export function Product({slug,cart}: {slug:string;cart:Cart}) {
  const {data:game,error,retry}=useResource<Game>('/api/games/'+slug)
  const [busy,setBusy]=useState(false)
  const [feedback,setFeedback]=useState('')
  if (!game || error) return <Status error={error} retry={retry}/>
  async function add(offer:Offer) {
    setBusy(true)
    setFeedback('')
    try {
      const current=cart.items.find(i=>i.offerId===offer.id)
      const line={offerId:offer.id,quantity:(current?.quantity || 0)+1,expectedPriceCents:current?.expectedPriceCents ?? offer.priceCents}
      if (line.quantity>99) {setFeedback('The maximum quantity per offer is 99.');return}
      if (!current && cart.items.length>=100) {setFeedback('Your cart is full. Remove an offer to add another.');return}
      const checked=await quote([line])
      if (!checked.valid) {
        const item=checked.items[0]
        setFeedback(item.issue==='price' ? 'The price changed. Review your cart or refresh this game before adding.' : 'This quantity is no longer available from '+offer.seller+'.')
        retry()
        return
      }
      const next=current ? cart.items.map(i=>i.offerId===line.offerId ? line : i) : [...cart.items,line]
      if (cart.save(next)) setFeedback('Added one key from '+offer.seller+'.')
    } catch {setFeedback('Couldn’t check this offer. Try adding it again.')}
    finally {setBusy(false)}
  }
  return <article className="shop-page">
    <a className="back" href="/store">Game store</a>
    <div className="product-intro"><img className="box-art" src={game.artwork} alt={game.title+' cover'}/>
      <div><span className="kicker">{game.genre}</span><h1>{game.title}</h1>
        <p className="lead">{game.description}</p><p>{game.overview}</p>
        <dl className="facts"><div><dt>Play mode</dt><dd>{game.playMode}</dd></div><div><dt>Format</dt><dd>Digital game key</dd></div></dl>
      </div>
    </div>
    <section className="product-offers" aria-labelledby="offers-heading"><h2 id="offers-heading">Seller offers</h2>
      <p>Choose the platform and activation region for your account.</p>
      <ul className="comparison">{game.offers.map(offer=><li key={offer.id}>
        <div><strong>{offer.seller}</strong><small>{offer.platform} · {offer.region}</small></div>
        <span className={'stock'+(offer.stock>0?'':' sold-out')}>{offer.stock>0 ? offer.stock+' available' : 'Sold out'}</span>
        <div className="offer-price">{offer.originalCents && <del>{price(offer.originalCents)}</del>} <b>{price(offer.priceCents)}</b></div>
        <button className="buy" aria-label={'Add offer from '+offer.seller} disabled={busy || offer.stock===0} onClick={()=>add(offer)}>Add to cart</button>
      </li>)}</ul>
      <div aria-live="polite" className="cart-notice">{feedback && <>{feedback} <a href="/cart">View cart</a></>}</div>
    </section>
    <section className="activation"><h2>Activation information</h2>
      <p>Each key is for the platform shown beside its seller. A Europe offer requires a European account region. Global offers support all regions in this demo.</p>
      <p>Steam keys use “Activate a Product on Steam”. Xbox and PlayStation keys use the redeem-code option in the corresponding store. Night Arcade issues demo keys for this assignment.</p>
    </section>
  </article>
}
