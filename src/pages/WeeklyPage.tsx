import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Badge, Button, Card, Empty, Input, PageHeader, Select, Textarea, cx } from '../components/ui'
import { plusDays } from '../data/dates'
import { campusName, fmtDate, fmtStamp, seesAllCampuses, userName } from '../data/logic'
import type { WeeklyReport } from '../data/types'
import { canSignWeek, leadFor, reportTotals, SIGN_STATE_LABEL, signOffDue, signState, visibleReports, type SignState } from '../data/weekly'
import { downloadExcel } from '../lib/excel'
import { useDb } from '../store/db'

const tone: Record<SignState, 'green' | 'amber' | 'red'> = { signed: 'green', signed_late: 'amber', due: 'amber', overdue: 'red' }
const weekLabel = (w: string) => `${fmtDate(w)} to ${fmtDate(plusDays(w, 6))}`
const share = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : 'No absences')

export function WeeklyPage() {
  const { db, me } = useDb()
  const [params, setParams] = useSearchParams()
  if (!me) return null
  if (me.role === 'pat') return <Empty>The weekly check is for PAT Leads and managers.</Empty>
  const reports = visibleReports(db, me)
  const weeks = [...new Set(reports.map((r) => r.weekStart))]
  // A lead starts on the oldest week still to sign.
  const unsigned = me.role === 'lead' ? reports.filter((r) => !r.sign).at(-1)?.weekStart : undefined
  const week = weeks.includes(params.get('week') ?? '') ? params.get('week')! : (unsigned ?? weeks[0])
  const rows = reports.filter((r) => r.weekStart === week)
  const all = seesAllCampuses(me.role)
  const open = all ? (rows.find((r) => r.campusId === params.get('campus')) ?? null) : (rows[0] ?? null)
  const go = (w: string, campus?: string) => setParams({ week: w, ...(campus ? { campus } : {}) }, { replace: true })

  const exportWeek = () => downloadExcel(`weekly-report-${week}.xlsx`, [
    { name: 'Campuses', columns: ['Campus', 'PAT Lead', 'Sign-off', 'Signed by', 'Signed at', 'Comment', 'Figures saved'], rows: rows.map((r) => [campusName(db, r.campusId), leadFor(db, r.campusId)?.name ?? 'No lead', SIGN_STATE_LABEL[signState(r)], r.sign ? userName(db, r.sign.by) : '', r.sign ? fmtStamp(r.sign.at) : '', r.sign?.comment ?? '', fmtStamp(r.savedAt)]) },
    { name: 'PATs', columns: ['Campus', 'PAT', 'Attendance', 'Absences', 'Contacted on time', 'Contacted late', 'Not contacted', 'Still in time', 'Late follow-ups', 'Overdue referrals', 'Open escalations', 'Lead note'], rows: rows.flatMap((r) => r.rows.map((p) => [campusName(db, r.campusId), userName(db, p.patId), p.attendance, p.absences, p.onTime, p.late, p.notContacted, p.inTime, p.overdueFollowUps, p.overdueReferrals, p.openEscalations, r.sign?.checks.find((c) => c.patId === p.patId)?.note ?? ''])) },
  ])

  return (
    <div>
      <PageHeader
        title="Weekly check"
        subtitle={all ? 'What each PAT Lead checked and signed, with the figures saved at the end of each week.' : 'Check each PAT, then sign off before the Tuesday lead meeting.'}
        actions={rows.length > 0 && <Button variant="secondary" onClick={exportWeek}>Export to Excel</Button>}
      />
      {!week ? <Empty>The first report is saved when this week ends.</Empty> : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <Select aria-label="Week" value={week} onChange={(e) => go(e.target.value, open && all ? open.campusId : undefined)} className="sm:w-auto!">
              {weeks.map((w) => <option key={w} value={w}>{weekLabel(w)}</option>)}
            </Select>
          </div>
          {all && (
            <Card title="Sign-off by campus" className="mb-5">
              <div className="overflow-x-auto" data-tour="weekly-status">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-slate-500"><tr className="border-b border-slate-100"><th className="py-2 pr-4 font-medium">Campus</th><th className="py-2 pr-4 font-medium">PAT Lead</th><th className="py-2 pr-4 font-medium">Sign-off</th><th className="py-2 pr-4 text-right font-medium">Contacted on time</th><th className="py-2 pr-4 text-right font-medium">Not contacted</th><th /></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((r) => {
                      const st = signState(r)
                      const t = reportTotals(r)
                      return (
                        <tr key={r.id} className={cx(open?.id === r.id && 'bg-brand-50')}>
                          <td className="py-2.5 pr-4 font-medium">{campusName(db, r.campusId)}</td>
                          <td className="py-2.5 pr-4">{leadFor(db, r.campusId)?.name ?? 'No lead'}</td>
                          <td className="py-2.5 pr-4"><Badge tone={tone[st]}>{SIGN_STATE_LABEL[st]}</Badge><div className="mt-0.5 text-xs text-slate-500">{r.sign ? fmtStamp(r.sign.at) : `Due ${fmtDate(signOffDue(r))}`}</div></td>
                          <td className="py-2.5 pr-4 text-right tabular-nums">{share(t.onTime, t.absences - t.inTime)}</td>
                          <td className={cx('py-2.5 pr-4 text-right tabular-nums', t.notContacted > 0 && 'text-rose-600')}>{t.notContacted}</td>
                          <td className="py-2.5 text-right"><Button variant="secondary" onClick={() => go(week, open?.id === r.id ? undefined : r.campusId)}>{open?.id === r.id ? 'Close' : 'Open report'}</Button></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          {open && <Report key={open.id} report={open} />}
        </>
      )}
    </div>
  )
}

function Report({ report }: { report: WeeklyReport }) {
  const { db, me, signWeek } = useDb()
  const [checked, setChecked] = useState<Record<string, boolean>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [comment, setComment] = useState('')
  const signing = !!me && canSignWeek(db, report, me)
  const st = signState(report)
  const left = report.rows.filter((r) => !checked[r.patId]).length
  const bad = (n: number) => cx('py-2.5 pr-4 text-right tabular-nums', n > 0 && 'text-rose-600')
  return (
    <Card title={`${campusName(db, report.campusId)}, ${weekLabel(report.weekStart)}`} actions={<Badge tone={tone[st]}>{SIGN_STATE_LABEL[st]}</Badge>}>
      <div data-tour="weekly-check">
        <p className="mb-3 text-sm">Figures saved {fmtStamp(report.savedAt)}. They do not change after that. Still in time means the contact deadline had not passed.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr className="border-b border-slate-100 align-bottom">
                {(signing || report.sign) && <th className="py-2 pr-4 font-medium">Checked</th>}
                <th className="py-2 pr-4 font-medium">PAT</th>
                {['Attendance', 'Absences', 'Contacted on time', 'Contacted late', 'Not contacted', 'Still in time', 'Late follow-ups', 'Overdue referrals', 'Open escalations'].map((h) => <th key={h} className="py-2 pr-4 text-right font-medium">{h}</th>)}
                {(signing || report.sign) && <th className="py-2 font-medium">Note</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.rows.map((r) => {
                const name = userName(db, r.patId)
                const done = report.sign?.checks.find((c) => c.patId === r.patId)
                return (
                  <tr key={r.patId}>
                    {signing && <td className="py-2.5 pr-4"><input type="checkbox" className="h-4 w-4" aria-label={`Checked ${name}`} checked={!!checked[r.patId]} onChange={(e) => setChecked({ ...checked, [r.patId]: e.target.checked })} /></td>}
                    {report.sign && <td className="py-2.5 pr-4">{done ? 'Yes' : 'No'}</td>}
                    <td className="py-2.5 pr-4 font-medium whitespace-nowrap">{name}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{r.attendance === null ? 'No data' : `${r.attendance}%`}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{r.absences}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{r.onTime}</td>
                    <td className={bad(r.late)}>{r.late}</td>
                    <td className={bad(r.notContacted)}>{r.notContacted}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{r.inTime}</td>
                    <td className={bad(r.overdueFollowUps)}>{r.overdueFollowUps}</td>
                    <td className={bad(r.overdueReferrals)}>{r.overdueReferrals}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{r.openEscalations}</td>
                    {signing && <td className="py-1.5"><Input aria-label={`Note for ${name}`} value={notes[r.patId] ?? ''} onChange={(e) => setNotes({ ...notes, [r.patId]: e.target.value })} className="min-w-32" /></td>}
                    {report.sign && <td className="min-w-40 py-2.5">{done?.note}</td>}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {report.sign && <p className="mt-4 text-sm">Signed by {userName(db, report.sign.by)}, {fmtStamp(report.sign.at)}.{report.sign.comment && ` ${report.sign.comment}`}</p>}
        {signing && (
          <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (left) return; signWeek(report.id, report.rows.map((r) => ({ patId: r.patId, note: (notes[r.patId] ?? '').trim() })), comment.trim()) }}>
            <label className="block min-w-64 flex-1 text-sm font-medium">Comment for the week<Textarea id="week-comment" rows={1} value={comment} onChange={(e) => setComment(e.target.value)} className="mt-1 font-normal" /></label>
            <Button type="submit" disabled={left > 0}>Sign off the week</Button>
            <p className="w-full text-sm" aria-live="polite">{left > 0 ? `${left} PAT${left === 1 ? '' : 's'} still to check. Due ${fmtDate(signOffDue(report))}.` : 'All PATs checked.'}</p>
          </form>
        )}
        {!signing && !report.sign && <p className="mt-4 text-sm">Waiting for {leadFor(db, report.campusId)?.name ?? 'a PAT Lead'}. Due {fmtDate(signOffDue(report))}.</p>}
      </div>
    </Card>
  )
}
