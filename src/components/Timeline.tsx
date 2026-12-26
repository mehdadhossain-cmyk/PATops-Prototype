import { useMemo, useState } from 'react'
import { fmtDate, fmtDateTime, userName } from '../data/logic'
import { fullTimeline, TIMELINE_LABEL, type TimelineKind } from '../data/timeline'
import { useDb } from '../store/db'
import { Badge, Button, Empty, Select } from './ui'

const tone: Record<TimelineKind, 'slate' | 'blue' | 'green' | 'amber' | 'red' | 'purple'> = { contact: 'blue', absence: 'red', risk: 'amber', support: 'green', wellbeing: 'purple', submission: 'amber', finance: 'slate', result: 'green' }

export function StudentRecord({ studentId, all }: { studentId: string; all?: boolean }) {
  const { db, me } = useDb()
  const [kind, setKind] = useState<TimelineKind | ''>('')
  const [limit, setLimit] = useState(25)
  const items = useMemo(() => fullTimeline(db, studentId, me), [db, studentId, me])
  const rows = items.filter((i) => !kind || i.kind === kind)
  const shown = all ? rows : rows.slice(0, limit)
  return (
    <div>
      {!all && (
        <Select aria-label="Show" value={kind} onChange={(e) => setKind(e.target.value as TimelineKind | '')} className="mb-3 sm:w-auto!">
          <option value="">Everything ({items.length})</option>
          {(Object.keys(TIMELINE_LABEL) as TimelineKind[]).map((k) => <option key={k} value={k}>{TIMELINE_LABEL[k]} ({items.filter((i) => i.kind === k).length})</option>)}
        </Select>
      )}
      {rows.length === 0 ? <Empty>Nothing recorded.</Empty> : (
        <ol className="divide-y divide-slate-100 text-sm">
          {shown.map((i) => (
            <li key={`${i.kind}-${i.id}`} className="grid gap-x-4 gap-y-1 py-2.5 sm:grid-cols-[9rem_8rem_1fr]">
              <span className="text-slate-500">{i.at.length > 10 ? fmtDateTime(i.at) : fmtDate(i.at)}</span>
              <span><Badge tone={tone[i.kind]}>{TIMELINE_LABEL[i.kind]}</Badge></span>
              <span><span className="font-medium">{i.title}</span>{i.detail && <span className="block text-slate-700">{i.detail}</span>}{i.by && <span className="block text-xs text-slate-500">{userName(db, i.by)}</span>}</span>
            </li>
          ))}
        </ol>
      )}
      {!all && rows.length > limit && <Button variant="secondary" className="mt-3" onClick={() => setLimit(limit + 50)}>Show more ({rows.length - limit} remaining)</Button>}
    </div>
  )
}
