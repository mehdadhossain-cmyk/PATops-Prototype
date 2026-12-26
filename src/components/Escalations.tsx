import { useState } from 'react'
import { Link } from 'react-router-dom'
import { localDate, nextWorkingDay, plusDays } from '../data/dates'
import { can, fmtDate, studentName, userName } from '../data/logic'
import { canDecide, isDecisionOverdue, recipientLabel } from '../data/support'
import { ESCALATION_DEPARTMENTS, ROLE_LABEL, type Escalation } from '../data/types'
import { leadFor } from '../data/weekly'
import { useDb } from '../store/db'
import { Badge, Button, Empty, Field, Input, Modal, Select, Textarea } from './ui'

export function EscalateModal({ studentId, onClose }: { studentId: string; onClose: () => void }) {
  const { db, me, addEscalation } = useDb()
  const today = localDate()
  const student = db.students.find((s) => s.id === studentId)
  const campusId = db.groups.find((g) => g.id === student?.groupId)?.campusId ?? ''
  const people = [leadFor(db, campusId), ...db.users.filter((u) => u.status === 'active' && ((u.role === 'admin' && can(u, 'attendance')) || u.role === 'manager'))].filter((u) => u !== null && u.id !== me?.id)
  const [to, setTo] = useState(people[0]?.id ?? ESCALATION_DEPARTMENTS[0])
  const [reason, setReason] = useState('')
  const [due, setDue] = useState(() => { let d = today; for (let i = 0; i < 3; i++) d = nextWorkingDay(d, db.calendar); return d })
  const [error, setError] = useState('')
  return (
    <Modal open title={`Escalate ${student ? studentName(student) : 'student'}`} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (reason.trim().length < 3) return setError('Say why this needs a decision')
          if (!due || due < today) return setError('Choose today or a later date for the decision')
          const staff = people.some((u) => u!.id === to)
          addEscalation({ studentId, reason: reason.trim(), recipientId: staff ? to : null, recipientName: staff ? '' : to, decisionDue: due })
          onClose()
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Send to">
            <Select id="escalate-to" value={to} onChange={(e) => setTo(e.target.value)}>
              {people.map((u) => <option key={u!.id} value={u!.id}>{u!.name}, {ROLE_LABEL[u!.role]}</option>)}
              {ESCALATION_DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}
            </Select>
          </Field>
          <Field label="Decision needed by"><Input type="date" value={due} min={today} max={plusDays(today, 60)} onChange={(e) => setDue(e.target.value)} /></Field>
        </div>
        <Field label="Reason"><Textarea id="escalate-reason" rows={2} value={reason} onChange={(e) => { setReason(e.target.value); setError('') }} /></Field>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit">Save escalation</Button></div>
      </form>
    </Modal>
  )
}

function DecisionModal({ row, onClose }: { row: Escalation; onClose: () => void }) {
  const { db, decideEscalation } = useDb()
  const [text, setText] = useState('')
  return (
    <Modal open title="Record the decision" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (text.trim().length < 3) return; decideEscalation(row.id, text.trim()); onClose() }}>
        <p className="text-sm">{row.reason}. Escalated by {userName(db, row.createdBy)} on {fmtDate(row.escalatedOn)}.</p>
        <Field label="Decision"><Textarea id="escalation-decision" rows={3} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={text.trim().length < 3}>Save decision</Button></div>
      </form>
    </Modal>
  )
}

export function EscalationTable({ rows, showStudent }: { rows: Escalation[]; showStudent?: boolean }) {
  const { db, me } = useDb()
  const [deciding, setDeciding] = useState<Escalation | null>(null)
  if (!rows.length) return <Empty>Nothing escalated.</Empty>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-slate-500">
          <tr className="border-b border-slate-100">
            {showStudent && <th className="py-2 pr-4 font-medium">Student</th>}
            <th className="py-2 pr-4 font-medium">Date</th>
            <th className="py-2 pr-4 font-medium">Escalated to</th>
            <th className="py-2 pr-4 font-medium">Reason</th>
            <th className="py-2 pr-4 font-medium">Decision</th>
            <th />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((e) => {
            const s = db.students.find((x) => x.id === e.studentId)
            const late = isDecisionOverdue(e)
            return (
              <tr key={e.id} className="align-top hover:bg-slate-50">
                {showStudent && <td className="py-2.5 pr-4"><Link to={`/students/${e.studentId}?tab=support`} className="font-medium hover:text-brand-600">{s && studentName(s)}</Link></td>}
                <td className="py-2.5 pr-4 whitespace-nowrap">{fmtDate(e.escalatedOn)}</td>
                <td className="py-2.5 pr-4">{recipientLabel(db, e)}<div className="text-xs text-slate-500">From {userName(db, e.createdBy)}</div></td>
                <td className="py-2.5 pr-4">{e.reason}</td>
                <td className="py-2.5 pr-4">
                  {e.decidedAt ? <>{e.decision}<div className="text-xs text-slate-500">{userName(db, e.decidedBy)}, {fmtDate(e.decidedAt)}</div></> : (
                    <><Badge tone={late ? 'red' : 'amber'}>{late ? 'Overdue' : 'Waiting'}</Badge><div className="mt-0.5 text-xs text-slate-500">Due {fmtDate(e.decisionDue)}</div></>
                  )}
                </td>
                <td className="py-2.5 text-right">{me && canDecide(e, me) && <Button variant="secondary" data-tour="decide" onClick={() => setDeciding(e)}>Record decision</Button>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {deciding && <DecisionModal row={deciding} onClose={() => setDeciding(null)} />}
    </div>
  )
}
