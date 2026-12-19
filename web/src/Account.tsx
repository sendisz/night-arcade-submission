import {useEffect,useState,type FormEvent} from 'react'
import {price} from './cart'
import {useResource} from './store'

export type User = {id:number;email:string}
export class ApiError extends Error {
  constructor(public status:number,message:string) { super(message) }
}
export async function post<T>(path:string,body:unknown):Promise<T> {
  const res=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
    .catch(()=>{throw new Error('Connection interrupted. Check your connection and retry.')})
  if(!res.ok){
    const data=await res.json().catch(()=>({}))
    throw new ApiError(res.status,data.error || 'The request could not be completed.')
  }
  return res.status===204 ? undefined as T : res.json()
}
export function SignInLink() {
  const next=location.pathname.slice(1)
  return <a className="buy" href={'/account?next='+encodeURIComponent(next)}>Sign in to continue</a>
}
export function Account({user}:{user:User|null}) {
  const [mode,setMode]=useState<'login'|'register'>('login')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const registering=mode==='register'
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields=new FormData(e.currentTarget)
    setBusy(true);setError('')
    try {
      await post('/api/auth/'+mode,{email:fields.get('email'),password:fields.get('password')})
      notifySessionChange()
      const next=new URLSearchParams(location.search).get('next') || 'orders'
      location.replace(/^(cart|orders(?:\/[1-9]\d*)?)$/.test(next)?'/'+next:'/orders')
    } catch(e){setError(e instanceof Error?e.message:'Could not sign in.');setBusy(false)}
  }
  async function signOut(){
    setBusy(true);setError('')
    try{await post('/api/auth/logout',{});notifySessionChange();location.replace('/account')}
    catch(e){setError(e instanceof Error?e.message:'Could not sign out.');setBusy(false)}
  }
  return <section className={'shop-page '+(user?'account-dashboard':'account-panel')}><h1>{user?'Your account':registering?'Create account':'Sign in'}</h1>
    {user?<div className="account-layout">
      <section className="panel profile" aria-labelledby="profile-title">
        <span className="avatar" aria-hidden="true">{Array.from(user.email.split('@')[0]).slice(0,2).join('').toUpperCase()}</span>
        <h2 id="profile-title">Profile</h2><dl><dt>Email address</dt><dd>{user.email}</dd></dl>
        <button className="sign-out" disabled={busy} onClick={signOut}>{busy?'Signing out…':'Sign out'}</button>
      </section>
      <section className="order-history" aria-labelledby="history-title"><h2 id="history-title">Order history</h2><OrderList/></section>
    </div>:
    <form className="panel account-form" onSubmit={submit}>
      <label>Email address<input name="email" type="email" autoComplete="email" required maxLength={254}/></label>
      <label>Password<input key={mode} name="password" type="password" autoComplete={registering?'new-password':'current-password'} required minLength={registering?10:undefined}/></label>
      {registering && <small>Use at least 10 characters, up to 72 bytes.</small>}
      <button className="buy" disabled={busy}>{busy?(registering?'Creating account…':'Signing in…'):registering?'Create account':'Sign in'}</button>
      <button className="text-button" type="button" disabled={busy} onClick={()=>{setMode(registering?'login':'register');setError('')}}>{registering?'Already registered? Sign in':'New here? Create an account'}</button>
    </form>}
    {error && <p role="alert">{error}</p>}
  </section>
}

type Receipt={id:number;createdAt:string;totalCents:number}
type ReceiptKey={title:string;seller:string;platform:string;region:string;priceCents:number;key:string}
function OrderDetail({id}:{id:string}){
  const {data,error,retry,status}=useResource<Receipt & {keys:ReceiptKey[]}>('/api/orders/'+id)
  if(status===401)return <><h1>Your order</h1><SignInLink/></>
  return <><a className="back" href="/orders">All orders</a><h1>Order #{id}</h1>
    {error?<p role="alert">{error} <button onClick={retry}>Retry</button></p>:!data?<p role="status">Loading receipt…</p>:
    <><p>{new Date(data.createdAt).toLocaleString()} · Demo payment · <strong>{price(data.totalCents)}</strong></p>
      <h2>Your demo keys</h2><ul className="receipt-list">{data.keys.map(k=><li className="panel" key={k.key}>
        <strong>{k.title}</strong><span>{k.seller} · {k.platform} · {k.region} · {price(k.priceCents)}</span>
        <code>{k.key}</code></li>)}</ul></>}
  </>
}
function OrderList(){
  const {data,error,retry,status}=useResource<Receipt[]>('/api/orders')
  if(status===401)return <SignInLink/>
  return <>{error?<p role="alert">{error} <button onClick={retry}>Retry</button></p>:!data?<p role="status">Loading orders…</p>:
    data.length?<ul className="receipt-list">{data.map(o=><li key={o.id}><a className="panel order-row" href={'/orders/'+o.id}>
      <strong>Order #{o.id}</strong><time>{new Date(o.createdAt).toLocaleDateString()}</time><b>{price(o.totalCents)}</b></a></li>)}</ul>:
    <div className="empty"><p>No orders yet.</p><a href="/store" className="buy">Browse games</a></div>}</>
}
export function Orders({user}:{user:User|null}){
  const id=location.pathname.split('/')[2]
  return <section className="shop-page">{!user?<><h1>Your orders</h1><SignInLink/></>:id?<OrderDetail id={id}/>:<><h1>Order history</h1><OrderList/></>}</section>
}
function notifySessionChange(){
  try {localStorage.setItem('night-arcade.session-change',crypto.randomUUID())} catch { /* Cookies still work without local storage. */ }
}
export function useSession(){
  const session=useResource<User|null>('/api/session')
  useEffect(()=>{
    const refresh=(e:PageTransitionEvent)=>{if(e.persisted)location.reload()}
    window.addEventListener('pageshow',refresh)
    const changed=(e:StorageEvent)=>{if(e.key==='night-arcade.session-change')location.reload()}
    window.addEventListener('storage',changed)
    return ()=>{window.removeEventListener('pageshow',refresh);window.removeEventListener('storage',changed)}
  },[])
  return session
}

