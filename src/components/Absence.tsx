import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { ABSENCE_STATUS_LABEL, lastContact, weeksAbsent, type AbsenceStatus, type ContactItem } from '../data/absence'
import { fmtDate, studentName, userName } from '../data/logic'
import { attendanceSummary, RISK_WEEKS_ABSENT } from '../data/risk'
import { OUTCOME_LABEL } from '../data/types'
import { useDb } from '../store/db'
import { LogContactModal, Toast } from './Comms'
import { AttendanceValue } from './Risk'
import { Badge, Button, Empty } from './ui'

const tone: Record<AbsenceStatus, 'red' | 'amber' | 'slate' | 'green'> = { late: 'red', due_today: 'amber', due_next: 'slate', on_time: 'green', contacted_late: 'amber' }

export function AbsenceBadge({ status }: { status: AbsenceStatus }) {
  return <Badge tone={tone[status]}>{ABSENCE_STATUS_LABEL[status]}</Badge>
}

export const fmtDay = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

/** Students to contact after an absence. Saving a contact takes them off the list. */
export function ContactTable({ rows, showPat, canLog = true, limit }: { rows: ContactItem[]; showPat?: boolean; canLog?: boolean; limit?: number }) {
  const { db } = useDb()
  const [selected, setSelected] = useState<string[]>([])
  const [logging, setLogging] = useState<string[] | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const shown = limit ? rows.slice(0, limit) : rows
  const picked = selected.filter((id) => rows.some((r) => r.studentId === id))

  return (
    <div>
      {canLog && picked.length > 0 && (
        <div className="mb-3 flex items-center gap-3 rounded-lg bg-brand-50 px-3 py-2 text-sm">
          <span>{picked.length} selected</span>
          <Button onClick={() => setLogging(picked)} data-tour="log-selected">Save one contact for all</Button>
        </div>
      )}
      {rows.length === 0 ? (
        <Empty>Everyone who was absent has been contacted.</Empty>
      ) : (
        <>
        <ul className="divide-y divide-slate-100 sm:hidden">
          {shown.map((r) => {
            const s = db.students.find((x) => x.id === r.studentId)!
            const last = lastContact(db, s.id)
            const weeks = weeksAbsent(db, s.id, r.group.id).weeks
            return (
              <li key={s.id} className="py-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <Link to={`/students/${s.id}`} className="text-base font-medium">{studentName(s)}</Link>
                  <AbsenceBadge status={r.status} />
                </div>
                <p className="text-slate-600">Missed {fmtDay(r.absences.at(-1)!.date)}{r.absences.length > 1 && ` and ${r.absences.length - 1} more`}. Attendance <AttendanceValue value={attendanceSummary(db, s.id).current} />{weeks > 0 && `, ${weeks} week${weeks === 1 ? '' : 's'} absent in a row`}.</p>
                <p className="text-slate-600">Last contact {last ? `${fmtDate(last.at)}, ${OUTCOME_LABEL[last.outcome].toLowerCase()}` : 'never'}{showPat && `. PAT ${r.patId ? userName(db, r.patId) : 'none'}`}</p>
                {canLog && (
                  <div className="mt-2 flex gap-2">
                    <a href={`tel:${s.phone}`} className="flex-1 rounded-lg border border-slate-300 py-2.5 text-center font-medium">Call</a>
                    <Button className="flex-1" onClick={() => setLogging([s.id])} data-tour="log-contact">Log contact</Button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full text-sm" data-tour="contact-table">
            <thead className="text-left text-xs text-slate-500">
              <tr className="border-b border-slate-100">
                {canLog && <th className="py-2 pr-2"><span className="sr-only">Select</span></th>}
                <th className="py-2 pr-4 font-medium">Student</th>
                {showPat && <th className="py-2 pr-4 font-medium">PAT</th>}
                <th className="py-2 pr-4 font-medium">Missed class</th>
                <th className="py-2 pr-4 font-medium">Attendance</th>
                <th className="py-2 pr-4 font-medium">Weeks absent in a row</th>
                <th className="py-2 pr-4 font-medium">Last contact</th>
                <th className="py-2 pr-4 font-medium">Contact by</th>
                {canLog && <th />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((r) => {
                const s = db.students.find((x) => x.id === r.studentId)!
                const last = lastContact(db, s.id)
                const weeks = weeksAbsent(db, s.id, r.group.id).weeks
                return (
                  <tr key={s.id} className="hover:bg-slate-50">
                    {canLog && (
                      <td className="py-2.5 pr-2">
                        <input type="checkbox" aria-label={`Select ${studentName(s)}`} checked={picked.includes(s.id)} onChange={() => setSelected(picked.includes(s.id) ? picked.filter((x) => x !== s.id) : [...picked, s.id])} />
                      </td>
                    )}
                    <td className="py-2.5 pr-4">
                      <Link to={`/students/${s.id}`} className="font-medium hover:text-brand-600">{studentName(s)}</Link>
                      <div className="text-xs text-slate-500">{r.group.code}</div>
                    </td>
                    {showPat && <td className="py-2.5 pr-4 text-slate-600">{r.patId ? userName(db, r.patId) : 'No PAT'}</td>}
                    <td className="py-2.5 pr-4 whitespace-nowrap">
                      {fmtDay(r.absences.at(-1)!.date)}
                      {r.absences.length > 1 && <div className="text-xs text-slate-500">and {r.absences.length - 1} more since</div>}
                    </td>
                    <td className="py-2.5 pr-4"><AttendanceValue value={attendanceSummary(db, s.id).current} /></td>
                    <td className="py-2.5 pr-4">{weeks >= RISK_WEEKS_ABSENT ? <Badge tone="red">{weeks} weeks</Badge> : weeks === 1 ? '1 week' : 'None'}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap text-slate-600">
                      {last ? fmtDate(last.at) : 'Never'}
                      {last && <div className="text-xs text-slate-500">{OUTCOME_LABEL[last.outcome]}</div>}
                    </td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">
                      <AbsenceBadge status={r.status} />
                      <div className="mt-0.5 text-xs text-slate-500">{fmtDay(r.due)}</div>
                    </td>
                    {canLog && <td className="py-2.5 text-right"><Button variant="secondary" onClick={() => setLogging([s.id])} data-tour="log-contact">Log contact</Button></td>}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        </>
      )}
      <LogContactModal
        key={logging?.join() ?? 'closed'}
        open={!!logging}
        studentIds={logging ?? []}
        onClose={(msg) => { setLogging(null); if (msg) { setSelected([]); setToast(msg) } }}
      />
      <Toast message={toast} onDone={clearToast} />
    </div>
  )
}
