import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'

const base=new URL(process.argv[2] || 'http://127.0.0.1:8080')
const raceStock=process.argv.includes('--race-stock')
const local=['127.0.0.1','localhost','[::1]'].includes(base.hostname)
async function request(path,{body,cookie,headers={}}={}){
  return fetch(new URL(path,base),{
    method:body===undefined?'GET':'POST',
    headers:{...(body===undefined?{}:{'Content-Type':'application/json',Origin:base.origin}),...(cookie?{Cookie:cookie}:{}),...headers},
    body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(90000)
  })
}
async function expectStatus(path,status,options){
  const res=await request(path,options)
  assert.equal(res.status,status,path)
  return res
}
const signup=()=>({email:'qa-'+randomUUID()+'@example.invalid',password:randomUUID()})
const cookieFrom=response=>response.headers.get('set-cookie').split(';')[0]
const alice=signup()
const registration=await expectStatus('/api/auth/register',201,{body:alice})
const attrs=registration.headers.get('set-cookie')
assert.ok(attrs.includes('HttpOnly') && attrs.includes('SameSite=Lax'))
if(base.protocol==='https:')assert.ok(attrs.startsWith('__Host-') && attrs.includes('; Secure'))
const initial=cookieFrom(registration)
await expectStatus('/api/auth/register',409,{body:{...alice,email:alice.email.toUpperCase()}})
await expectStatus('/api/auth/login',401,{body:{...alice,password:randomUUID()}})
const login=await expectStatus('/api/auth/login',200,{cookie:initial,body:alice})
const owner=cookieFrom(login)
assert.ok(initial!==owner)
assert.equal(await (await request('/api/session',{cookie:initial})).json(),null)
assert.equal((await (await request('/api/session',{cookie:owner})).json()).email,alice.email)
const bob=cookieFrom(await expectStatus('/api/auth/register',201,{body:signup()}))
await expectStatus('/api/orders',401)
await expectStatus('/api/checkout',401,{body:{}})
await expectStatus('/api/auth/logout',403,{cookie:owner,body:{},headers:{Origin:'https://example.invalid','Sec-Fetch-Site':'cross-site'}})
console.log('PASS registration, login, session rotation, cookie attributes, cross-site request rejection and guest restrictions.')

const games=await (await request('/api/games')).json()
const game=games.find(g=>g.offers.some(o=>o.stock>=2))
const offer=game.offers.reduce((a,b)=>a.stock>b.stock?a:b)
const line={offerId:offer.id,quantity:2,expectedPriceCents:offer.priceCents}
const stock=async()=> (await (await request('/api/games/'+game.slug)).json()).offers.find(o=>o.id===offer.id).stock
const attempt=(items=[line],payment='approve')=>({attempt:randomUUID(),items,payment})
const buy=(body,cookie=owner)=>request('/api/checkout',{body,cookie})
const expectBuy=async(body,status)=>assert.equal((await buy(body)).status,status)
await expectBuy({...attempt(),accountId:(await (await request('/api/session',{cookie:bob})).json()).id},409)
await expectBuy(attempt([line],'decline'),402)
await expectBuy(attempt([{...line,expectedPriceCents:line.expectedPriceCents+1}]),409)
await expectBuy(attempt([{...line,quantity:offer.stock+1}]),409)
await expectBuy(attempt([line,{...line,offerId:2147483647}]),409)
assert.equal(await stock(),offer.stock)
assert.deepEqual(await (await request('/api/orders',{cookie:owner})).json(),[])
const checkout=attempt()
const responses=await Promise.all([buy(checkout),buy(checkout)])
assert.deepEqual(responses.map(r=>r.status).sort(),[200,201])
const [first,replay]=await Promise.all(responses.map(r=>r.json()))
assert.equal(first.id,replay.id)
await expectBuy({...checkout,items:[{...line,quantity:1}]},409)
assert.equal(await stock(),offer.stock-line.quantity)
const path='/api/orders/'+first.id
const privileged=await expectStatus(path,200,{cookie:owner})
assert.ok(privileged.headers.get('cache-control').includes('no-store'))
const receipt=await privileged.json()
assert.equal(receipt.totalCents,line.quantity*line.expectedPriceCents)
assert.equal(receipt.keys.length,line.quantity)
assert.equal(new Set(receipt.keys.map(k=>k.key)).size,line.quantity)
assert.ok(receipt.keys.every(k=>k.key.startsWith('DEMO-') && k.seller===offer.seller && k.priceCents===line.expectedPriceCents))
assert.equal((await (await request('/api/orders',{cookie:owner})).json()).length,1)
assert.deepEqual(await (await request('/api/orders',{cookie:bob})).json(),[])
await expectStatus(path,404,{cookie:bob})
await expectStatus(path,401)
console.log('PASS declined payment, stale price, insufficient stock, atomic multi-line rejection, concurrent replay, unique keys, totals and order ownership.')

if(raceStock){
  // On the public demo, pick the smallest overlapping purchases that leave stock for visitors.
  const listings=await (await request('/api/games')).json()
  const candidates=listings.flatMap(g=>g.offers.map(o=>({...o,slug:g.slug})))
  const candidate=candidates.filter(o=>local ? o.stock>0 && o.stock<=99 : o.stock>=3 && o.stock<=7)
    .sort((a,b)=>a.stock-b.stock)[0]
  assert.ok(candidate,'No suitable offer for the stock race')
  const quantity=local?candidate.stock:Math.floor(candidate.stock/2)+1
  const racingLine={offerId:candidate.id,quantity,expectedPriceCents:candidate.priceCents}
  const results=await Promise.all([buy(attempt([racingLine])),buy(attempt([racingLine]),bob)])
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409])
  const updated=await (await request('/api/games/'+candidate.slug)).json()
  assert.equal(updated.offers.find(o=>o.id===candidate.id).stock,candidate.stock-quantity)
  console.log('PASS competing buyers: one fulfilled, one rejected. Purchased copies in race:',quantity)
}
for(const cookie of [owner,bob]){
  await expectStatus('/api/auth/logout',204,{cookie,body:{}})
  await expectStatus('/api/orders',401,{cookie})
}
console.log('PASS logout revokes the stored sessions.')

