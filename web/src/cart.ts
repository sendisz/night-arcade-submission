import { useEffect, useState } from 'react'

export type Item = { offerId: number; quantity: number; expectedPriceCents: number }
export type Line = Pick<Item,'offerId'|'quantity'> & { title: string; slug: string; artwork: string; seller: string; platform: string; region: string; stock: number; priceCents: number; subtotalCents: number; issue?: 'removed' | 'stock' | 'price' }
export type Quote = { items: Line[]; totalCents: number; valid: boolean }
const key = 'night-arcade.cart.v1'

function readItems(): Item[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) || '[]')
    if (!Array.isArray(saved)) return []
    const ids = new Set<number>()
    return saved.filter(i => {
      if (!i || !Number.isSafeInteger(i.offerId) || i.offerId < 1 || i.offerId > 2147483647 || ids.has(i.offerId) ||
        !Number.isInteger(i.quantity) || i.quantity < 1 || i.quantity > 99 ||
        !Number.isSafeInteger(i.expectedPriceCents) || i.expectedPriceCents < 0) return false
      ids.add(i.offerId)
      return true
    }).slice(0,100).map(({offerId,quantity,expectedPriceCents}) => ({offerId,quantity,expectedPriceCents}))
  } catch { return [] }
}

export function useCart() {
  const [items,setItems] = useState(readItems)
  const [storageError,setStorageError] = useState('')
  useEffect(() => {
    const sync = () => setItems(readItems())
    const onStorage = (event: StorageEvent) => { if (!event.key || event.key === key) sync() }
    const onShow = (event: PageTransitionEvent) => { if (event.persisted) sync() }
    window.addEventListener('storage',onStorage)
    window.addEventListener('pageshow',onShow)
    return () => { window.removeEventListener('storage',onStorage); window.removeEventListener('pageshow',onShow) }
  },[])
  function save(next: Item[]) {
    try {
      const current = readItems()
      if (JSON.stringify(current) !== JSON.stringify(items)) {
        setItems(current)
        setStorageError('Your cart changed in another tab. Review it and try again.')
        return false
      }
      localStorage.setItem(key,JSON.stringify(next))
      setItems(next)
      setStorageError('')
      return true
    } catch { setStorageError('Your browser couldn’t save the cart. Enable local storage and try again.'); return false }
  }
  return {items,save,storageError}
}
export type Cart = ReturnType<typeof useCart>
export async function quote(items: Item[], signal?: AbortSignal): Promise<Quote> {
  const response = await fetch('/api/cart/quote',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items}),signal})
  if (!response.ok) throw new Error('Couldn’t verify these offers. Please retry.')
  return response.json()
}
export const price = (cents: number) => currency.format(cents / 100)
const currency = new Intl.NumberFormat('en-IE',{style:'currency',currency:'EUR'})
