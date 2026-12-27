import { useState } from 'react'
import { Link } from 'react-router-dom'
import { localDate, plusDays } from '../data/dates'
import { can, fmtDate, studentName, userName, visibleStudents } from '../data/logic'
import { canSeeConfidential, studentFactors } from '../data/risk'
import { studentRiskDates } from '../data/riskDates'
import { daysLabel } from './RiskDates'
import { isReferralOverdue } from '../data/support'
import {
  REFERRAL_DEPARTMENTS, RETENTION_OUTCOME_LABEL, SUPPORT_RECEIVED_LABEL, SUPPORT_TYPE_LABEL,
  type RetentionOutcome, type SfeCase, type SupportReceived, type SupportRecord, type SupportType,
} from '../data/types'
import { useDb } from '../store/db'
import { Badge, Button, Empty, Field, Input, Modal, Select, Textarea, cx } from './ui'

/** Choose a student when the form is opened from a list page rather than a student page. */
export function StudentPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { db, me } = useDb()
  const [q, setQ] = useState('')
  const picked = db.students.find((s) => s.id === value)
  const matches = q.trim().length >= 2 && me
    ? visibleStudents(db, me).filter((s) => s.status === 'active' && `${studentName(s)} ${s.ebsPersonCode} ${s.uniStudentId}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 6)
    : []
  if (picked) return <p className="text-sm">{studentName(picked)} <button type="button" className="ml-2 text-brand-600 hover:underline" onClick={() => onChange('')}>Change</button></p>
  return (
    <div>
      <Input placeholder="Type a name, EBS code or uni ID" value={q} onChange={(e) => setQ(e.target.value)} />
      {matches.length > 0 && (
        <ul className="mt-1 rounded-lg border border-slate-200">
          {matches.map((s) => <li key={s.id}><button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-brand-50" onClick={() => onChange(s.id)}>{studentName(s)}, {s.ebsPersonCode}</button></li>)}
        </ul>
      )}
    </div>
  )
}

export function SupportModal({ studentId = '', initialType = 'one_to_one', onClose }: { studentId?: string; initialType?: SupportType; onClose: () => void }) {
  const { addSupport } = useDb()
  const today = localDate()
  const [student, setStudent] = useState(studentId)
  const [type, setType] = useState<SupportType>(initialType)
  const [received, setReceived] = useState<SupportReceived>('waiting')
  const [offeredOn, setOfferedOn] = useState(today)
  const [needFoundOn, setNeedFoundOn] = useState(today)
  const [reason, setReason] = useState('')
  const [department, setDepartment] = useState(REFERRAL_DEPARTMENTS[0])
  const [person, setPerson] = useState('')
  const [dueDate, setDueDate] = useState(plusDays(today, 7))
  const [error, setError] = useState('')
  const referral = type === 'referral'

  return (
    <Modal open title={referral ? 'Refer a student' : 'Record support'} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!student) return setError('Choose a student')
          if (reason.trim().length < 3) return setError('Say what the support is for')
          if (referral && !person.trim()) return setError('Add the person responsible for the referral')
          if (referral && dueDate < offeredOn) return setError('The due date is before the referral date')
          if (offeredOn > today) return setError('The date cannot be in the future')
          if (referral && needFoundOn > offeredOn) return setError('The need was found after the referral date')
          addSupport({
            studentId: student, type, offeredOn, ...(referral ? { needFoundOn } : {}), received: referral ? 'waiting' : received, reason: reason.trim(), department: referral ? department : '', personResponsible: referral ? person.trim() : '',
            dueDate: referral ? dueDate : null, completedOn: !referral && received !== 'waiting' ? offeredOn : null, result: '',
          })
          onClose()
        }}
      >
        {!studentId && <Field label="Student" group><StudentPicker value={student} onChange={setStudent} /></Field>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type">
            <Select id="support-type" value={type} onChange={(e) => setType(e.target.value as SupportType)}>
              {(Object.keys(SUPPORT_TYPE_LABEL) as SupportType[]).map((t) => <option key={t} value={t}>{SUPPORT_TYPE_LABEL[t]}</option>)}
            </Select>
          </Field>
          <Field label="Date"><Input type="date" value={offeredOn} max={today} onChange={(e) => setOfferedOn(e.target.value)} /></Field>
        </div>
        {referral ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Department"><Select id="support-department" value={department} onChange={(e) => setDepartment(e.target.value)}>{REFERRAL_DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}</Select></Field>
            <Field label="Person responsible"><Input id="support-person" value={person} onChange={(e) => { setPerson(e.target.value); setError('') }} /></Field>
            <Field label="Need found on" hint="Refer within one working day"><Input type="date" value={needFoundOn} max={today} onChange={(e) => setNeedFoundOn(e.target.value)} /></Field>
            <Field label="Complete by"><Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>
          </div>
        ) : (
          <Field label="Did the student receive it?">
            <Select value={received} onChange={(e) => setReceived(e.target.value as SupportReceived)}>
              {(Object.keys(SUPPORT_RECEIVED_LABEL) as SupportReceived[]).map((r) => <option key={r} value={r}>{SUPPORT_RECEIVED_LABEL[r]}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Reason"><Textarea id="support-reason" rows={2} value={reason} onChange={(e) => { setReason(e.target.value); setError('') }} /></Field>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit">{referral ? 'Save referral' : 'Save support'}</Button>
        </div>
      </form>
    </Modal>
  )
}

function CompleteModal({ record, onClose }: { record: SupportRecord; onClose: () => void }) {
  const { updateSupport } = useDb()
  const [received, setReceived] = useState<SupportReceived>('received')
  const [result, setResult] = useState('')
  return (
    <Modal open title="Record the result" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (result.trim().length < 3) return; updateSupport(record.id, { received, result: result.trim(), completedOn: localDate() }); onClose() }}>
        <Field label="Did the student receive the support?">
          <Select value={received} onChange={(e) => setReceived(e.target.value as SupportReceived)}><option value="received">Yes</option><option value="declined">No, the student declined</option></Select>
        </Field>
        <Field label="Result"><Textarea rows={2} value={result} onChange={(e) => setResult(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={result.trim().length < 3}>Save result</Button></div>
      </form>
    </Modal>
  )
}

export function SupportTable({ rows, showStudent }: { rows: SupportRecord[]; showStudent?: boolean }) {
  const { db } = useDb()
  const [closing, setClosing] = useState<SupportRecord | null>(null)
  if (!rows.length) return <Empty>Nothing recorded.</Empty>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-slate-500">
          <tr className="border-b border-slate-100">
            {showStudent && <th className="py-2 pr-4 font-medium">Student</th>}
            <th className="py-2 pr-4 font-medium">Support</th>
            <th className="py-2 pr-4 font-medium">Offered</th>
            <th className="py-2 pr-4 font-medium">Reason</th>
            <th className="py-2 pr-4 font-medium">Responsible</th>
            <th className="py-2 pr-4 font-medium">Status</th>
            <th />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => {
            const s = db.students.find((x) => x.id === r.studentId)
            const overdue = isReferralOverdue(r)
            return (
              <tr key={r.id} className="align-top hover:bg-slate-50">
                {showStudent && <td className="py-2.5 pr-4"><Link to={`/students/${r.studentId}?tab=support`} className="font-medium hover:text-brand-600">{s && studentName(s)}</Link></td>}
                <td className="py-2.5 pr-4">{SUPPORT_TYPE_LABEL[r.type]}{r.department && <div className="text-xs text-slate-500">{r.department}</div>}</td>
                <td className="py-2.5 pr-4 whitespace-nowrap">{fmtDate(r.offeredOn)}</td>
                <td className="py-2.5 pr-4">{r.reason}{r.result && <div className="text-xs text-slate-500">Result: {r.result}</div>}</td>
                <td className="py-2.5 pr-4">{r.personResponsible || userName(db, r.createdBy)}</td>
                <td className="py-2.5 pr-4 whitespace-nowrap">
                  <Badge tone={overdue ? 'red' : r.received === 'received' ? 'green' : r.received === 'declined' ? 'slate' : 'amber'}>{overdue ? 'Overdue' : SUPPORT_RECEIVED_LABEL[r.received]}</Badge>
                  {r.dueDate && !r.completedOn && <div className="mt-0.5 text-xs text-slate-500">Due {fmtDate(r.dueDate)}</div>}
                  {r.completedOn && <div className="mt-0.5 text-xs text-slate-500">{fmtDate(r.completedOn)}</div>}
                </td>
                <td className="py-2.5 text-right">{!r.completedOn && <Button variant="secondary" onClick={() => setClosing(r)}>Record result</Button>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {closing && <CompleteModal record={closing} onClose={() => setClosing(null)} />}
    </div>
  )
}

export function SfeModal({ existing, studentId = '', onClose }: { existing?: SfeCase; studentId?: string; onClose: () => void }) {
  const { saveSfe } = useDb()
  const today = localDate()
  const [student, setStudent] = useState(existing?.studentId ?? studentId)
  const [outstanding, setOutstanding] = useState(existing?.outstanding ?? '')
  const [lastContact, setLastContact] = useState(existing?.lastContact ?? today)
  const [nextAction, setNextAction] = useState(existing?.nextAction ?? '')
  const [nextDate, setNextDate] = useState(existing?.nextActionDate ?? plusDays(today, 3))
  const [done, setDone] = useState(!!existing?.resolvedOn)
  const [error, setError] = useState('')
  return (
    <Modal open title="Student Finance follow-up" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!student) return setError('Choose a student')
          if (outstanding.trim().length < 3) return setError('Say what is outstanding')
          if (!done && nextAction.trim().length < 3) return setError('Add the next action')
          saveSfe({ id: existing?.id, studentId: student, outstanding: outstanding.trim(), lastContact: lastContact || null, nextAction: nextAction.trim(), nextActionDate: done ? null : nextDate || null, resolvedOn: done ? (existing?.resolvedOn ?? today) : null })
          onClose()
        }}
      >
        {!existing && !studentId && <Field label="Student" group><StudentPicker value={student} onChange={setStudent} /></Field>}
        <Field label="What is outstanding"><Input value={outstanding} onChange={(e) => { setOutstanding(e.target.value); setError('') }} placeholder="Award letter not uploaded" /></Field>
        <Field label="Last contact"><Input type="date" value={lastContact} max={today} onChange={(e) => setLastContact(e.target.value)} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} /> Nothing outstanding now</label>
        {!done && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Next action"><Input value={nextAction} onChange={(e) => { setNextAction(e.target.value); setError('') }} /></Field>
            <Field label="Date"><Input type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} /></Field>
          </div>
        )}
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit">Save</Button></div>
      </form>
    </Modal>
  )
}

export function SfeTable({ rows, showStudent }: { rows: SfeCase[]; showStudent?: boolean }) {
  const { db } = useDb()
  const [editing, setEditing] = useState<SfeCase | null>(null)
  const today = localDate()
  if (!rows.length) return <Empty>No Student Finance follow-up needed.</Empty>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-slate-500">
          <tr className="border-b border-slate-100">
            {showStudent && <th className="py-2 pr-4 font-medium">Student</th>}
            <th className="py-2 pr-4 font-medium">Outstanding</th>
            <th className="py-2 pr-4 font-medium">Last contact</th>
            <th className="py-2 pr-4 font-medium">Next action</th>
            <th className="py-2 pr-4 font-medium">Date</th>
            <th />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => {
            const s = db.students.find((x) => x.id === r.studentId)
            const late = !r.resolvedOn && !!r.nextActionDate && r.nextActionDate < today
            return (
              <tr key={r.id} className="hover:bg-slate-50">
                {showStudent && <td className="py-2.5 pr-4"><Link to={`/students/${r.studentId}?tab=support`} className="font-medium hover:text-brand-600">{s && studentName(s)}</Link></td>}
                <td className="py-2.5 pr-4">{r.outstanding}</td>
                <td className="py-2.5 pr-4 whitespace-nowrap">{r.lastContact ? fmtDate(r.lastContact) : 'None'}</td>
                <td className="py-2.5 pr-4">{r.resolvedOn ? <Badge tone="green">Completed</Badge> : r.nextAction}</td>
                <td className={cx('py-2.5 pr-4 whitespace-nowrap', late && 'font-medium text-rose-600')}>{fmtDate(r.resolvedOn ?? r.nextActionDate)}{late && ', late'}</td>
                <td className="py-2.5 text-right"><Button variant="secondary" onClick={() => setEditing(r)}>Update</Button></td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {editing && <SfeModal existing={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

export function ResultModal({ studentId, onClose }: { studentId: string; onClose: () => void }) {
  const { recordRetentionResult } = useDb()
  const today = localDate()
  const [outcome, setOutcome] = useState<RetentionOutcome>('retained')
  const [date, setDate] = useState(today)
  const [reason, setReason] = useState('')
  return (
    <Modal open title="Record the retention result" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (reason.trim().length < 3) return; recordRetentionResult({ studentId, outcome, date, reason: reason.trim() }); onClose() }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Result"><Select id="result-outcome" value={outcome} onChange={(e) => setOutcome(e.target.value as RetentionOutcome)}>{(Object.keys(RETENTION_OUTCOME_LABEL) as RetentionOutcome[]).map((o) => <option key={o} value={o}>{RETENTION_OUTCOME_LABEL[o]}</option>)}</Select></Field>
          <Field label="Date"><Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
        </div>
        <Field label="Reason"><Textarea id="result-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        {outcome === 'withdrawn' && <p className="rounded-lg bg-rose-50 p-2 text-sm text-rose-800">The student will be marked as withdrawn.</p>}
        {outcome === 'deferred' && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">The student will be marked as interrupted.</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={reason.trim().length < 3}>Save result</Button></div>
      </form>
    </Modal>
  )
}

/** Open high-risk factors with the date each was identified, then the resolved ones. Staff-recorded ones can be added and resolved here. */
export function FactorList({ studentId }: { studentId: string }) {
  const { db, me, clearRiskFlag } = useDb()
  const [adding, setAdding] = useState(false)
  const [clearing, setClearing] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [resolvedOn, setResolvedOn] = useState('')
  const today = localDate()
  const factors = studentFactors(db, studentId, undefined, me)
  const student = db.students.find((s) => s.id === studentId)
  const resolved = student && me ? studentRiskDates(db, student, me).filter((r) => r.resolvedOn).sort((a, b) => b.resolvedOn!.localeCompare(a.resolvedOn!)) : []
  const canResolve = (identifiedOn: string | null) => reason.trim().length >= 3 && !!resolvedOn && resolvedOn <= today && (!identifiedOn || resolvedOn >= identifiedOn)
  return (
    <div>
      {factors.length === 0 ? <p className="text-sm text-slate-500">No risk factors at the moment.</p> : (
        <ul className="divide-y divide-slate-100 text-sm" data-tour="factor-list">
          {factors.map((f) => (
            <li key={f.flagId ?? f.factor.id} className="py-2.5" data-tour={f.flagId ? 'recorded-risk' : undefined}>
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="font-medium">{f.factor.no ? `${f.factor.no}. ` : ''}{f.factor.label}</span>
                <span>{f.detail}</span>
                <span className="ml-auto text-slate-600">{f.identifiedOn ? `Identified ${fmtDate(f.identifiedOn)}, open ${daysLabel(f.daysOpen)}` : ''}</span>
                {f.flagId && <button type="button" className="text-brand-600 hover:underline" onClick={() => { setClearing(f.flagId!); setReason(''); setResolvedOn(today) }}>Resolve</button>}
              </div>
              {f.flag?.action && <p className="mt-1 text-slate-700">{f.flag.action}. {f.flag.responsible && `${userName(db, f.flag.responsible)} is responsible. `}{f.flag.reviewDate && <span className={cx(f.flag.reviewDate < localDate() && 'font-medium text-rose-600')}>Review {fmtDate(f.flag.reviewDate)}</span>}</p>}
              {clearing === f.flagId && f.flagId && (
                <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (!canResolve(f.identifiedOn)) return; clearRiskFlag(f.flagId!, reason.trim(), resolvedOn); setClearing(null) }}>
                  <Field label="Resolved on"><Input id="factor-resolved-on" type="date" value={resolvedOn} min={f.identifiedOn ?? undefined} max={today} onChange={(e) => setResolvedOn(e.target.value)} /></Field>
                  <Input id="factor-resolution" aria-label="How it was resolved" placeholder="How was it resolved?" value={reason} onChange={(e) => setReason(e.target.value)} className="max-w-80" />
                  <Button type="submit" disabled={!canResolve(f.identifiedOn)}>Save</Button>
                  <Button type="button" variant="secondary" onClick={() => setClearing(null)}>Cancel</Button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      <Button variant="secondary" className="mt-3" data-tour="add-factor" onClick={() => setAdding(true)}>Add a risk factor</Button>
      {resolved.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-1 text-sm font-medium">Resolved risks</h3>
          <ul className="divide-y divide-slate-100 text-sm" data-tour="resolved-risks">
            {resolved.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2.5">
                <span className="font-medium">{r.factor.no ? `${r.factor.no}. ` : ''}{r.factor.label}</span>
                <span>{r.reason}</span>
                <span className="ml-auto text-slate-600">Identified {fmtDate(r.identifiedOn)}, resolved {fmtDate(r.resolvedOn!)}, open {daysLabel(r.daysOpen)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {adding && <FactorModal studentId={studentId} onClose={() => setAdding(false)} />}
    </div>
  )
}

function FactorModal({ studentId, onClose }: { studentId: string; onClose: () => void }) {
  const { db, me, addRiskFlag } = useDb()
  const today = localDate()
  const recorded = db.riskFactors.filter((f) => f.source === 'recorded' && f.active && (!f.confidential || canSeeConfidential(me)))
  const patId = db.groups.find((g) => g.id === db.students.find((s) => s.id === studentId)?.groupId)?.patId ?? ''
  const people = db.users.filter((u) => u.status === 'active' && u.role !== 'owner' && (u.id === patId || u.id === me?.id || u.role === 'admin' || u.role === 'manager' || (u.role === 'lead' && u.campusId === db.users.find((x) => x.id === patId)?.campusId)))
  const [factorId, setFactorId] = useState(recorded[0]?.id ?? '')
  const [since, setSince] = useState(today)
  const [note, setNote] = useState('')
  const [action, setAction] = useState('')
  const [responsible, setResponsible] = useState(people.some((p) => p.id === patId) ? patId : me?.id ?? '')
  const [reviewDate, setReviewDate] = useState(plusDays(today, 7))
  const ok = factorId && since && since <= today && note.trim().length >= 3 && action.trim().length >= 3 && reviewDate >= today
  return (
    <Modal open title="Add a risk factor" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!ok) return; addRiskFlag({ studentId, factorId, since, note: note.trim(), action: action.trim(), responsible, reviewDate }); onClose() }}>
        <Field label="Risk factor" hint={recorded.find((f) => f.id === factorId)?.description}><Select id="factor-id" value={factorId} onChange={(e) => setFactorId(e.target.value)}>{recorded.map((f) => <option key={f.id} value={f.id}>{f.no ? `${f.no}. ` : ''}{f.label}</option>)}</Select></Field>
        <Field label="Evidence"><Textarea id="factor-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <Field label="What will be done"><Input id="factor-action" value={action} onChange={(e) => setAction(e.target.value)} /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Person responsible"><Select value={responsible} onChange={(e) => setResponsible(e.target.value)}>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <Field label="Identified on"><Input type="date" value={since} max={today} onChange={(e) => setSince(e.target.value)} /></Field>
          <Field label="Review on"><Input type="date" value={reviewDate} min={today} onChange={(e) => setReviewDate(e.target.value)} /></Field>
        </div>
        {!canSeeConfidential(me) && <p className="text-sm">Tell the Wellbeing team about health or personal concerns. Only they add those.</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!ok}>Add</Button></div>
      </form>
    </Modal>
  )
}

export const canRecordResult = (u: Parameters<typeof can>[0]) => can(u, 'attendance')
