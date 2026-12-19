import { useEffect, useState } from 'react'
import { price, quote, type Cart, type Item, type Quote } from './cart'

import {Checkout} from './Checkout'
import type {User} from './Account'
import {Status} from './store'

export function ShoppingCart({cart,user,sessionError,retrySession}: {cart: Cart;user:User|null|undefined;sessionError:string;retrySession:()=>void}) {
  const [verified,setVerified] = useState<{items:Item[];quote:Quote}>()
  const result = verified?.items === cart.items ? verified.quote : undefined
  const [error,setError] = useState('')
  const [attempt,setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setVerified(undefined)
    setError('')
    if (cart.items.length) quote(cart.items,controller.signal)
      .then(data => { if (!controller.signal.aborted) setVerified({items:cart.items,quote:data}) })
      .catch(e => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
  },[cart.items,attempt])
  function quantity(id: number, n: number) {
    cart.save(cart.items.map(i => i.offerId === id ? {...i,quantity:n} : i))
  }
  return <section className="shop-page"><a className="back" href="/store">Game store</a>
    <h1>Your cart</h1>
    {!cart.items.length ? <div className="empty"><p>Your cart is empty.</p><a className="buy" href="/store">Browse games</a></div> :
      error ? <div className="notice" role="alert">{error} <button onClick={() => setAttempt(n => n+1)}>Retry</button></div> :
      !result ? <p role="status">Checking prices and stock…</p> :
      <div className="basket"><ul className="basket-lines">{result.items.map(line => {
        const remove=() => cart.save(cart.items.filter(i => i.offerId!==line.offerId))
        return <li key={line.offerId}>
          {line.artwork && <img src={line.artwork} alt=""/>}
          <div className="item-info">
            {line.slug ? <a href={'/games/'+line.slug}><strong>{line.title}</strong></a> : <strong>Unavailable offer #{line.offerId}</strong>}
            {line.seller && <small>{line.seller} · {line.platform} · {line.region}</small>}
            {line.slug && <span>{price(line.priceCents)} per key</span>}
            {line.issue==='price' && <p role="status">Price changed to {price(line.priceCents)}. <button onClick={() => cart.save(cart.items.map(i => i.offerId===line.offerId ? {...i,expectedPriceCents:line.priceCents} : i))}>Accept price</button></p>}
            {line.issue==='stock' && <p role="status">{line.stock ? 'Only '+line.stock+' keys available.' : 'This offer is sold out.'} {line.stock>0 && <button onClick={() => quantity(line.offerId,line.stock)}>Use {line.stock}</button>}</p>}
            {line.issue==='removed' && <p role="status">The seller has withdrawn this offer.</p>}
            <div className="line-actions">
              <div className="stepper" role="group" aria-label={'Quantity for '+(line.title || 'unavailable offer')}>
                <button aria-label={'Decrease quantity for '+line.seller} disabled={line.quantity<=1} onClick={() => quantity(line.offerId,line.quantity-1)}>−</button>
                <span>{line.quantity}</span>
                <button aria-label={'Increase quantity for '+line.seller} disabled={line.quantity>=Math.min(99,line.stock)} onClick={() => quantity(line.offerId,line.quantity+1)}>+</button>
              </div>
              <button className="remove" onClick={remove}>Remove</button>
            </div>
          </div>
          {!line.issue && <b className="line-price">{price(line.subtotalCents)}</b>}
        </li>
      })}</ul>
      <aside className="summary"><h2>Order summary</h2><p>{cart.items.reduce((n,i)=>n+i.quantity,0)} digital keys</p>
        <div className="sum-total"><span>Total</span><strong>{result.valid ? price(result.totalCents) : 'Pending review'}</strong></div>
        {!result.valid && <p>Review the flagged offers to confirm your total.</p>}
        {sessionError ? <Status error={sessionError} retry={retrySession}/> :
          <Checkout key={user?.id ?? 'guest'} cart={cart} user={user} valid={result.valid} refresh={()=>setAttempt(n=>n+1)}/>}
        <a className="continue-shopping" href="/store">Continue shopping</a>
      </aside></div>}
  </section>
}
