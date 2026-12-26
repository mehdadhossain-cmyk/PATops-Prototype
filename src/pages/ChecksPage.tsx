import { useMemo, useState } from 'react'
import { CheckTable } from '../components/Checks'
import { Card, PageHeader, Progress, Select } from '../components/ui'
import { CHECKS, CHECK_LABEL, isMissed, visibleChecks } from '../data/checks'
import { localDate, plusDays } from '../data/dates'
import { seesAllCampuses } from '../data/logic'
import type { CheckKind } from '../data/types'
import { useDb } from '../store/db'

export function ChecksPage() {
  const { db, me } = useDb()
  const [kind, setKind] = useState<CheckKind | ''>('')
  const [campus, setCampus] = useState('')
  const all = useMemo(() => {
    if (!me) return []
    const campusOf = new Map(db.groups.map((g) => [g.id, g.campusId]))
    const on = new Map(db.students.map((s) => [s.id, campusOf.get(s.groupId)]))
    return visibleChecks(db, me).filter((c) => !campus || on.get(c.studentId) === campus)
  }, [db, me, campus])
  if (!me) return null
  const today = localDate()
  const todo = all.filter((c) => !c.done && c.due <= plusDays(today, 7) && (!kind || c.kind === kind)).sort((a, b) => a.due.localeCompare(b.due))
  return (
    <div>
      <PageHeader
        title="Checks and tutorials"
        subtitle="Checks for new students in the first weeks, and three tutorials for every student each semester."
        actions={seesAllCampuses(me.role) && <Select aria-label="Campus" value={campus} onChange={(e) => setCampus(e.target.value)}><option value="">All campuses</option>{db.campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}
      />
      <Card title="Done so far" className="mb-5">
        <ul className="space-y-2.5 text-sm" data-tour="check-progress">
          {CHECKS.map((c) => {
            const due = all.filter((x) => x.kind === c.kind && x.due <= today)
            const done = due.filter((x) => x.done).length
            const pct = due.length ? Math.round((done / due.length) * 100) : null
            return (
              <li key={c.kind} className="flex items-center gap-4">
                <span className="w-52">{c.label}</span>
                <span className="hidden flex-1 sm:block"><Progress value={pct ?? 0} tone={pct === 100 ? 'good' : (pct ?? 0) >= 85 ? 'warn' : 'bad'} /></span>
                <span className="ml-auto w-44 text-right tabular-nums">{pct === null ? 'Nothing due' : `${pct}%, ${due.filter((x) => isMissed(x, today)).length} late`}</span>
              </li>
            )
          })}
        </ul>
      </Card>
      <Card title={`To do: ${todo.length}`} actions={<Select aria-label="Check" value={kind} onChange={(e) => setKind(e.target.value as CheckKind | '')} className="w-auto!"><option value="">All checks</option>{CHECKS.map((c) => <option key={c.kind} value={c.kind}>{CHECK_LABEL[c.kind]}</option>)}</Select>}>
        <CheckTable rows={todo} showPat={me.role !== 'pat'} />
      </Card>
    </div>
  )
}
