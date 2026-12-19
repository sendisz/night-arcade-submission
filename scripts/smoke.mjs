import assert from 'node:assert/strict'

const base = new URL(process.argv[2] || 'http://127.0.0.1:8080')
async function get(path) {
  const response = await fetch(new URL(path, base), { signal: AbortSignal.timeout(90000) })
  assert.equal(response.status, 200, path)
  return response
}

assert.equal((await (await get('/api/health')).json()).status, 'ok')
const home = await get('/')
assert.match(home.headers.get('cache-control') || '', /no-store/)
const html = await home.text()
assert.match(html, /Night Arcade/)
for (const [, path] of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) {
  assert.match((await get(path)).headers.get('cache-control') || '', /immutable/)
}
const games = await (await get('/api/games')).json()
const featured = await (await get('/api/featured')).json()
assert.equal(games.length, 24)
assert.equal(new Set(games.map(game => game.slug)).size, 24)
assert.equal(featured.length, 1)
assert.ok(games.some(game => game.slug === featured[0].slug))
await get(featured[0].banner)
const sellers = new Set()
const ids = new Set()
for (const game of games) {
  await get(game.artwork)
  assert.equal(new Set(game.offers.map(offer => offer.seller)).size, 3)
  assert.deepEqual(game.offers.map(o=>o.id), [...game.offers].sort((a,b)=>
    Number(b.stock>0)-Number(a.stock>0) || a.priceCents-b.priceCents || a.id-b.id).map(o=>o.id))
  for (const offer of game.offers) {
    assert.ok(offer.platform && offer.region)
    assert.ok(Number.isInteger(offer.priceCents) && offer.priceCents>=0)
    assert.ok(!ids.has(offer.id))
    ids.add(offer.id)
    sellers.add(offer.seller)
  }
}
assert.equal(sellers.size, 3)
assert.equal(ids.size, 72)
assert.equal((await fetch(new URL('/api/missing', base))).status, 404)
console.log('PASS: database health, cache headers, artwork, 24 games, 3 sellers, 72 ordered offers, API 404.')

const json = async path => (await get(path)).json()
assert.match(await (await get('/store?q=orbit')).text(), /Night Arcade/)
const sections = await json('/api/home')
assert.deepEqual(sections.map(s => s.kind), ['featured', 'promotions', 'recommended', 'deals', 'arrivals'])
for (const section of sections) assert.ok(section.title && section.games.length > 1)
for (const game of sections[0].games) {
  assert.ok(game.banner && game.banner !== game.artwork)
  await get(game.banner)
}
for (const section of sections.filter(s => ['recommended','deals'].includes(s.kind))) {
  const all = await json('/api/games?collection=' + section.kind)
  assert.deepEqual(all.slice(0, section.games.length), section.games)
}
assert.ok(sections.find(s => s.kind === 'deals').games.every(g => g.offers[0].originalCents > g.offers[0].priceCents))
const facets = await json('/api/filters')
assert.deepEqual(facets.platforms, ['PlayStation', 'Steam', 'Xbox'])
assert.deepEqual(facets.regions, ['Europe', 'Global'])
assert.deepEqual(facets.genres.map(g => g.name), [...new Set(games.map(g => g.genre))].sort())
const cozy = await json('/api/games?genre=Cozy%20sim&platform=Xbox')
assert.ok(cozy.length && cozy.every(game => game.genre === 'Cozy sim' && game.offers.every(o => o.platform === 'Xbox')))
for (const term of ['Midnight Overdrive', 'overdr', 'midnigt', 'midnight overdrvie']) {
  const found = await json('/api/games?q=' + encodeURIComponent(term))
  assert.equal(found[0]?.slug, 'midnight-overdrive', term)
}
const range = await json('/api/games?platform=Steam&region=Europe&min=1000&max=1500&sort=price-desc')
assert.ok(range.length > 1)
for (const game of range) assert.ok(game.offers.every(o =>
  o.platform === 'Steam' && o.region === 'Europe' && o.priceCents >= 1000 && o.priceCents <= 1500))
const priced = games => games.filter(g=>g.offers[0].stock>0).map(g=>g.offers[0].priceCents)
const prices = priced(range)
assert.deepEqual(prices, [...prices].sort((a,b) => b-a))
const asc = priced(await json('/api/games?sort=price-asc'))
assert.deepEqual(asc, [...asc].sort((a,b) => a-b))
const titles = (await json('/api/games?sort=title')).map(g => g.title)
assert.deepEqual(titles, [...titles].sort())
const arrivals = sections.find(s => s.kind === 'arrivals').games
assert.deepEqual((await json('/api/games?sort=newest')).slice(0,arrivals.length), arrivals)
assert.deepEqual(await json('/api/games?platform=Xbox&region=Europe'), [])
assert.deepEqual(await json('/api/games?q=zzzzzz'), [])
for (const invalid of ['collection=invalid','min=201&max=200','max=-1','sort=zzz','min=foo','q='+'a'.repeat(151)]) {
  assert.equal((await fetch(new URL('/api/games?' + invalid,base))).status,400)
}
console.log('PASS: backend homepage sections, deep link, search ranking, typos, partial titles, price bounds, platform, region, four sort modes, empty results and invalid parameters.')

const game = await json('/api/games/midnight-overdrive')
assert.ok(game.overview && game.playMode && game.offers.every(o => Number.isInteger(o.stock)))
for (const path of ['/games/midnight-overdrive','/cart']) assert.match(await (await get(path)).text(), /Night Arcade/)
assert.equal((await fetch(new URL('/api/games/not-a-demo-game',base))).status,404)
const eligible=games.find(g=>g.offers.filter(o=>o.stock>=2).length>=2)
assert.ok(eligible,'The quote smoke test needs two in-stock offers.')
const [first,second] = eligible.offers.filter(o=>o.stock>=2)
const quote = items => fetch(new URL('/api/cart/quote',base),{
  method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({items})
})
assert.equal((await fetch(new URL('/api/cart/quote',base),{method:'POST',body:'{}'})).status,415)
const missing=await fetch(new URL('/missing-store-page',base),{headers:{Accept:'text/html'}})
assert.equal(missing.status,404)
assert.match(await missing.text(),/Night Arcade/)
assert.match(missing.headers.get('content-security-policy') || '',/frame-ancestors 'none'/)
const line = (offer,quantity) => ({offerId:offer.id,quantity,expectedPriceCents:offer.priceCents})
const chosen = line(second,2)
const valid = await (await quote([line(first,1),chosen])).json()
assert.ok(valid.valid)
assert.equal(valid.items[1].seller,second.seller)
assert.equal(valid.items[1].subtotalCents,second.priceCents*2)
assert.equal(valid.totalCents,first.priceCents+second.priceCents*2)
for (const [item,issue] of [[{...chosen,expectedPriceCents:0},'price'],[line(second,second.stock+1),'stock'],[{...chosen,offerId:2147483647},'removed']]) {
  const result=await (await quote([item])).json()
  assert.equal(result.valid,false)
  assert.equal(result.items[0].issue,issue)
  assert.equal(result.totalCents,0)
}
assert.deepEqual(await (await quote([])).json(),{items:[],totalCents:0,valid:true})
for(const invalid of [[chosen,chosen],[{...chosen,quantity:0}],[{...chosen,quantity:100}],[{...chosen,quantity:1.5}],[{...chosen,totalCents:1}]]) {
  assert.equal((await quote(invalid)).status,400)
}
console.log('PASS: product details and direct links, selected sellers, integer totals, stale prices, insufficient stock, removed offers, empty and malformed carts.')
