import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CHECK_LABEL, checksFor, isMissed, type CheckState } from '../data/checks'
import { fmtDate, studentName, userName } from '../data/logic'
import { useDb } from '../store/db'
import { Badge, Button, Empty, Field, Input, Modal } from './ui'

function CheckStatus({ c }: { c: CheckState }) {
  if (c.done) return <Badge tone="green">Done</Badge>
  return isMissed(c) ? <Badge tone="red">Late</Badge> : <Badge>Due {fmtDate(c.due)}</Badge>
}

function RecordModal({ c, onClose }: { c: CheckState; onClose: () => void }) {
  const { db, recordCheck } = useDb()
  const [note, setNote] = useState('')
  const s = db.students.find((x) => x.id === c.studentId)!
  return (
    <Modal open title={`${CHECK_LABEL[c.kind]}: ${studentName(s)}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); recordCheck({ studentId: c.studentId, kind: c.kind, semester: c.semester, note: note.trim() }); onClose() }}>
        <Field label="Note" hint="Optional"><Input id="check-note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit">Done today</Button></div>
      </form>
    </Modal>
  )
}

/** This semester's checks and tutorials for one student. */
export function StudentChecks({ studentId }: { studentId: string }) {
  const { db } = useDb()
  const [open, setOpen] = useState<CheckState | null>(null)
  const s = db.students.find((x) => x.id === studentId)
  const rows = s ? checksFor(db, [s]) : []
  if (!rows.length) return <Empty>Nothing due this semester.</Empty>
  return (
    <>
      <ul className="divide-y divide-slate-100 text-sm">
        {rows.map((c) => (
          <li key={c.kind} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
            <span className="w-56 font-medium">{CHECK_LABEL[c.kind]}</span>
            <CheckStatus c={c} />
            {c.done && <span className="text-slate-600">{fmtDate(c.done.doneOn)}, {userName(db, c.done.by)}{c.done.note && `. ${c.done.note}`}</span>}
            {!c.done && <button type="button" className="ml-auto text-brand-600 hover:underline" onClick={() => setOpen(c)}>Record</button>}
          </li>
        ))}
      </ul>
      {open && <RecordModal c={open} onClose={() => setOpen(null)} />}
    </>
  )
}

export function CheckTable({ rows, showPat }: { rows: CheckState[]; showPat?: boolean }) {
  const { db } = useDb()
  const [open, setOpen] = useState<CheckState | null>(null)
  const [limit, setLimit] = useState(30)
  if (!rows.length) return <Empty>Nothing to do here.</Empty>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-tour="check-table">
        <thead className="text-left text-xs text-slate-500"><tr className="border-b border-slate-100"><th className="py-2 pr-4 font-medium">Student</th><th className="hidden py-2 pr-4 font-medium sm:table-cell">Group</th>{showPat && <th className="hidden sm:table-cell py-2 pr-4 font-medium">PAT</th>}<th className="py-2 pr-4 font-medium">Check</th><th className="py-2 pr-4 font-medium">Due</th><th /></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {rows.slice(0, limit).map((c) => {
            const s = db.students.find((x) => x.id === c.studentId)
            const g = db.groups.find((x) => x.id === s?.groupId)
            return (
              <tr key={`${c.studentId}-${c.kind}`}>
                <td className="py-2.5 pr-4"><Link to={`/students/${c.studentId}?tab=support`} className="font-medium hover:text-brand-600">{s && studentName(s)}</Link></td>
                <td className="hidden py-2.5 pr-4 sm:table-cell">{g?.code}</td>
                {showPat && <td className="hidden sm:table-cell py-2.5 pr-4">{userName(db, g?.patId ?? null)}</td>}
                <td className="py-2.5 pr-4">{CHECK_LABEL[c.kind]}</td>
                <td className={`py-2.5 pr-4 sm:whitespace-nowrap ${isMissed(c) ? 'font-medium text-rose-600' : ''}`}>{fmtDate(c.due)}{isMissed(c) && ', late'}</td>
                <td className="py-2.5 text-right"><Button variant="secondary" onClick={() => setOpen(c)}>Record</Button></td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {rows.length > limit && <div className="mt-4 text-center"><Button variant="secondary" onClick={() => setLimit(limit + 60)}>Show more ({rows.length - limit} remaining)</Button></div>}
      {open && <RecordModal c={open} onClose={() => setOpen(null)} />}
    </div>
  )
}
