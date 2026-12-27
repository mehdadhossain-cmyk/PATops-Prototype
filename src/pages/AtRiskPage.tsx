import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Sparkline } from '../components/AttendanceChart'
import { AttendanceValue, StageBadge } from '../components/Risk'
import { WellbeingBadge } from '../components/Wellbeing'
import { Badge, Button, Card, Empty, Input, PageHeader, Select, Stat, Tabs, cx } from '../components/ui'
import { campusName, can, daysSince, fmtDate, isTop, intakeLabel, seesAllCampuses, studentName, userName, visibleStudents } from '../data/logic'
import { canSeeConfidential, CONFIDENTIAL_ID, latestComments, latestWeekEnding, NO_ACTION_DAYS, RISK_WEEKS_ABSENT, RISK_THRESHOLD, riskRows, type RiskRow } from '../data/risk'
import { STAGE_LABEL, type RetentionStage, type Student } from '../data/types'
import { activePlanStudentIds } from '../data/wellbeing'
import { downloadExcel } from '../lib/excel'
import { daysLabel, RiskDates } from '../components/RiskDates'
import { riskDates } from '../data/riskDates'
import { RiskFactorsModal } from '../components/RiskFactors'
import { lastContact } from '../data/absence'
import { useDb } from '../store/db'

type Tab = 'risk' | 'recovering' | 'dates'
const PAGE = 50

export function AtRiskPage() {
  const { db, me } = useDb()
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'dates' ? 'dates' : params.get('tab') === 'recovering' ? 'recovering' : 'risk'
  const setTab = (t: Tab) => setParams(t === 'risk' ? {} : { tab: t }, { replace: true })
  const [q, setQ] = useState('')
  const [campus, setCampus] = useState('')
  const [intake, setIntake] = useState('')
  const [stage, setStage] = useState<RetentionStage | ''>('')
  const [factor, setFactor] = useState('')
  const [groupId, setGroupId] = useState('')
  const [settings, setSettings] = useState(false)
  const [onlyNew, setOnlyNew] = useState(false)
  const [onlyStale, setOnlyStale] = useState(false)
  const [limit, setLimit] = useState(PAGE)

  const { atRisk, recovering } = useMemo(() => (me ? riskRows(db, me) : { atRisk: [], recovering: [] }), [db, me])
  const periods = useMemo(() => (me && tab === 'dates' ? riskDates(db, me) : []), [db, me, tab])
  const groupById = useMemo(() => new Map(db.groups.map((g) => [g.id, g])), [db.groups])
  const onPlan = useMemo(() => activePlanStudentIds(db), [db])
  if (!me) return null
  const staff = me.role !== 'pat'
  const activeCount = visibleStudents(db, me).filter((s) => s.status === 'active').length
  const week = latestWeekEnding(db)

  const matchesStudent = (s: Student) => {
    const g = groupById.get(s.groupId)
    return (!q || `${studentName(s)} ${s.ebsPersonCode}`.toLowerCase().includes(q.toLowerCase())) && (!campus || g?.campusId === campus) && (!intake || g?.intakeId === intake) && (!groupId || s.groupId === groupId)
  }
  const rows = (tab === 'risk' ? atRisk : recovering)
    .filter((r) => matchesStudent(r.student))
    .filter((r) => !stage || r.stage === stage)
    .filter((r) => !factor || r.factors.some((f) => f.factor.id === factor))
    .filter((r) => !onlyNew || r.att.newlyAtRisk)
    .filter((r) => !onlyStale || r.noRecentAction)
    .sort((a, b) => (a.att.current ?? 0) - (b.att.current ?? 0))

  const groups = [...new Set([...atRisk, ...recovering, ...periods].map((r) => r.student.groupId))].map((id) => groupById.get(id)!).sort((a, b) => a.code.localeCompare(b.code))
  const exportExcel = () =>
    downloadExcel(`risk-tracker-${week ?? 'students'}.xlsx`, [{
      name: tab === 'risk' ? 'At risk' : 'Recovering',
      columns: ['Student', 'EBS person code', 'Uni student ID', 'Group', 'Campus', 'PAT', 'Attendance %', 'Change', 'Weeks absent in a row', 'Risk factors', 'PAT note', 'PAT Admin comment', 'Last contact', 'Follow-up date', 'Stage', 'On wellbeing plan'],
      rows: rows.map((r) => {
        const g = groupById.get(r.student.groupId)
        const c = latestComments(db, r.student.id)
        const last = lastContact(db, r.student.id)
        return [studentName(r.student), r.student.ebsPersonCode, r.student.uniStudentId, g?.code ?? '', g ? campusName(db, g.campusId) : '', userName(db, g?.patId ?? null),
          r.att.current, r.att.change, r.weeksAbsent, r.factors.map((f) => `${f.factor.label}${f.identifiedOn ? ` (identified ${f.identifiedOn}, open ${daysLabel(f.daysOpen)})` : ''}`).join('; '), c.pat?.text ?? '', c.admin?.text ?? '',
          last ? fmtDate(last.at) : 'None', last?.followUpDate ?? '', STAGE_LABEL[r.stage], onPlan.has(r.student.id) ? 'Yes' : '']
      }),
    }])

  return (
    <div>
      <PageHeader
        title="At-risk students"
        subtitle={`Any one of the 13 high-risk factors adds a student. Attendance at or below ${RISK_THRESHOLD}%, ${RISK_WEEKS_ABSENT} weeks absent and missed assessments are added automatically.${week ? ` Attendance is from the week ending ${fmtDate(week)}.` : ''}`}
        actions={
          <>
            {can(me, 'attendance') && <Link to="/attendance"><Button variant="secondary">Upload attendance</Button></Link>}
            {(isTop(me.role) || can(me, 'attendance')) && <Button variant="secondary" onClick={() => setSettings(true)}>Risk factors</Button>}
            {tab !== 'dates' && <Button variant="secondary" onClick={exportExcel}>Export to Excel</Button>}
          </>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="At risk now" value={atRisk.length} tone={atRisk.length ? 'bad' : 'good'} hint={`${activeCount ? Math.round((atRisk.length / activeCount) * 100) : 0}% of ${activeCount.toLocaleString()} active students`} />
        <Stat label="Newly at or below 65%" value={atRisk.filter((r) => r.att.newlyAtRisk).length} tone="warn" />
        <Stat label={`No action in ${NO_ACTION_DAYS} days`} value={atRisk.filter((r) => r.noRecentAction).length} tone={atRisk.some((r) => r.noRecentAction) ? 'bad' : 'good'} hint="No retention note or contact" />
        <Stat label="Recovered" value={recovering.length} tone="good" hint="Ready for a result" />
      </div>

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Tabs value={tab} onChange={(t) => { setTab(t); setLimit(PAGE); if (t === 'dates' && factor === CONFIDENTIAL_ID) setFactor('') }} options={[{ value: 'risk', label: `At risk (${atRisk.length})` }, { value: 'recovering', label: `Recovered (${recovering.length})` }, { value: 'dates', label: 'Risk dates' }]} />
          {tab !== 'dates' && <>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} /> Newly at risk</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyStale} onChange={(e) => setOnlyStale(e.target.checked)} /> No action in {NO_ACTION_DAYS} days</label>
          </>}
        </div>
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Input id="risk-q" placeholder="Search name or EBS code…" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE) }} />
          {seesAllCampuses(me.role) && (
            <Select id="risk-campus" value={campus} onChange={(e) => setCampus(e.target.value)}>
              <option value="">All campuses</option>
              {db.campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          )}
          <Select id="risk-intake" value={intake} onChange={(e) => setIntake(e.target.value)}>
            <option value="">All intakes</option>
            {db.intakes.map((i) => <option key={i.id} value={i.id}>{intakeLabel(db, i.id)}</option>)}
          </Select>
          <Select id="risk-group" aria-label="Group" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">All groups</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.code}</option>)}
          </Select>
          <Select id="risk-factor" aria-label="Risk factor" value={factor} onChange={(e) => setFactor(e.target.value)}>
            <option value="">All risk factors</option>
            {db.riskFactors.filter((f) => f.active && (!f.confidential || canSeeConfidential(me))).map((f) => <option key={f.id} value={f.id}>{f.no ? `${f.no}. ` : ''}{f.label}</option>)}
            {tab !== 'dates' && !canSeeConfidential(me) && <option value={CONFIDENTIAL_ID}>Confidential concern</option>}
          </Select>
          {tab !== 'dates' && <Select id="risk-stage-filter" value={stage} onChange={(e) => setStage(e.target.value as RetentionStage | '')}>
            <option value="">All stages</option>
            {(Object.keys(STAGE_LABEL) as RetentionStage[]).map((k) => <option key={k} value={k}>{STAGE_LABEL[k]}</option>)}
          </Select>}
        </div>

        {tab === 'dates' ? (
          <RiskDates rows={periods.filter((r) => matchesStudent(r.student) && (!factor || r.factor.id === factor))} />
        ) : rows.length === 0 ? (
          <Empty>{tab === 'risk' ? 'No at-risk students match these filters.' : 'Nobody is waiting to be resolved.'}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-tour="risk-table">
              <thead className="text-left text-xs text-slate-500">
                <tr className="border-b border-slate-100">
                  <th className="py-2 pr-4 font-medium">Student</th>
                  <th className="py-2 pr-4 font-medium">Attendance</th>
                  <th className="py-2 pr-4 font-medium">Risk factors</th>
                  <th className="py-2 pr-4 font-medium">Latest comments</th>
                  <th className="py-2 pr-4 font-medium">Last action</th>
                  <th className="py-2 pr-4 font-medium">Stage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.slice(0, limit).map((r) => <Row key={r.student.id} r={r} staff={staff} onPlan={onPlan.has(r.student.id)} />)}
              </tbody>
            </table>
          </div>
        )}
        {tab !== 'dates' && rows.length > limit && (
          <div className="mt-4 text-center">
            <Button variant="secondary" onClick={() => setLimit((l) => l + PAGE * 2)}>Show more ({rows.length - limit} remaining)</Button>
          </div>
        )}
      </Card>
      {settings && <RiskFactorsModal onClose={() => setSettings(false)} />}
    </div>
  )
}

function Row({ r, staff, onPlan }: { r: RiskRow; staff: boolean; onPlan: boolean }) {
  const { db } = useDb()
  const g = db.groups.find((x) => x.id === r.student.groupId)
  const since = daysSince(r.lastAction)
  const c = latestComments(db, r.student.id)
  return (
    <tr className="align-top hover:bg-slate-50">
      <td className="py-2.5 pr-4">
        <Link to={`/students/${r.student.id}?tab=risk`} className="font-medium hover:text-brand-600">{studentName(r.student)}</Link>
        {r.att.newlyAtRisk && <span className="ml-2"><Badge tone="amber">New</Badge></span>}
        {onPlan && <span className="ml-2"><WellbeingBadge /></span>}
        <div className="text-xs text-slate-500">{g?.code}</div>
        {staff && <div className="text-xs text-slate-500">{g?.patId ? userName(db, g.patId) : 'No PAT'}</div>}
      </td>
      <td className="py-2.5 pr-4"><AttendanceValue value={r.att.current} change={r.att.change} /><div className="mt-1"><Sparkline history={r.att.history} /></div></td>
      <td className="py-2.5 pr-4">
        <ul className="space-y-1">
          {r.factors.map((f) => <li key={f.flagId ?? f.factor.id}><span className="block">{f.factor.label}</span>{f.identifiedOn && <span className="block text-xs text-slate-500">Identified {fmtDate(f.identifiedOn)}, open {daysLabel(f.daysOpen)}</span>}</li>)}
        </ul>
      </td>
      <td className="max-w-xs py-2.5 pr-4">
        {c.pat && <p className="line-clamp-2"><span className="font-medium">PAT:</span> {c.pat.text}</p>}
        {c.admin && <p className="mt-1 line-clamp-2"><span className="font-medium">PAT Admin:</span> {c.admin.text}</p>}
        {!c.pat && !c.admin && <span className="text-slate-500">No comments yet</span>}
      </td>
      <td className={cx('py-2.5 pr-4 whitespace-nowrap', r.noRecentAction ? 'font-medium text-rose-600' : 'text-slate-600')}>
        {r.lastAction ? fmtDate(r.lastAction) : 'None'}
        {r.lastAction && <div className="text-xs">{since === 0 ? 'today' : since === 1 ? 'yesterday' : `${since} days ago`}</div>}
      </td>
      <td className="py-2.5 pr-4"><StageBadge stage={r.stage} /></td>
    </tr>
  )
}
