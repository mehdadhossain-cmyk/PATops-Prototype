import { useMemo, useState } from 'react'
import { AbsenceBadge, ContactTable, fmtDay } from '../components/Absence'
import { Badge, Button, Card, Empty, PageHeader, Progress, Select, Stat, Tabs } from '../components/ui'
import { Link } from 'react-router-dom'
import { absences, ABSENCE_STATUS_LABEL, contactList, isOpen, onTimeRate, patContactList, unmarkedRegisters, type Absence } from '../data/absence'
import { localDate, plusDays, weekStart } from '../data/dates'
import { campusName, channelsLabel, coveredGroups, fmtDateTime, seesAllCampuses, studentName, userName, visibleGroups } from '../data/logic'
import { currentTarget } from '../data/kpis'
import { OUTCOME_LABEL, type Group, type User } from '../data/types'
import { downloadExcel } from '../lib/excel'
import { useDb } from '../store/db'

const REPORT_DAYS = 28

export function AbsentPage() {
  const { me } = useDb()
  if (!me) return null
  return me.role === 'pat' ? <PatList me={me} /> : <TeamList me={me} />
}

function PatList({ me }: { me: User }) {
  const { db } = useDb()
  const list = useMemo(() => patContactList(db, me), [db, me])
  const rate = useMemo(() => onTimeRate(absences(db, visibleGroups(db, me), { from: plusDays(localDate(), -REPORT_DAYS) }).filter((a) => a.patId === me.id)), [db, me])
  const covering = coveredGroups(db, me.id)
  const target = currentTarget(db.kpiTargets, 'contacted_on_time')?.target ?? 0
  const n = (s: string) => list.filter((r) => r.status === s).length

  return (
    <div>
      <PageHeader title="Contact absent students" subtitle="Contact each student on the day they were absent, or by the end of the next working day. Saving the contact takes them off this list." />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Late" value={n('late')} tone={n('late') ? 'bad' : 'good'} hint="Deadline has passed" />
        <Stat label="Due today" value={n('due_today')} tone={n('due_today') ? 'warn' : 'good'} />
        <Stat label="Due next working day" value={n('due_next')} />
        <Stat label="Contacted on time" value={rate.percent === null ? 'No data' : `${rate.percent}%`} tone={(rate.percent ?? 0) >= target ? 'good' : 'warn'} hint={`Last 4 weeks. Target ${target}%`} />
      </div>
      {covering.length > 0 && (
        <p className="mb-4 rounded-lg bg-brand-50 p-3 text-sm text-brand-900">
          You are also covering {covering.map((g) => `${g.code} for ${userName(db, g.patId)}`).join(', ')}. Their absent students are on your list.
        </p>
      )}
      <Card title="Students to contact"><ContactTable rows={list} /></Card>
      <Unmarked groups={visibleGroups(db, me)} />
    </div>
  )
}

type Tab = 'daily' | 'open' | 'report'
type ReportBy = 'pat' | 'group' | 'campus' | 'week'

function TeamList({ me }: { me: User }) {
  const { db } = useDb()
  const [tab, setTab] = useState<Tab>('daily')
  const [campus, setCampus] = useState(me.campusId ?? '')
  const groups = useMemo(() => visibleGroups(db, me).filter((g) => !campus || g.campusId === campus), [db, me, campus])
  const all = useMemo(() => absences(db, groups, { from: plusDays(localDate(), -REPORT_DAYS) }), [db, groups])
  const recent = useMemo(() => absences(db, groups), [db, groups])
  const open = useMemo(() => contactList(recent), [recent])
  const rate = onTimeRate(all)
  const target = currentTarget(db.kpiTargets, 'contacted_on_time')?.target ?? 0
  const late = open.filter((r) => r.status === 'late').length

  return (
    <div>
      <PageHeader
        title="Absent students"
        subtitle={`${campusName(db, campus || null)}. Each absent student should be contacted the same day or by the end of the next working day.`}
        actions={seesAllCampuses(me.role) && (
          <Select aria-label="Campus" value={campus} onChange={(e) => setCampus(e.target.value)}>
            <option value="">All campuses</option>
            {db.campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        )}
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Late" value={late} tone={late ? 'bad' : 'good'} hint="Not contacted by the deadline" />
        <Stat label="Due today" value={open.filter((r) => r.status === 'due_today').length} tone="warn" />
        <Stat label="Contacted on time" value={rate.percent === null ? 'No data' : `${rate.percent}%`} tone={(rate.percent ?? 0) >= target ? 'good' : 'warn'} hint={`Last 4 weeks. Target ${target}%`} />
        <Stat label="Registers not marked" value={unmarkedRegisters(db, groups).length} hint="Not counted as absence" />
      </div>
      <div className="mb-4">
        <Tabs value={tab} onChange={setTab} options={[{ value: 'daily', label: 'Daily list by PAT' }, { value: 'open', label: `Still to contact (${open.length})` }, { value: 'report', label: 'Contacted on time' }]} />
      </div>
      {tab === 'daily' && <DailyList items={recent} />}
      {tab === 'open' && <Card title="Still to contact"><ContactTable rows={open} showPat canLog={false} /></Card>}
      {tab === 'report' && <OnTimeReport items={all} />}
      <Unmarked groups={groups} />
    </div>
  )
}

/** Every absent student for one day, grouped by PAT, with who has been contacted. */
function DailyList({ items }: { items: Absence[] }) {
  const { db } = useDb()
  const dates = [...new Set(items.map((a) => a.date))].sort().reverse()
  const [chosen, setChosen] = useState('')
  const [openPat, setOpenPat] = useState<string | null>(null)
  // Today's classes may still be running, so the last finished day opens first.
  const date = dates.includes(chosen) ? chosen : dates.find((d) => d < localDate()) ?? dates[0]
  if (!date) return <Card><Empty>No absences in the last two weeks.</Empty></Card>
  const day = items.filter((a) => a.date === date)
  const pats = [...new Set(day.map((a) => a.patId ?? ''))]
    .map((id) => ({ id, name: id ? userName(db, id) : 'No PAT', rows: day.filter((a) => (a.patId ?? '') === id) }))
    .sort((a, b) => Number(!a.id) - Number(!b.id) || b.rows.filter(isOpen).length - a.rows.filter(isOpen).length || a.name.localeCompare(b.name))
  const student = (id: string) => db.students.find((s) => s.id === id)!

  const exportDay = () => downloadExcel(`absent-students-${date}.xlsx`, [{
    name: fmtDay(date),
    columns: ['PAT', 'Student', 'EBS person code', 'Group', 'Phone', 'Status', 'Contact by', 'Contacted at', 'Method', 'Result'],
    rows: pats.flatMap((p) => p.rows.map((a) => {
      const s = student(a.studentId)
      return [p.name, studentName(s), s.ebsPersonCode, a.group.code, s.phone, ABSENCE_STATUS_LABEL[a.status], a.due, a.contact ? fmtDateTime(a.contact.at) : '', a.contact ? channelsLabel(a.contact) : '', a.contact ? OUTCOME_LABEL[a.contact.outcome] : '']
    })),
  }])

  return (
    <Card
      title={`${day.length} absent on ${fmtDay(date)}, ${day.filter((a) => !isOpen(a)).length} contacted`}
      actions={
        <div className="flex shrink-0 gap-2">
          <Select aria-label="Day" value={date} onChange={(e) => setChosen(e.target.value)}>
            {dates.map((d) => <option key={d} value={d}>{fmtDay(d)}</option>)}
          </Select>
          <Button variant="secondary" onClick={exportDay} className="shrink-0">Export to Excel</Button>
        </div>
      }
    >
      <ul className="divide-y divide-slate-100" data-tour="daily-list">
        {pats.map((p) => {
          const done = p.rows.filter((a) => !isOpen(a)).length
          const isOpenRow = openPat === p.id
          return (
            <li key={p.id} className="py-2">
              <button type="button" aria-expanded={isOpenRow} onClick={() => setOpenPat(isOpenRow ? null : p.id)} className="flex w-full items-center gap-4 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-50">
                <span className="w-4 text-slate-400">{isOpenRow ? '−' : '+'}</span>
                <span className="w-44 truncate font-medium">{p.name}</span>
                <span className="w-24 tabular-nums">{p.rows.length} absent</span>
                <span className="hidden flex-1 sm:block"><Progress value={(done / p.rows.length) * 100} /></span>
                <span className="w-28 text-right tabular-nums">{done} contacted</span>
              </button>
              {isOpenRow && (
                <ul className="mt-1 ml-10 divide-y divide-slate-100 text-sm">
                  {p.rows.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-3 py-2">
                      <Link to={`/students/${a.studentId}`} className="w-44 truncate hover:text-brand-600">{studentName(student(a.studentId))}</Link>
                      <span className="w-44 text-xs text-slate-500">{a.group.code}</span>
                      <AbsenceBadge status={a.status} />
                      {a.contact && <span className="text-xs text-slate-500">{channelsLabel(a.contact)}, {OUTCOME_LABEL[a.contact.outcome].toLowerCase()}, {fmtDateTime(a.contact.at)}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

function OnTimeReport({ items }: { items: Absence[] }) {
  const { db } = useDb()
  const [by, setBy] = useState<ReportBy>('pat')
  const target = currentTarget(db.kpiTargets, 'contacted_on_time')?.target ?? 0
  const key = (a: Absence): string => ({ pat: a.patId ? userName(db, a.patId) : 'No PAT', group: a.group.code, campus: campusName(db, a.group.campusId), week: weekStart(a.date) })[by]
  const buckets = new Map<string, Absence[]>()
  for (const a of items) buckets.set(key(a), [...(buckets.get(key(a)) ?? []), a])
  const rows = [...buckets].map(([k, list]) => ({ k, label: by === 'week' ? `Week of ${fmtDay(k)}` : k, ...onTimeRate(list) }))
    .sort((a, b) => (by === 'week' ? b.k.localeCompare(a.k) : (a.percent ?? 101) - (b.percent ?? 101)))

  return (
    <Card
      title="Share of absent students contacted on time, last 4 weeks"
      actions={<Button variant="secondary" onClick={() => downloadExcel('contacted-on-time.xlsx', [{ name: 'Contacted on time', columns: [by, 'Absences', 'On time', 'Percent'], rows: rows.map((r) => [r.label, r.total, r.onTime, r.percent]) }])}>Export to Excel</Button>}
    >
      <div className="mb-4"><Tabs value={by} onChange={setBy} options={[{ value: 'pat', label: 'By PAT' }, { value: 'group', label: 'By group' }, { value: 'campus', label: 'By campus' }, { value: 'week', label: 'By week' }]} /></div>
      <ul className="space-y-2.5 text-sm">
        {rows.map((r) => (
          <li key={r.k} className="flex items-center gap-4">
            <span className="w-48 truncate">{r.label}</span>
            <span className="flex-1"><Progress value={r.percent ?? 0} tone={(r.percent ?? 0) >= target ? 'good' : (r.percent ?? 0) >= target - 20 ? 'warn' : 'bad'} /></span>
            <span className="w-12 text-right font-medium tabular-nums">{r.percent === null ? '' : `${r.percent}%`}</span>
            <span className="w-24 text-right text-xs text-slate-500 tabular-nums">{r.onTime} of {r.total}</span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Unmarked({ groups }: { groups: Group[] }) {
  const { db } = useDb()
  const rows = unmarkedRegisters(db, groups)
  if (!rows.length) return null
  return (
    <Card title="Registers not marked yet" className="mt-5">
      <p className="mb-3 text-sm text-slate-600">These classes were held but nobody has marked the register, so absence is not known.</p>
      <ul className="flex flex-wrap gap-2 text-sm">
        {rows.slice(0, 12).map((r) => <li key={r.id}><Badge tone="amber">{groups.find((g) => g.id === r.groupId)?.code}, {fmtDay(r.date)}</Badge></li>)}
      </ul>
    </Card>
  )
}
