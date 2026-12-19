import {useState} from 'react'
import {ApiError,post,SignInLink,type User} from './Account'
import {price,type Cart,type Item} from './cart'

type Payment='approve'|'decline'
type Attempt={attempt:string;items:Item[];payment:Payment;accountId?:number}
const storageKey=(user:User)=>'night-arcade.checkout.'+user.id

function readAttempt(key:string):Attempt|null|'damaged' {
  const raw=localStorage.getItem(key)
  if(raw===null)return null
  try{
    const saved=JSON.parse(raw)
    if(typeof saved?.attempt==='string' && ['approve','decline'].includes(saved.payment) &&
      Array.isArray(saved.items) && saved.items.length && saved.items.every((i:Item)=>
        i && Number.isSafeInteger(i.offerId) && Number.isInteger(i.quantity) && i.quantity>0 &&
        Number.isSafeInteger(i.expectedPriceCents) && i.expectedPriceCents>=0))return saved
  }catch{ /* Show explicit recovery before creating another purchase. */ }
  return 'damaged'
}

export function Checkout({cart,user,valid,refresh}:{cart:Cart;user:User|null|undefined;valid:boolean;refresh:()=>void}){
  const [payment,setPayment]=useState<Payment>('approve')
  const [busy,setBusy]=useState(false)
  const [feedback,setFeedback]=useState<{title:string;message:string}>()
  const [pending,setPending]=useState<Attempt|null|'damaged'>(() => {
    try{return user?readAttempt(storageKey(user)):null}catch{return null}
  })
  if(user===undefined)return <p>Checking your session…</p>
  if(!user)return <SignInLink/>
  const key=storageKey(user)
  const accountId=user.id
  if(pending==='damaged')return <div className="checkout" role="alert">
    <p>Your browser couldn’t read the saved checkout. Check <a href="/orders">order history</a> before starting again.</p>
    <button className="text-button" onClick={()=>{localStorage.removeItem(key);setPending(null)}}>Clear damaged checkout</button>
  </div>
  async function purchase(){
    if(busy)return
    setBusy(true);setFeedback(undefined)
    try{
      // Keep the original payload until a definitive server response, including across reloads.
      const request=await navigator.locks.request(key,()=>{
        const saved=readAttempt(key)
        if(saved==='damaged'){setPending(saved);return null}
        if(saved)return saved
        if(!valid || !cart.save(cart.items))return null
        const fresh:Attempt={attempt:crypto.randomUUID(),accountId,items:cart.items,payment}
        localStorage.setItem(key,JSON.stringify(fresh))
        return fresh
      })
      if(!request)return
      setPending(request)
      const order=await post<{id:number}>('/api/checkout',request)
      if(JSON.stringify(request.items)===JSON.stringify(cart.items))cart.save([])
      localStorage.removeItem(key)
      location.assign('/orders/'+order.id)
    }catch(e){
      if(e instanceof ApiError && [400,402,409].includes(e.status)){
        localStorage.removeItem(key);setPending(null)
        if(e.status===409)refresh()
      }
      setFeedback({
        title:e instanceof ApiError && e.status===402?'Payment declined':'Checkout needs attention',
        message:e instanceof Error?e.message:'Could not confirm payment. Retry to check the same purchase.',
      })
    }finally{setBusy(false)}
  }
  return <div className="checkout">
    <label>Simulated payment<select value={pending?.payment||payment} disabled={busy||!!pending} onChange={e=>setPayment(e.target.value as Payment)}>
      <option value="approve">Approve demo payment</option><option value="decline">Decline demo payment</option>
    </select></label>
    <p>No money is charged. Each copy comes with a fictional demo key.</p>
    {pending && !busy && <p role="status">Your earlier checkout for {price(pending.items.reduce((sum,i)=>sum+i.expectedPriceCents*i.quantity,0))} still needs confirmation. Retry to retrieve or complete that order.</p>}
    <button className="buy" disabled={busy||(!valid&&!pending)} onClick={purchase}>{busy?'Processing…':pending?'Retry pending checkout':'Place demo order'}</button>
    {feedback && <div className="checkout-error" role="alert">
      <strong>{feedback.title}</strong><p>{feedback.message} {feedback.message.includes('Sign in') && <SignInLink/>}</p>
    </div>}
  </div>
}

