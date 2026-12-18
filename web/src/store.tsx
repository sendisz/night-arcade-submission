import {useEffect,useState} from 'react'

export type Offer = { id: number; seller: string; platform: string; region: string; priceCents: number; stock: number; originalCents: number | null }
export type Game = { slug: string; title: string; genre: string; description: string; artwork: string; overview: string; playMode: string; banner?: string; offers: Offer[] }

export function useResource<T>(path: string) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [status,setStatus]=useState(0)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    async function read() {
      setError('')
      setStatus(0)
      try {
        const response = await fetch(path, { signal: controller.signal })
        if (!response.ok) {
          if(!controller.signal.aborted)setStatus(response.status)
          const body=await response.json().catch(()=>({}))
          throw new Error(body.error || 'The store is temporarily unavailable. Try again.')
        }
        const result = await response.json()
        if (!controller.signal.aborted) setData(result)
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error && !(e instanceof TypeError) ? e.message : 'Couldn’t reach Night Arcade. Check your connection and try again.')
      }
    }
    void read()
    return () => controller.abort()
  }, [path, attempt])
  return { data, error, status, retry: () => setAttempt(n => n + 1) }
}

export function Status({error, retry,loading='Loading…'}: {error: string; retry: () => void;loading?:string}) {
  return error ? <div className="notice" role="alert"><p>{error}</p><button onClick={retry}>Retry</button> <a href="/store">Browse games</a></div>
    : <p className="notice loading" role="status">{loading}</p>
}

