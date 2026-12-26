import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, PageHeader } from '../components/ui'
import { useJourney } from '../demo/JourneyGuide'
import { JOURNEYS } from '../demo/journeys'

export function JourneysPage({ standalone }: { standalone?: boolean }) {
  const { start } = useJourney()
  const [failed, setFailed] = useState(false)
  const page = (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Guided journeys"
        subtitle="Each one signs you in as the right person, opens the page and shows what to press. All names and records are made up."
        actions={standalone && <Link to="/"><Button variant="secondary">Choose a user instead</Button></Link>}
      />
      {failed && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">The demo data has been changed too much to run this. Use Reset demo data on the sign-in page, then try again.</p>}
      <ol className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white shadow-sm">
        {JOURNEYS.map((j, i) => (
          <li key={j.id} className="flex flex-wrap items-center gap-x-5 gap-y-3 p-5">
            <span className="w-8 text-2xl font-semibold text-brand-600 tabular-nums">{i + 1}</span>
            <div className="min-w-60 flex-1">
              <h2 className="text-lg font-semibold">{j.title}</h2>
              <p className="mt-0.5 text-slate-700">{j.summary}</p>
              <p className="mt-1 text-sm text-slate-600">{j.who}, {j.steps.length} steps</p>
            </div>
            <Button data-journey={j.id} onClick={() => setFailed(!start(j.id))}>Start</Button>
          </li>
        ))}
      </ol>
    </div>
  )
  return standalone ? <div className="min-h-screen px-4 py-10">{page}</div> : page
}
