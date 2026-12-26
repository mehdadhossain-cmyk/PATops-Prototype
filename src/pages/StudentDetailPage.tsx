import { useCallback, useState } from 'react'
import { CommEntry, LogContactModal, Toast } from '../components/Comms'
import { CaseDetail, SendFormModal, WellbeingBadge } from '../components/Wellbeing'
import { RetentionPanel } from '../components/Risk'
import { StudentNonSubmissions } from '../components/NonSubmissions'
import { StudentLsas } from '../components/Lsa'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { EscalateModal, EscalationTable } from '../components/Escalations'
import { canRecordResult, FactorList, ResultModal, SfeModal, SfeTable, SupportModal, SupportTable } from '../components/Support'
import { StudentRecord } from '../components/Timeline'
import { responsiblePat } from '../data/absence'
import { latestResult } from '../data/support'
import { studentSnapshot } from '../data/timeline'
import { isLowAttendance } from '../data/risk'
import { StageCard } from '../components/Stages'
import { StudentChecks } from '../components/Checks'
import { StudentStatusBadge } from '../components/StatusBadges'
import { Badge, Button, Card, CopyButton, Empty, Field, Input, PageHeader, Select, Tabs, cx } from '../components/ui'
import { campusName, can, courseName, daysSince, fmtDate, fmtSchedule, intakeLabel, lastReachedByStudent, studentName, studentTimeline, userName, visibleStudents } from '../data/logic'
import { ENTRY_LABEL, RETENTION_OUTCOME_LABEL, type Student, type StudentEntry, type StudentStatus } from '../data/types'
import { useDb } from '../store/db'

type Tab = 'summary' | 'contact' | 'risk' | 'support' | 'record'
const TABS: { value: Tab; label: string }[] = [
  { value: 'summary', label: 'Summary' },
  { value: 'contact', label: 'Contact history' },
  { value: 'risk', label: 'Attendance and risk' },
  { value: 'support', label: 'Support' },
  { value: 'record', label: 'Everything by date' },
]

export function StudentDetailPage() {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const tab = TABS.find((t) => t.value === params.get('tab'))?.value ?? 'summary'
  const { db, me } = useDb()
  const [editing, setEditing] = useState(false)
  if (!me) return null
  const s = visibleStudents(db, me).find((x) => x.id === id)
  if (!s) return <p>Student not found or not visible to you.</p>
  const g = db.groups.find((x) => x.id === s.groupId)
  const manage = can(me, 'academic')
  const onPlan = db.wellbeingCases.some((c) => c.studentId === s.id && c.status === 'approved')

  return (
    <div>
      <div className="mb-2 text-sm">
        <Link to={g ? `/groups/${g.id}` : '/students'} className="text-brand-600 hover:underline">← {g ? g.code : 'Students'}</Link>
      </div>
      <PageHeader
        title={studentName(s)}
        subtitle={<span className="flex flex-wrap items-center gap-2"><StudentStatusBadge status={s.status} />{onPlan && <WellbeingBadge />} <Badge>{ENTRY_LABEL[s.entry ?? 'new']}</Badge> EBS {s.ebsPersonCode}, Uni ID {s.uniStudentId}</span>}
        actions={!editing && (
          <>
            {manage && <Button variant="secondary" onClick={() => setEditing(true)}>Edit record</Button>}
            <Link to={`/students/${s.id}/report`}><Button variant="secondary" data-tour="full-report">Full report</Button></Link>
          </>
        )}
      />

      {editing ? (
        <EditStudent key={s.id} student={s} onDone={() => setEditing(false)} />
      ) : (
        <>
          <Snapshot studentId={s.id} />
          <div className="mb-5 overflow-x-auto" data-tour="student-tabs"><Tabs value={tab} onChange={(t) => setParams(t === 'summary' ? {} : { tab: t }, { replace: true })} options={TABS} /></div>
          <div className="grid gap-5 lg:grid-cols-3">
            {tab === 'summary' && (
              <>
                <Card title="Contact details" className="lg:col-span-2">
                  <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                    <Contact label="Phone" value={s.phone} />
                    <Contact label="Personal email" value={s.personalEmail} />
                    <Contact label="Uni email" value={s.uniEmail} />
                    <Contact label="Emergency contact" value={s.emergencyContactName ? `${s.emergencyContactName}, ${s.emergencyContactPhone}` : ''} copy={s.emergencyContactPhone} />
                    <Contact label="EBS person code" value={s.ebsPersonCode} />
                    <Contact label="Uni student ID" value={s.uniStudentId} />
                  </dl>
                </Card>
                <Card title="Group">
                  {g ? (
                    <dl className="space-y-2 text-sm">
                      <div><dt className="text-slate-500">Group</dt><dd><Link to={`/groups/${g.id}`} className="font-mono text-brand-700 hover:underline">{g.code}</Link></dd></div>
                      <div><dt className="text-slate-500">Course</dt><dd>{courseName(db, g.courseId)}</dd></div>
                      <div><dt className="text-slate-500">Intake</dt><dd>{intakeLabel(db, g.intakeId)}</dd></div>
                      <div><dt className="text-slate-500">Classes</dt><dd>{fmtSchedule(g)}, {campusName(db, g.campusId)}</dd></div>
                      <div><dt className="text-slate-500">PAT</dt><dd>{userName(db, g.patId)}{responsiblePat(db, g) !== g.patId && `, covered by ${userName(db, responsiblePat(db, g))}`}</dd></div>
                    </dl>
                  ) : (
                    <p className="text-sm text-slate-500">Not in a group.</p>
                  )}
                </Card>
                <Card title="Risk factors" className="lg:col-span-3"><FactorList studentId={s.id} /></Card>
                <Card title="Latest activity" className="lg:col-span-3" actions={<button type="button" className="text-sm text-brand-600 hover:underline" onClick={() => setParams({ tab: 'record' })}>Everything by date</button>}><StudentRecord studentId={s.id} /></Card>
              </>
            )}
            {tab === 'contact' && <ContactHistory studentId={s.id} />}
            {tab === 'risk' && (
              <>
                <Card title="Risk factors" className="lg:col-span-3"><FactorList studentId={s.id} /></Card>
                <StageCard studentId={s.id} />
                <ResultPanel studentId={s.id} />
                <RetentionPanel studentId={s.id} />
              </>
            )}
            {tab === 'support' && (
              <>
                <Card title="Checks and tutorials" className="lg:col-span-3"><StudentChecks studentId={s.id} /></Card>
                <SupportPanel studentId={s.id} />
                <Card title="Missed submissions" className="lg:col-span-3"><StudentNonSubmissions studentId={s.id} /></Card>
                <Card title="LSA" className="lg:col-span-3"><StudentLsas studentId={s.id} /></Card>
                <WellbeingPanel studentId={s.id} />
              </>
            )}
            {tab === 'record' && <Card title="Everything by date" className="lg:col-span-3"><StudentRecord studentId={s.id} /></Card>}
          </div>
        </>
      )}
    </div>
  )
}

/** The main facts about a student in one row of tiles. */
function Snapshot({ studentId }: { studentId: string }) {
  const { db, me } = useDb()
  const x = studentSnapshot(db, studentId, me)
  const tiles: [string, string, boolean][] = [
    ['Risk', x.risk.label, x.risk.level !== 'none'],
    ['Overall attendance', x.attendance === null ? 'No data' : `${x.attendance}%`, isLowAttendance(x.attendance)],
    ['Weeks absent in a row', x.weeksAbsent ? String(x.weeksAbsent) : 'None', x.weeksAbsent >= 2],
    ['Last contact', x.lastContactAt ? fmtDate(x.lastContactAt) : 'Never', !x.lastContactAt],
    ['Missed submissions', x.missedSubmissions ? String(x.missedSubmissions) : 'None', x.missedSubmissions > 0],
    ['Attendance stage', x.attendanceStage, x.attendanceStage !== 'None'],
    ['Support plans', x.lsa === 'None' && x.wellbeing === 'None' ? 'None' : [x.lsa !== 'None' && `LSA: ${x.lsa.toLowerCase()}`, x.wellbeing !== 'None' && `Wellbeing: ${x.wellbeing.toLowerCase()}`].filter(Boolean).join(', '), x.lsa === 'Follow-up late'],
    ['Student Finance', x.finance, x.finance !== 'Nothing outstanding'],
  ]
  return (
    <dl className="mb-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 shadow-sm sm:grid-cols-4" data-tour="snapshot">
      {tiles.map(([k, v, alert]) => (
        <div key={k} className="bg-white px-4 py-3">
          <dt className="text-sm text-slate-600">{k}</dt>
          <dd className={cx('mt-0.5 font-semibold', alert && 'text-rose-600')}>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

function ResultPanel({ studentId }: { studentId: string }) {
  const { db, me } = useDb()
  const [open, setOpen] = useState(false)
  const r = latestResult(db, studentId)
  if (!r && !(me && canRecordResult(me))) return null
  return (
    <Card title="Retention result" className="lg:col-span-3" actions={me && canRecordResult(me) && <Button variant="secondary" data-tour="record-result" onClick={() => setOpen(true)}>Record result</Button>}>
      {r ? <p className="text-sm"><Badge tone={r.outcome === 'retained' ? 'green' : r.outcome === 'withdrawn' ? 'red' : 'amber'}>{RETENTION_OUTCOME_LABEL[r.outcome]}</Badge> <span className="ml-2">{fmtDate(r.date)}. {r.reason}</span></p> : <p className="text-sm text-slate-500">Not recorded yet. The student is still being followed up.</p>}
      {open && <ResultModal studentId={studentId} onClose={() => setOpen(false)} />}
    </Card>
  )
}

function SupportPanel({ studentId }: { studentId: string }) {
  const { db } = useDb()
  const [adding, setAdding] = useState<'support' | 'referral' | 'sfe' | 'escalation' | null>(null)
  const escalations = db.escalations.filter((e) => e.studentId === studentId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const rows = db.supportRecords.filter((r) => r.studentId === studentId).sort((a, b) => b.offeredOn.localeCompare(a.offeredOn))
  const sfe = db.sfeCases.filter((r) => r.studentId === studentId)
  return (
    <>
      <Card
        title="Support and referrals"
        className="lg:col-span-3"
        actions={<div className="flex gap-2"><Button variant="secondary" onClick={() => setAdding('support')}>Record support</Button><Button data-tour="refer" onClick={() => setAdding('referral')}>Refer to a department</Button></div>}
      >
        <SupportTable rows={rows} />
      </Card>
      <Card title="Escalations" className="lg:col-span-3" actions={<Button variant="secondary" data-tour="escalate" onClick={() => setAdding('escalation')}>Escalate</Button>}><EscalationTable rows={escalations} /></Card>
      <Card title="Student Finance" className="lg:col-span-3" actions={<Button variant="secondary" onClick={() => setAdding('sfe')}>Add follow-up</Button>}><SfeTable rows={sfe} /></Card>
      {(adding === 'support' || adding === 'referral') && <SupportModal studentId={studentId} initialType={adding === 'referral' ? 'referral' : 'one_to_one'} onClose={() => setAdding(null)} />}
      {adding === 'escalation' && <EscalateModal studentId={studentId} onClose={() => setAdding(null)} />}
      {adding === 'sfe' && <SfeModal studentId={studentId} onClose={() => setAdding(null)} />}
    </>
  )
}

function Contact({ label, value, copy }: { label: string; value: string; copy?: string }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="flex flex-wrap items-center gap-2">
        <span className="break-all tabular-nums">{value || '—'}</span>
        {value && <CopyButton text={copy ?? value} />}
      </dd>
    </div>
  )
}

function EditStudent({ student, onDone }: { student: Student; onDone: () => void }) {
  const { db, updateStudent } = useDb()
  const [f, setF] = useState(student)
  const [error, setError] = useState('')
  const set = <K extends keyof Student>(k: K, v: Student[K]) => setF((x) => ({ ...x, [k]: v }))
  const text = (k: keyof Student, label: string) => (
    <Field label={label}>
      <Input id={`student-${k}`} value={f[k] as string} onChange={(e) => set(k, e.target.value as never)} />
    </Field>
  )

  return (
    <Card title="Edit student record">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!f.firstName.trim() || !f.lastName.trim() || !f.ebsPersonCode.trim() || !f.uniStudentId.trim()) return setError('Name, EBS person code and uni student ID are required')
          const clash = db.students.find((x) => x.id !== f.id && (x.ebsPersonCode === f.ebsPersonCode.trim() || x.uniStudentId === f.uniStudentId.trim()))
          if (clash) return setError(`That EBS code or uni ID already belongs to ${studentName(clash)}`)
          updateStudent(f.id, f)
          onDone()
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {text('firstName', 'First name')}
          {text('lastName', 'Last name')}
          {text('ebsPersonCode', 'EBS person code')}
          {text('uniStudentId', 'Uni student ID')}
          {text('personalEmail', 'Personal email')}
          {text('uniEmail', 'Uni email')}
          {text('phone', 'Phone')}
          {text('emergencyContactName', 'Emergency contact name')}
          {text('emergencyContactPhone', 'Emergency contact phone')}
          <Field label="Group">
            <Select id="student-group" value={f.groupId} onChange={(e) => set('groupId', e.target.value)}>
              {db.groups.map((g) => <option key={g.id} value={g.id}>{g.code}</option>)}
            </Select>
          </Field>
          <Field label="New or returning" hint="For this intake">
            <Select id="student-entry" value={f.entry ?? 'new'} onChange={(e) => set('entry', e.target.value as StudentEntry)}>
              {(Object.keys(ENTRY_LABEL) as StudentEntry[]).map((k) => <option key={k} value={k}>{ENTRY_LABEL[k]}</option>)}
            </Select>
          </Field>
          <Field label="Status">
            <Select id="student-status" value={f.status} onChange={(e) => set('status', e.target.value as StudentStatus)}>
              <option value="active">Active</option>
              <option value="interrupted">Interrupted</option>
              <option value="withdrawn">Withdrawn</option>
            </Select>
          </Field>
        </div>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <div className="flex gap-2">
          <Button type="submit">Save</Button>
          <Button type="button" variant="secondary" onClick={onDone}>Cancel</Button>
        </div>
      </form>
    </Card>
  )
}

function ContactHistory({ studentId }: { studentId: string }) {
  const { db } = useDb()
  const [logging, setLogging] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [show, setShow] = useState<'all' | 'individual'>('all')
  const clearToast = useCallback(() => setToast(null), [])
  const s = db.students.find((x) => x.id === studentId)!
  const timeline = studentTimeline(db, s).filter((c) => show === 'all' || c.kind === 'individual')
  const last = lastReachedByStudent(db.comms).get(s.id)
  const days = daysSince(last)

  return (
    <Card
      title="Contact history"
      className="lg:col-span-3"
      actions={<Button onClick={() => setLogging(true)}>+ Log contact</Button>}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Last reached:{' '}
          {last ? <span className={days! > 30 ? 'font-medium text-amber-700' : ''}>{fmtDate(last)} ({days} days ago)</span> : <span className="font-medium text-rose-600">never</span>}
        </p>
        <Tabs value={show} onChange={setShow} options={[{ value: 'all', label: 'Include announcements' }, { value: 'individual', label: 'Direct contact only' }]} />
      </div>
      {timeline.length === 0 ? (
        <Empty>No contact logged with this student yet.</Empty>
      ) : (
        <ul className="divide-y divide-slate-100">
          {timeline.map((c) => <CommEntry key={c.id} c={c} showStudent={false} />)}
        </ul>
      )}
      <LogContactModal key={String(logging)} open={logging} studentIds={[s.id]} onClose={(msg) => { setLogging(false); if (msg) setToast(msg) }} />
      <Toast message={toast} onDone={clearToast} />
    </Card>
  )
}

function WellbeingPanel({ studentId }: { studentId: string }) {
  const { db } = useDb()
  const [sending, setSending] = useState(false)
  const cases = db.wellbeingCases.filter((c) => c.studentId === studentId).sort((a, b) => b.formSentAt.localeCompare(a.formSentAt))
  const current = cases.find((c) => c.status !== 'declined' && c.status !== 'closed')
  const past = cases.filter((c) => c !== current)
  return (
    <Card
      title="Wellbeing"
      className="lg:col-span-3"
      actions={!current && <Button variant="secondary" onClick={() => setSending(true)}>Wellbeing form sent</Button>}
    >
      {current ? <CaseDetail c={current} /> : <p className="text-sm text-slate-500">No open wellbeing referral or plan.</p>}
      {past.length > 0 && (
        <details className="mt-4 border-t border-slate-100 pt-3">
          <summary className="cursor-pointer text-sm text-slate-600">Earlier referrals ({past.length})</summary>
          <div className="mt-3 space-y-6">{past.map((c) => <CaseDetail key={c.id} c={c} />)}</div>
        </details>
      )}
      <SendFormModal key={String(sending)} open={sending} studentId={studentId} onClose={() => setSending(false)} />
    </Card>
  )
}
