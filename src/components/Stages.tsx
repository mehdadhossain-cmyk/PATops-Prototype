import { useState } from 'react'
import { Link } from 'react-router-dom'
import { localDate } from '../data/dates'
import { fmtDate, studentName, userName } from '../data/logic'
import { ATTEMPTS_NEEDED, attemptsSince, canDoStep, canRunStages, currentStep, DECIDER_LABEL, deciderFor, decisionDue, canDecideAbsence, evidenceNeeded, moveUpBlocker, nextStep, openCase, referralBlockers, STAGE_LETTER, STAGE_TITLE, stageTrigger, teachingDays } from '../data/stages'
import { ABSENCE_REASON_LABEL, RECOMMENDATION_LABEL, type AbsenceReason, type AbsenceRequest, type StageCase, type StageRecommendation } from '../data/types'
import { useDb } from '../store/db'
import { StudentPicker } from './Support'
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Textarea, cx } from './ui'

export function DueDate({ due }: { due: string | null }) {
  if (!due) return null
  const late = due < localDate()
  return <span className={cx('whitespace-nowrap', late && 'font-medium text-rose-600')}>{fmtDate(due)}{late && ', late'}</span>
}

/** The attendance stages for one student, with the next thing to do. */
export function StageCard({ studentId }: { studentId: string }) {
  const { db, me, startStage } = useDb()
  const [doing, setDoing] = useState(false)
  const student = db.students.find((s) => s.id === studentId)
  if (!me || !student) return null
  const open = openCase(db, studentId)
  const earlier = db.stageCases.filter((c) => c.studentId === studentId && c.closedOn)
  const trigger = student.status === 'active' && !open ? stageTrigger(db, student) : null
  const next = open && nextStep(db, open)
  return (
    <Card
      title={open ? `Attendance stage ${currentStep(open).stage}` : 'Attendance stages'}
      className="lg:col-span-3"
      actions={open ? canDoStep(db, open, me) && <Button data-tour="stage-next" onClick={() => setDoing(true)}>{next!.label}</Button> : trigger && canRunStages(me) && <Button data-tour="stage-start" onClick={() => startStage(studentId, trigger)}>Start Stage 1</Button>}
    >
      {!open && (trigger ? <p className="text-sm">Due to start Stage 1. {trigger}.</p> : <p className="text-sm text-slate-500">Not at a stage now.</p>)}
      {open && <CaseSteps c={open} />}
      {earlier.length > 0 && (
        <details className="mt-4 border-t border-slate-100 pt-3">
          <summary className="cursor-pointer text-sm text-slate-600">Earlier cases ({earlier.length})</summary>
          <div className="mt-3 space-y-5">{earlier.map((c) => <CaseSteps key={c.id} c={c} />)}</div>
        </details>
      )}
      {open && doing && <StageModal c={open} onClose={() => setDoing(false)} />}
    </Card>
  )
}

function CaseSteps({ c }: { c: StageCase }) {
  const { db } = useDb()
  const next = c.closedOn ? null : nextStep(db, c)
  const { attempts, reached } = attemptsSince(db, c.studentId, c.steps[0].startedOn)
  return (
    <div className="space-y-3 text-sm" data-tour="stage-steps">
      <p>Started because: {c.trigger}. {attempts} contact attempt{attempts === 1 ? '' : 's'} since then{reached ? ', and the student was reached' : ''}.</p>
      <ol className="divide-y divide-slate-100 border-y border-slate-100">
        {c.steps.map((s) => (
          <li key={s.stage} className="grid gap-x-6 gap-y-1 py-2.5 sm:grid-cols-[16rem_1fr]">
            <span><span className="font-medium">Stage {s.stage}</span><span className="block text-slate-600">{STAGE_TITLE[s.stage]}, {fmtDate(s.startedOn)}</span></span>
            <span>
              {s.letterSentOn ? `Letter sent ${fmtDate(s.letterSentOn)}${s.posted ? ' by email and post' : ' by email'}. ` : 'Letter not sent yet. '}
              {s.meetingOn ? `Meeting held ${fmtDate(s.meetingOn)}. ` : 'No meeting recorded. '}
              {s.agreed}
            </span>
          </li>
        ))}
      </ol>
      {c.recommendation && <p>Review on {fmtDate(c.recommendation.on)}: {RECOMMENDATION_LABEL[c.recommendation.value].toLowerCase()}. {c.recommendation.reason}{c.approval && ` Approved by ${userName(db, c.approval.by)} on ${fmtDate(c.approval.on)}.`}</p>}
      {c.closedOn ? <p>Closed {fmtDate(c.closedOn)}. {c.closedReason}</p> : next && <p><span className="font-medium">Next:</span> {next.label}{next.due && <> by <DueDate due={next.due} /></>}</p>}
    </div>
  )
}

/** One form for whichever step comes next, so staff never have to choose the step themselves. */
export function StageModal({ c, onClose }: { c: StageCase; onClose: () => void }) {
  const { db, me, updateStage, moveToNextStage, recommendStage, approveReferral, closeStage } = useDb()
  const today = localDate()
  const step = currentStep(c)
  const next = nextStep(db, c)
  const [date, setDate] = useState(today)
  const [text, setText] = useState('')
  const [posted, setPosted] = useState(false)
  const [value, setValue] = useState<StageRecommendation>('continue')
  const s = db.students.find((x) => x.id === c.studentId)!
  const long = text.trim().length >= 5
  const dateOk = date <= today && date >= step.startedOn
  const attendance = stageTrigger(db, s)
  const upBlocked = moveUpBlocker(db, c)
  const missing = referralBlockers(db, c)
  const cancel = <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
  const dateField = (label: string) => <Field label={label} error={dateOk ? undefined : 'Choose a date from the start of the stage to today'}><Input type="date" id="stage-date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className="max-w-44" /></Field>
  const save = (fn: () => void) => { fn(); onClose() }

  return (
    <Modal open title={`${next.label}: ${studentName(s)}`} onClose={onClose}>
      <div className="space-y-4 text-sm">
        {next.action === 'send_letter' && (
          <>
            <div>
              <p className="font-medium">Subject: {STAGE_LETTER[step.stage].subject}</p>
              <p className="mt-2">Use the letter template from the attendance policy. It includes:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">{STAGE_LETTER[step.stage].includes.map((x) => <li key={x}>{x}</li>)}</ul>
              <p className="mt-2">Send it to {s.uniEmail} and {s.personalEmail}.</p>
            </div>
            {dateField('Date sent')}
            {step.stage === 3 && <label className="flex items-center gap-2"><input type="checkbox" id="stage-posted" checked={posted} onChange={(e) => setPosted(e.target.checked)} /> Also posted to the home address</label>}
            <div className="flex justify-end gap-2">{cancel}<Button disabled={!dateOk || (step.stage === 3 && !posted)} onClick={() => save(() => updateStage(c.id, { letterSentOn: date, posted }))}>Letter sent</Button></div>
          </>
        )}
        {next.action === 'record_meeting' && (
          <>
            {dateField('Meeting date')}
            <Field label={step.stage === 2 ? 'Engagement plan agreed' : 'What was agreed'} hint={step.stage === 2 ? 'What the student will do, what support is given, and when it is reviewed. Signed by the student, the Team Lead and the PAT.' : undefined}><Textarea id="stage-agreed" rows={4} value={text} onChange={(e) => setText(e.target.value)} /></Field>
            <div className="flex justify-end gap-2">{cancel}<Button disabled={!dateOk || !long} onClick={() => save(() => updateStage(c.id, { meetingOn: date, agreed: text.trim() }))}>Save meeting</Button></div>
          </>
        )}
        {next.action === 'review' && (
          <>
            <p>{attendance ? `Not improved: ${attendance}.` : 'The student no longer meets a stage trigger.'}</p>
            {upBlocked && <p>{upBlocked}, so the next stage cannot start.</p>}
            <Field label="Reason for closing" hint="Only needed when attendance has improved"><Textarea id="stage-close" rows={2} value={text} onChange={(e) => setText(e.target.value)} /></Field>
            <div className="flex flex-wrap justify-end gap-2">
              {cancel}
              <Button variant="secondary" disabled={!long} onClick={() => save(() => closeStage(c.id, text.trim()))}>Close the case</Button>
              {!upBlocked && <Button onClick={() => save(() => moveToNextStage(c.id))}>Start Stage {step.stage + 1}</Button>}
            </div>
          </>
        )}
        {next.action === 'recommend' && (
          <>
            <p>Look at the whole record with the PAT and the Course Director: attendance, contact, submissions and support.</p>
            <Field label="Result"><Select id="stage-result" value={value} onChange={(e) => setValue(e.target.value as StageRecommendation)}>{(Object.keys(RECOMMENDATION_LABEL) as StageRecommendation[]).map((k) => <option key={k} value={k}>{RECOMMENDATION_LABEL[k]}</option>)}</Select></Field>
            {value === 'withdrawal' && missing.length > 0 && (
              <div className="rounded-lg bg-amber-50 p-3 text-amber-900"><p className="font-medium">A referral cannot be made yet</p><ul className="mt-1 list-disc pl-5">{missing.map((m) => <li key={m}>{m}</li>)}</ul></div>
            )}
            <Field label="Reason"><Textarea id="stage-reason" rows={3} value={text} onChange={(e) => setText(e.target.value)} /></Field>
            <div className="flex justify-end gap-2">{cancel}<Button disabled={!long || (value === 'withdrawal' && missing.length > 0)} onClick={() => save(() => recommendStage(c.id, value, text.trim()))}>Save review</Button></div>
          </>
        )}
        {next.action === 'approve' && (
          <>
            <p>{c.recommendation!.reason}</p>
            <p>Three letters, {attemptsSince(db, c.studentId, c.steps[0].startedOn).attempts} contact attempts (at least {ATTEMPTS_NEEDED} are needed) and the Stage 3 review are on the record. The university makes the final decision.</p>
            <div className="flex justify-end gap-2">{cancel}<Button onClick={() => save(() => approveReferral(c.id))}>Approve referral</Button></div>
          </>
        )}
        {next.action === 'referred' && (
          <>
            <Field label="University decision"><Textarea id="stage-decision" rows={2} value={text} onChange={(e) => setText(e.target.value)} /></Field>
            <p>If the student is withdrawn, record it under Retention result. That changes the student's status and closes this case.</p>
            <div className="flex justify-end gap-2">{cancel}<Button disabled={!long || !me} onClick={() => save(() => closeStage(c.id, text.trim()))}>Save decision</Button></div>
          </>
        )}
      </div>
    </Modal>
  )
}

export function AbsenceRequestModal({ studentId = '', onClose }: { studentId?: string; onClose: () => void }) {
  const { db, addAbsenceRequest } = useDb()
  const today = localDate()
  const [student, setStudent] = useState(studentId)
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [reason, setReason] = useState<AbsenceReason>('illness_self')
  const [evidence, setEvidence] = useState(false)
  const [note, setNote] = useState('')
  const draft: AbsenceRequest = { id: '', studentId: student, from, to, reason, evidence, requestedOn: today, requestedBy: '', decision: null, decidedOn: null, decidedBy: null, note }
  const datesOk = !!from && !!to && from <= to && teachingDays(db, draft) <= 60
  const needs = student && datesOk && !evidence && evidenceNeeded(db, draft)
  return (
    <Modal open title="Request an authorised absence" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!student || !datesOk) return; addAbsenceRequest({ studentId: student, from, to, reason, evidence, note: note.trim() }); onClose() }}>
        {!studentId && <Field label="Student" group><StudentPicker value={student} onChange={setStudent} /></Field>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First day"><Input type="date" id="absence-from" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Last day" error={datesOk ? undefined : 'Check the dates'}><Input type="date" id="absence-to" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        <Field label="Reason"><Select id="absence-reason" value={reason} onChange={(e) => setReason(e.target.value as AbsenceReason)}>{(Object.keys(ABSENCE_REASON_LABEL) as AbsenceReason[]).map((k) => <option key={k} value={k}>{ABSENCE_REASON_LABEL[k]}</option>)}</Select></Field>
        <Field label="Note" hint="Do not write medical details here"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={evidence} onChange={(e) => setEvidence(e.target.checked)} /> Evidence received</label>
        {needs && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Evidence is needed for this absence. The request can be saved now and approved once the evidence arrives.</p>}
        {student && datesOk && <p className="text-sm">{teachingDays(db, draft)} teaching day{teachingDays(db, draft) === 1 ? '' : 's'}. Decided by the {DECIDER_LABEL[deciderFor(db, draft)]} within 2 working days.</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!student || !datesOk}>Save request</Button></div>
      </form>
    </Modal>
  )
}

export function AbsenceRequests({ rows }: { rows: AbsenceRequest[] }) {
  const { db, me } = useDb()
  const [deciding, setDeciding] = useState<string | null>(null)
  const current = rows.find((r) => r.id === deciding)
  if (!rows.length) return <Empty>No requests.</Empty>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-tour="absence-requests">
        <thead className="text-left text-xs text-slate-500"><tr className="border-b border-slate-100"><th className="py-2 pr-4 font-medium">Student</th><th className="py-2 pr-4 font-medium">Dates</th><th className="py-2 pr-4 font-medium">Reason</th><th className="py-2 pr-4 font-medium">Decided by</th><th className="py-2 pr-4 font-medium">Decision</th><th /></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => {
            const s = db.students.find((x) => x.id === r.studentId)
            const days = teachingDays(db, r)
            return (
              <tr key={r.id} className="align-top">
                <td className="py-2.5 pr-4"><Link to={`/students/${r.studentId}?tab=risk`} className="font-medium hover:text-brand-600">{s && studentName(s)}</Link></td>
                <td className="py-2.5 pr-4">{fmtDate(r.from)}{r.to !== r.from && ` to ${fmtDate(r.to)}`}<div className="text-slate-600">{days} teaching day{days === 1 ? '' : 's'}</div></td>
                <td className="py-2.5 pr-4">{ABSENCE_REASON_LABEL[r.reason]}<div className="text-slate-600">{r.evidence ? 'Evidence received' : evidenceNeeded(db, r) ? 'Evidence needed' : 'No evidence needed'}</div></td>
                <td className="py-2.5 pr-4">{r.decidedBy ? userName(db, r.decidedBy) : DECIDER_LABEL[deciderFor(db, r)]}</td>
                <td className="py-2.5 pr-4">{r.decision ? <><Badge tone={r.decision === 'approved' ? 'green' : 'red'}>{r.decision === 'approved' ? 'Approved' : 'Declined'}</Badge><div className="text-slate-600">{fmtDate(r.decidedOn)}</div></> : <>By <DueDate due={decisionDue(db, r)} /></>}</td>
                <td className="py-2.5 text-right">{me && canDecideAbsence(db, r, me) && <Button variant="secondary" onClick={() => setDeciding(r.id)}>Decide</Button>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {current && <DecideModal r={current} onClose={() => setDeciding(null)} />}
    </div>
  )
}

function DecideModal({ r, onClose }: { r: AbsenceRequest; onClose: () => void }) {
  const { db, decideAbsence } = useDb()
  const [note, setNote] = useState('')
  const [got, setGot] = useState(false)
  const s = db.students.find((x) => x.id === r.studentId)!
  const needs = !r.evidence && evidenceNeeded(db, r)
  const decide = (d: 'approved' | 'declined') => { decideAbsence(r.id, d, note.trim()); onClose() }
  return (
    <Modal open title={`Authorised absence: ${studentName(s)}`} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <p>{fmtDate(r.from)}{r.to !== r.from && ` to ${fmtDate(r.to)}`}, {ABSENCE_REASON_LABEL[r.reason].toLowerCase()}.</p>
        {needs && <label className="flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-amber-900"><input type="checkbox" checked={got} onChange={(e) => setGot(e.target.checked)} /> The evidence has now been received</label>}
        <Field label="Note" hint="Needed when a request is declined. Do not write medical details here"><Input id="absence-note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <p>Approved classes stop counting as absence. The student is told the decision.</p>
        <div className="flex justify-end gap-2"><Button variant="secondary" disabled={note.trim().length < 3} onClick={() => decide('declined')}>Decline</Button><Button disabled={needs && !got} onClick={() => decide('approved')}>Approve</Button></div>
      </div>
    </Modal>
  )
}

