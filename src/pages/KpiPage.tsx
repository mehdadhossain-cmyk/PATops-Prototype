import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AttendanceValue } from '../components/Risk'
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, cx } from '../components/ui'
import { campusName, fmtDate, isTop, seesAllCampuses, userName, visibleGroups } from '../data/logic'
import { currentTarget, groupAttendance, KPIS, kpiResults, singleCampus, type KpiDef, type KpiResult } from '../data/kpis'
import { leadFor, signOffRate } from '../data/weekly'
import { downloadExcel } from '../lib/excel'
import { useDb } from '../store/db'

export function KpiPage() {
  const { db, me } = useDb()
  const [campus, setCampus] = useState('')
  const [patId, setPatId] = useState('')
  const [days, setDays] = useState(14)
  const [editing, setEditing] = useState<KpiDef | null>(null)
  const [leadCampus, setLeadCampus] = useState<string | null>(null)
  const mine = useMemo(() => (me ? visibleGroups(db, me).filter((g) => db.students.some((s) => s.groupId === g.id)) : []), [db, me])
  const groups = useMemo(() => mine.filter((g) => (!campus || g.campusId === campus) && (!patId || g.patId === patId)), [mine, campus, patId])
  const results = useMemo(() => kpiResults(db, groups, days), [db, groups, days])
  const byGroup = useMemo(() => groupAttendance(db, groups, days).sort((a, b) => (a.value ?? 101) - (b.value ?? 101)), [db, groups, days])
  if (!me) return null
  const pats = [...new Set(mine.filter((g) => !campus || g.campusId === campus).map((g) => g.patId))].filter((x): x is string => !!x).map((id) => ({ id, name: userName(db, id) })).sort((a, b) => a.name.localeCompare(b.name))
  const compareCampuses = seesAllCampuses(me.role) && !campus && !patId
  const compareRows = compareCampuses
    ? db.campuses.map((c) => ({ id: c.id, label: c.name, groups: groups.filter((g) => g.campusId === c.id) }))
    : me.role !== 'pat' && !patId ? pats.map((p) => ({ id: p.id, label: p.name, groups: groups.filter((g) => g.patId === p.id) })) : []
  const examples = KPIS.some((k) => currentTarget(db.kpiTargets, k.id)?.example)
  const attendanceTarget = currentTarget(db.kpiTargets, 'attendance', undefined, singleCampus(groups))?.target ?? 0

  const exportAll = () => downloadExcel('kpi-results.xlsx', [
    { name: 'KPIs', columns: ['No.', 'KPI', 'Result', 'Target', 'Change', 'Target met', 'Based on'], rows: results.map((r) => [r.def.no, r.def.label, r.value, r.target, r.change, r.met === null ? '' : r.met ? 'Yes' : 'No', r.basis]) },
    { name: 'Group attendance', columns: ['Group', 'PAT', 'Campus', 'Attendance %', 'Change'], rows: byGroup.map((g) => [g.group.code, userName(db, g.group.patId), campusName(db, g.group.campusId), g.value, g.change]) },
    { name: 'Target history', columns: ['KPI', 'Target', 'From', 'Set by'], rows: db.kpiTargets.map((t) => [KPIS.find((k) => k.id === t.kpiId)?.label ?? '', t.target, t.from, userName(db, t.setBy)]) },
  ])

  return (
    <div>
      <PageHeader
        title="KPI dashboard"
        subtitle={me.role === 'pat' ? 'Your groups against the targets.' : me.role === 'lead' ? `${campusName(db, me.campusId)} against the targets.` : 'Every campus against the targets.'}
        actions={<Button variant="secondary" onClick={exportAll}>Export to Excel</Button>}
      />
      <div className="mb-5 flex flex-wrap gap-3">
        {seesAllCampuses(me.role) && <Select aria-label="Campus" id="kpi-campus" value={campus} onChange={(e) => { setCampus(e.target.value); setPatId('') }} className="sm:w-auto!"><option value="">All campuses</option>{db.campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}
        {me.role !== 'pat' && <Select aria-label="PAT" value={patId} onChange={(e) => setPatId(e.target.value)} className="sm:w-auto!"><option value="">All PATs</option>{pats.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>}
        <Select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="sm:w-auto!"><option value={7}>Last 7 days</option><option value={14}>Last 2 weeks</option></Select>
      </div>
      {examples && <p className="mb-5 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Targets marked as examples are not confirmed yet. Management can change any target here.</p>}

      <h2 className="mb-3 font-semibold">The two main KPIs</h2>
      <div className="mb-6 grid gap-4 lg:grid-cols-2" data-tour="kpi-cards">
        {results.filter((r) => r.def.main).map((r) => <KpiCard key={r.def.id} r={r} days={days} campusId={singleCampus(groups)} onEdit={isTop(me.role) && !singleCampus(groups) ? () => setEditing(r.def) : undefined} />)}
      </div>
      <h2 className="mb-3 font-semibold">What PATs do to get there</h2>
      <div className="mb-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-tour="kpi-process">
        {results.filter((r) => !r.def.main).map((r) => <KpiCard key={r.def.id} r={r} days={days} campusId={singleCampus(groups)} onEdit={isTop(me.role) && !singleCampus(groups) ? () => setEditing(r.def) : undefined} />)}
      </div>

      <p className="mb-6 text-sm">Grades, pass rates and submission rates are not PAT KPIs, so they are not shown here.</p>

      {compareRows.length > 0 && (
        <Card title={compareCampuses ? 'PAT Leads side by side' : 'PATs side by side'} className="mb-5">
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-tour="kpi-compare">
              <thead className="text-left text-xs text-slate-500">
                <tr className="border-b border-slate-100"><th className="py-2 pr-4 font-medium">{compareCampuses ? 'PAT Lead' : 'PAT'}</th>{KPIS.filter((k) => k.compare).map((k) => <th key={k.id} className="py-2 pr-4 text-right font-medium">{k.label}</th>)}{compareCampuses && <><th className="py-2 pr-4 text-right font-medium">Weekly check signed on time</th><th /></>}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {compareRows.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2.5 pr-4 font-medium">{compareCampuses ? leadFor(db, row.id)?.name ?? 'No lead' : row.label}{compareCampuses && <div className="text-xs font-normal text-slate-500">{row.label}</div>}</td>
                    {kpiResults(db, row.groups, days).filter((r) => r.def.compare).map((r) => <td key={r.def.id} className={cx('py-2.5 pr-4 text-right tabular-nums', r.met === false && 'text-rose-600')}>{r.value === null ? 'No data' : `${r.value}${r.def.unit}`}{compareCampuses && r.leadTarget && <div className="text-xs text-slate-500">Target {r.target}{r.def.unit}</div>}</td>)}
                    {compareCampuses && <SignCells campusId={row.id} onEdit={isTop(me.role) ? () => setLeadCampus(row.id) : undefined} />}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm text-slate-500">Red means below the target. {compareCampuses ? 'A lead with their own target has it under the figure. Everyone else uses the general target.' : ''}</p>
        </Card>
      )}

      <Card title={`Group attendance, minimum ${attendanceTarget}%`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500"><tr className="border-b border-slate-100"><th className="py-2 pr-4 font-medium">Group</th><th className="py-2 pr-4 font-medium">PAT</th><th className="py-2 pr-4 font-medium">Campus</th><th className="py-2 pr-4 font-medium">Attendance</th><th className="py-2 pr-4 font-medium">Target</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {byGroup.slice(0, 15).map((g) => (
                <tr key={g.group.id}>
                  <td className="py-2 pr-4"><Link to={`/groups/${g.group.id}`} className="text-brand-700 hover:underline">{g.group.code}</Link></td>
                  <td className="py-2 pr-4">{g.group.patId ? userName(db, g.group.patId) : 'No PAT'}</td>
                  <td className="py-2 pr-4">{campusName(db, g.group.campusId)}</td>
                  <td className="py-2 pr-4"><AttendanceValue value={g.value} change={g.change} /></td>
                  <td className="py-2 pr-4">{g.value === null ? '' : <Badge tone={g.value >= attendanceTarget ? 'green' : 'amber'}>{g.value >= attendanceTarget ? 'Met' : 'Below'}</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {byGroup.length > 15 && <p className="mt-3 text-sm text-slate-500">The 15 lowest of {byGroup.length} groups. Export to Excel for all of them.</p>}
      </Card>
      {leadCampus && <LeadTargetsModal campusId={leadCampus} onClose={() => setLeadCampus(null)} />}
      {editing && <TargetModal def={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function SignCells({ campusId, onEdit }: { campusId: string; onEdit?: () => void }) {
  const { db } = useDb()
  const r = signOffRate(db, campusId)
  return (
    <>
      <td className={cx('py-2.5 pr-4 text-right tabular-nums', r.onTime < r.total && 'text-rose-600')}>{r.total ? `${r.onTime} of ${r.total}` : 'No data'}</td>
      <td className="py-2.5 text-right">{onEdit && <button type="button" onClick={onEdit} data-tour="lead-targets" className="text-brand-600 hover:underline">Set targets</button>}</td>
    </>
  )
}

/** Targets for one PAT Lead. Only the ones that were changed are saved. */
function LeadTargetsModal({ campusId, onClose }: { campusId: string; onClose: () => void }) {
  const { db, setKpiTarget } = useDb()
  const now = Object.fromEntries(KPIS.map((k) => [k.id, currentTarget(db.kpiTargets, k.id, undefined, campusId)]))
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(KPIS.map((k) => [k.id, String(now[k.id]?.target ?? '')])))
  const bad = (k: KpiDef) => { const v = values[k.id].trim(), n = Number(v); return v !== '' && (!Number.isFinite(n) || n < 0 || (k.unit === '%' && n > 100)) }
  const anyBad = KPIS.some(bad)
  const lead = leadFor(db, campusId)
  return (
    <Modal open title={`Targets for ${lead?.name ?? 'the PAT Lead'}, ${campusName(db, campusId)}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (anyBad) return; for (const k of KPIS) { const v = values[k.id].trim(); if (v !== '' && Number(v) !== now[k.id]?.target) setKpiTarget(k.id, Number(v), campusId) } onClose() }}>
        <p className="text-sm">The results come from the PATs on this campus.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {KPIS.map((k) => (
            <Field key={k.id} label={`${k.label}${k.unit ? ' (%)' : ''}`} hint={now[k.id]?.campusId ? 'Set for this lead' : 'General target'} error={bad(k) ? 'Enter a valid number' : undefined}>
              <Input id={`lead-target-${k.id}`} inputMode="decimal" value={values[k.id]} onChange={(e) => setValues({ ...values, [k.id]: e.target.value })} className="max-w-32" />
            </Field>
          ))}
        </div>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={anyBad}>Save targets</Button></div>
      </form>
    </Modal>
  )
}

function KpiCard({ r, days, campusId, onEdit }: { r: KpiResult; days: number; campusId: string | null; onEdit?: () => void }) {
  const { db } = useDb()
  const example = currentTarget(db.kpiTargets, r.def.id, undefined, campusId)?.example
  const better = r.change === null || r.change === 0 ? null : (r.change > 0) === (r.def.better === 'higher')
  return (
    <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="text-sm font-medium text-slate-700">{r.def.label}</h3>
      <div className="mt-2 flex items-baseline gap-3">
        <span className="text-3xl font-semibold tabular-nums">{r.value === null ? 'No data' : `${r.value}${r.def.unit}`}</span>
        {r.met !== null && <Badge tone={r.met ? 'green' : 'amber'}>{r.met ? 'Target met' : r.def.better === 'higher' ? 'Below target' : 'Above target'}</Badge>}
      </div>
      <p className="mt-2 text-sm">
        {r.change === null ? 'No earlier figure' : r.change === 0 ? 'No change' : <span className={better ? 'text-emerald-700' : 'text-rose-600'}>{r.change > 0 ? 'Up' : 'Down'} {Math.abs(r.change)}{r.def.unit === '%' ? ' points' : ''}</span>}
        {r.change !== null && ` on the ${days === 7 ? 'week' : '2 weeks'} before`}
      </p>
      <p className="mt-1 text-sm text-slate-600">{r.basis}</p>
      <p className="mt-1 text-sm text-slate-600">{r.def.hint}.</p>
      <div className="mt-auto flex items-center justify-between pt-3 text-sm">
        <span>Target {r.target === null ? 'not set' : `${r.def.better === 'lower' ? 'no more than ' : ''}${r.target}${r.def.unit}`}{r.leadTarget && ' for this campus'}{example && ' (example)'}</span>
        {onEdit && <button type="button" onClick={onEdit} data-tour={`edit-target-${r.def.id}`} className="text-brand-600 hover:underline">Change</button>}
      </div>
    </section>
  )
}

function TargetModal({ def, onClose }: { def: KpiDef; onClose: () => void }) {
  const { db, setKpiTarget } = useDb()
  const [value, setValue] = useState(String(currentTarget(db.kpiTargets, def.id)?.target ?? ''))
  const n = Number(value)
  const bad = value.trim() === '' || !Number.isFinite(n) || n < 0 || (def.unit === '%' && n > 100)
  const history = db.kpiTargets.filter((t) => t.kpiId === def.id && !t.campusId).reverse().sort((a, b) => b.from.localeCompare(a.from))
  return (
    <Modal open title={def.label} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (bad) return; setKpiTarget(def.id, n); onClose() }}>
        <p className="text-sm text-slate-600">{def.hint}.</p>
        <Field label={def.unit === '%' ? 'New target (%)' : 'New target'} error={bad ? 'Enter a valid number' : undefined}><Input id="kpi-target" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} className="max-w-32" /></Field>
        <div>
          <h3 className="mb-1 text-sm font-medium">Earlier targets</h3>
          <ul className="space-y-1 text-sm text-slate-600">{history.map((t) => <li key={t.id}>{t.target}{def.unit} from {fmtDate(t.from)}, set by {userName(db, t.setBy)}{t.example && ' (example)'}</li>)}</ul>
        </div>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={bad}>Save target</Button></div>
      </form>
    </Modal>
  )
}
