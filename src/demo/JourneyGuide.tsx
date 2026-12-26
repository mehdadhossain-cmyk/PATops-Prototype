import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button, cx } from '../components/ui'
import { ROLE_LABEL } from '../data/types'
import { useDb } from '../store/db'
import { castFor, JOURNEYS, type Cast } from './journeys'

interface Running { id: string; step: number; cast: Cast }
interface Ctx { start: (id: string) => boolean; running: Running | null }
const JourneyContext = createContext<Ctx>({ start: () => false, running: null })
// eslint-disable-next-line react-refresh/only-export-components
export const useJourney = () => useContext(JourneyContext)

const KEY = 'patops-journey'
const read = (): Running | null => {
  try {
    const r = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Running | null
    return r && JOURNEYS.some((j) => j.id === r.id && j.steps[r.step]) ? r : null
  } catch {
    return null
  }
}

/** Runs a guided journey: signs in as the right person, opens the page and outlines what to look at. */
export function JourneyProvider({ children }: { children: ReactNode }) {
  const { db, me, login } = useDb()
  const navigate = useNavigate()
  const [running, setRunning] = useState<Running | null>(read)

  const go = useCallback((r: Running | null) => {
    setRunning(r)
    try {
      if (r) sessionStorage.setItem(KEY, JSON.stringify(r))
      else sessionStorage.removeItem(KEY)
    } catch { /* storage blocked: the journey still works until the page is reloaded */ }
    if (!r) return
    const step = JOURNEYS.find((j) => j.id === r.id)!.steps[r.step]
    login(r.cast[step.as])
    navigate(step.path(r.cast))
    window.scrollTo(0, 0)
  }, [login, navigate])

  const start = useCallback((id: string) => {
    const cast = castFor(db)
    if (!cast) return false
    go({ id, step: 0, cast })
    return true
  }, [db, go])

  // After a reload the sign-in is lost but the journey is not, so sign back in.
  useEffect(() => {
    if (running && !me) login(running.cast[JOURNEYS.find((j) => j.id === running.id)!.steps[running.step].as])
    // Only when the app opens; "Switch user" ends the journey below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const value = useMemo(() => ({ start, running }), [start, running])
  return (
    <JourneyContext.Provider value={value}>
      {children}
      {running && me && <Guide key={`${running.id}-${running.step}`} running={running} go={go} />}
    </JourneyContext.Provider>
  )
}

function Guide({ running, go }: { running: Running; go: (r: Running | null) => void }) {
  const { db, me } = useDb()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const journey = JOURNEYS.find((j) => j.id === running.id)!
  const step = journey.steps[running.step]
  const last = running.step === journey.steps.length - 1
  const done = step.done?.(db, running.cast) ?? false
  const person = db.users.find((u) => u.id === running.cast[step.as])
  const away = pathname + search !== step.path(running.cast) || me?.id !== person?.id

  // Leaves room at the end of the page and in forms, so the bar never hides a button.
  useEffect(() => {
    document.documentElement.classList.add('guided')
    return () => document.documentElement.classList.remove('guided')
  }, [])

  return (
    <>
      {!away && !done && step.target && <Outline target={step.target} />}
      <aside data-guide className="fixed inset-x-0 bottom-0 z-[60] border-t-4 border-brand-600 bg-white shadow-[0_-8px_24px_rgba(15,23,42,0.18)] print:hidden" aria-label="Guided journey">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-8 gap-y-3 px-4 py-4 sm:px-6">
          <div className="min-w-60 flex-1" aria-live="polite">
            <p className="text-sm text-slate-600">{journey.title}, step {running.step + 1} of {journey.steps.length}. Signed in as {person?.name}, {person && ROLE_LABEL[person.role]}.</p>
            <h2 className="mt-1 text-lg font-semibold">{step.title}{step.done && <span className={cx('ml-3 text-sm font-medium', done ? 'text-emerald-700' : 'text-amber-800')}>{done ? '✓ Saved. Press Next.' : 'Your turn'}</span>}</h2>
            <p className="max-w-3xl text-[15px] leading-relaxed">{step.text(running.cast, db)}</p>
            {away && <button type="button" className="text-sm text-brand-600 hover:underline" onClick={() => go(running)}>Go back to this step</button>}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={() => { go(null); navigate('/demo') }} aria-label="End the journey">End</Button>
            {running.step > 0 && <Button variant="secondary" onClick={() => go({ ...running, step: running.step - 1 })}>Back</Button>}
            <Button data-guide-next onClick={() => { if (last) { go(null); navigate('/demo') } else go({ ...running, step: running.step + 1 }) }}>{last ? 'Finish' : 'Next'}</Button>
          </div>
        </div>
      </aside>
    </>
  )
}

/** Draws a line around the part of the screen the step is about, and keeps up when the page moves. */
function Outline({ target }: { target: string }) {
  const [box, setBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null)
  useEffect(() => {
    let scrolled = false
    const find = () => [...document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`)].find((e) => e.offsetParent !== null)
    const place = () => {
      const el = find()
      // A form open on top of the page is what the viewer should look at.
      if (!el || document.querySelector('[role="dialog"]')) return setBox(null)
      if (!scrolled) {
        scrolled = true
        const r = el.getBoundingClientRect()
        if (r.top < 0 || r.bottom > window.innerHeight - 190) el.scrollIntoView({ block: r.height > window.innerHeight * 0.4 ? 'start' : 'center' })
      }
      const r = el.getBoundingClientRect()
      setBox((b) => (b && b.top === r.top && b.left === r.left && b.width === r.width && b.height === r.height ? b : { top: r.top, left: r.left, width: r.width, height: r.height }))
    }
    place()
    const t = setInterval(place, 200)
    window.addEventListener('scroll', place, true)
    return () => { clearInterval(t); window.removeEventListener('scroll', place, true) }
  }, [target])
  if (!box) return null
  return <div aria-hidden className="pointer-events-none fixed z-40 rounded-lg ring-3 ring-amber-400 print:hidden" style={{ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12 }} />
}
