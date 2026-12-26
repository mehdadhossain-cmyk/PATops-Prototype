import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AbsenceRequestModal, AbsenceRequests, DueDate, StageModal } from '../components/Stages'
import { Badge, Button, Card, Empty, PageHeader, Select, Stat, Tabs, cx } from '../components/ui'
import { localDate, plusDays } from '../data/dates'
import { campusName, fmtDate, seesAllCampuses, studentName, userName, visibleStudents } from '../data/logic'
import { ATTEMPTS_NEEDED, canDecideAbsence, canDoStep, canRunStages, currentStep, nextStep, noReplies, readyForStage1, visibleCases, visibleRequests } from '../data/stages'
import type { Student } from '../data/types'
import { downloadExcel } from '../lib/excel'
import { useDb } from '../store/db'

type Tab = 'open' | 'start' | 'replies' | 'absence' | 'closed'
const PAGE = 40

export function StagesPage() {
  const { db, me, startStage } = useDb()
  const [params, setParams] = useSearchParams()
  const [campus, setCampus] = useState('')
  const [stage, setStage] = useState('')
  const [doing, setDoing] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [limit, setLimit] = useState(PAGE)
  const data = useMemo(() => {
    if (!me) return null
    const students = visibleStudents(db, me)
    const group = new Map(db.groups.map((g) => [g.id, g]))
    const inCampus = (s?: Student) => !!s && (!campus || group.get(s.groupId)?.campusId === campus)
    const byId = new Map(students.map((s) => [s.id, s]))
    return {
      byId, group,
      cases: visibleCases(db, me).filter((c) => inCampus(byId.get(c.studentId))),
      start: readyForStage1(db, me).filter((r) => inCampus(r.student)),
      replies: noReplies(db, new Set(students.filter((s) => s.status === 'active' && inCampus(s)).map((s) => s.id)), plusDays(localDate(), -14)),
      requests: visibleRequests(db, me).filter((r) => inCampus(byId.get(r.studentId))),
    }
  }, [db, me, campus])
  if (!me || !data) return null
  const run = canRunStages(me)
  const tab = (params.get('tab') ?? 'open') as Tab
  const open = data.cases.filter((c) => !c.closedOn)
  const closed = data.cases.filter((c) => c.closedOn)
  const today = localDate()
  const withNext = open.map((c) => ({ c, next: nextStep(db, c) })).sort((a, b) => (a.next.due ?? '9').localeCompare(b.next.due ?? '9'))
  const rows = withNext.filter((x) => !stage || String(currentStep(x.c).stage) === stage)
  const late = withNext.filter((x) => x.next.due && x.next.due < today).length
  const waiting = data.requests.filter((r) => !r.decision)
  const Name = ({ id }: { id: string }) => {
    const s = data.byId.get(id)
    const g = s && data.group.get(s.groupId)
    return <><Link to={`/students/${id}?tab=risk`} className="font-medium hover:text-brand-600">{s && studentName(s)}</Link><div className="text-slate-600">{g?.code}{me.role !== 'pat' && g?.patId && `, ${userName(db, g.patId)}`}</div></>
  }
  const head = (cols: string[]) => <thead className="text-left text-xs text-slate-500"><tr className="border-b border-slate-100">{cols.map((c, i) => <th key={i} className={cx('py-2 pr-4 font-medium', c === 'Reason' && cols.length > 3 && 'hidden sm:table-cell')}>{c}</th>)}</tr></thead>
  const more = (n: number) => n > limit && <div className="mt-4 text-center"><Button variant="secondary" onClick={() => setLimit(limit + PAGE)}>Show more ({n - limit} remaining)</Button></div>
  const doingCase = open.find((c) => c.id === doing)

  const exportExcel = () => downloadExcel(`attendance-stages-${today}.xlsx`, [{
    name: 'Open cases', columns: ['Student', 'EBS person code', 'Group', 'Campus', 'PAT', 'Stage', 'Started', 'Reason', 'Letter sent', 'Meeting', 'Next step', 'Due'],
    rows: withNext.map(({ c, next }) => {
      const s = data.byId.get(c.studentId)!, g = data.group.get(s.groupId), step = currentStep(c)
      return [studentName(s), s.ebsPersonCode, g?.code ?? '', campusName(db, g?.campusId ?? null), userName(db, g?.patId ?? null), step.stage, step.startedOn, c.trigger, step.letterSentOn ?? '', step.meetingOn ?? '', next.label, next.due ?? '']
    }),
  }])

  return (
    <div>
      <PageHeader
        title="Attendance stages"
        subtitle="The three stages in the attendance policy. A student moves up only after two teaching weeks without improvement."
        actions={
          <>
            {seesAllCampuses(me.role) && <Select aria-label="Campus" value={campus} onChange={(e) => setCampus(e.target.value)} className="sm:w-auto!"><option value="">All campuses</option>{db.campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}
            <Button variant="secondary" onClick={exportExcel}>Export to Excel</Button>
            <Button onClick={() => setAsking(true)}>Request an authorised absence</Button>
          </>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4" data-tour="stage-stats">
        <Stat label="Due to start Stage 1" value={data.start.length} tone={data.start.length ? 'warn' : 'good'} />
        <Stat label="Open cases" value={open.length} hint={`Stage 1: ${open.filter((c) => currentStep(c).stage === 1).length}, Stage 2: ${open.filter((c) => currentStep(c).stage === 2).length}, Stage 3: ${open.filter((c) => currentStep(c).stage === 3).length}`} />
        <Stat label="Next step late" value={late} tone={late ? 'bad' : 'good'} />
        <Stat label="Absence requests waiting" value={waiting.length} tone={waiting.length ? 'warn' : 'good'} hint={`${waiting.filter((r) => canDecideAbsence(db, r, me)).length} for you to decide`} />
      </div>
      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3 overflow-x-auto">
          <Tabs value={tab} onChange={(t) => { setLimit(PAGE); setParams(t === 'open' ? {} : { tab: t }, { replace: true }) }} options={[{ value: 'open', label: `Open cases (${open.length})` }, { value: 'start', label: `Due to start (${data.start.length})` }, { value: 'replies', label: `No reply (${data.replies.length})` }, { value: 'absence', label: `Authorised absence (${waiting.length})` }, { value: 'closed', label: 'Closed' }]} />
          {tab === 'open' && <Select aria-label="Stage" value={stage} onChange={(e) => setStage(e.target.value)} className="sm:w-auto!"><option value="">All stages</option><option value="1">Stage 1</option><option value="2">Stage 2</option><option value="3">Stage 3</option></Select>}
        </div>

        {tab === 'open' && (rows.length === 0 ? <Empty>No open cases.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-tour="stage-table">
              {head(['Student', 'Stage', 'Reason', 'Next step', 'By', ''])}
              <tbody className="divide-y divide-slate-100">
                {rows.slice(0, limit).map(({ c, next }) => {
                  const s = currentStep(c)
                  return (
                    <tr key={c.id} className="align-top">
                      <td className="py-2.5 pr-4"><Name id={c.studentId} /></td>
                      <td className="py-2.5 pr-4"><Badge tone={s.stage === 3 ? 'red' : s.stage === 2 ? 'amber' : 'blue'}>Stage {s.stage}</Badge></td>
                      <td className="hidden py-2.5 pr-4 sm:table-cell">{c.trigger}</td>
                      <td className="py-2.5 pr-4">{next.label}</td>
                      <td className="py-2.5 pr-4"><DueDate due={next.due} /></td>
                      <td className="py-2.5 text-right">{canDoStep(db, c, me) && <Button variant="secondary" onClick={() => setDoing(c.id)}>{next.action === 'approve' ? 'Approve' : 'Record'}</Button>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {more(rows.length)}
          </div>
        ))}

        {tab === 'start' && (data.start.length === 0 ? <Empty>Nobody is due to start.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-tour="stage-start-table">
              {head(['Student', 'Reason', ''])}
              <tbody className="divide-y divide-slate-100">
                {data.start.slice(0, limit).map((r) => (
                  <tr key={r.student.id}>
                    <td className="py-2.5 pr-4"><Name id={r.student.id} /></td>
                    <td className="py-2.5 pr-4">{r.trigger}</td>
                    <td className="py-2.5 text-right">{run ? <Button variant="secondary" onClick={() => startStage(r.student.id, r.trigger)}>Start Stage 1</Button> : 'With the Attendance and Engagement team'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {more(data.start.length)}
          </div>
        ))}

        {tab === 'replies' && (
          <>
            <p className="mb-3 text-sm">A student counts as not responding after {ATTEMPTS_NEEDED} attempts over 5 working days.</p>
            {data.replies.length === 0 ? <Empty>Everyone who was contacted has replied.</Empty> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-tour="no-reply-table">
                  {head(['Student', 'Attempts', 'Methods', 'First attempt', ''])}
                  <tbody className="divide-y divide-slate-100">
                    {data.replies.slice(0, limit).map((r) => (
                      <tr key={r.studentId}>
                        <td className="py-2.5 pr-4"><Name id={r.studentId} /></td>
                        <td className="py-2.5 pr-4 tabular-nums">{Math.min(r.attempts, ATTEMPTS_NEEDED)} of {ATTEMPTS_NEEDED}</td>
                        <td className={cx('py-2.5 pr-4 tabular-nums', r.methods < 2 && 'text-rose-600')}>{r.methods}{r.methods < 2 && ', use another method'}</td>
                        <td className="py-2.5 pr-4">{fmtDate(r.first)}</td>
                        <td className="py-2.5"><Badge tone={r.notResponding ? 'red' : 'amber'}>{r.notResponding ? 'Not responding' : 'Keep trying'}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {more(data.replies.length)}
              </div>
            )}
          </>
        )}

        {tab === 'absence' && <AbsenceRequests rows={data.requests} />}

        {tab === 'closed' && (closed.length === 0 ? <Empty>No closed cases.</Empty> : (
          <ul className="divide-y divide-slate-100 text-sm">{closed.map((c) => <li key={c.id} className="flex flex-wrap gap-x-6 gap-y-1 py-2.5"><span className="w-64"><Name id={c.studentId} /></span><span>Reached Stage {currentStep(c).stage}. Closed {fmtDate(c.closedOn)}. {c.closedReason}</span></li>)}</ul>
        ))}
      </Card>
      {doingCase && <StageModal c={doingCase} onClose={() => setDoing(null)} />}
      {asking && <AbsenceRequestModal onClose={() => setAsking(false)} />}
    </div>
  )
}
