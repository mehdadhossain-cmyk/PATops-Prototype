import { useState } from 'react'
import { Link } from 'react-router-dom'
import { campusName, fmtDate, studentName, userName } from '../data/logic'
import { averageDays, matchesDates, NO_DATES, resolveTimes, type RiskDateFilter, type RiskPeriod } from '../data/riskDates'
import { downloadExcel } from '../lib/excel'
import { useDb } from '../store/db'
import { Badge, Button, Empty, Field, Input, Select } from './ui'

const PAGE = 50

export const daysLabel = (n: number | null): string => (n === null ? '' : `${n} day${n === 1 ? '' : 's'}`)

/** Open and resolved risks with both dates, and how long each factor takes to resolve. */
export function RiskDates({ rows: all }: { rows: RiskPeriod[] }) {
  const { db } = useDb()
  const [filter, setFilter] = useState<RiskDateFilter>(NO_DATES)
  const [limit, setLimit] = useState(PAGE)
  const set = (part: Partial<RiskDateFilter>) => { setFilter({ ...filter, ...part }); setLimit(PAGE) }
  const rows = all.filter((r) => matchesDates(r, filter)).sort((a, b) => b.identifiedOn.localeCompare(a.identifiedOn))
  const times = resolveTimes(rows)
  const open = rows.filter((r) => !r.resolvedOn).length
  const average = averageDays(rows)
  const groupOf = (r: RiskPeriod) => db.groups.find((g) => g.id === r.student.groupId)

  const exportExcel = () => downloadExcel('risk-dates.xlsx', [
    {
      name: 'Risks',
      columns: ['Student', 'EBS person code', 'Group', 'Campus', 'PAT', 'Risk factor', 'Detail', 'Identified on', 'Resolved on', 'Days open', 'How it was resolved'],
      rows: rows.map((r) => {
        const g = groupOf(r)
        return [studentName(r.student), r.student.ebsPersonCode, g?.code ?? '', g ? campusName(db, g.campusId) : '', userName(db, g?.patId ?? null), r.factor.label, r.detail, r.identifiedOn, r.resolvedOn ?? '', r.daysOpen, r.reason]
      }),
    },
    {
      name: 'Time to resolve',
      columns: ['Risk factor', 'Open now', 'Longest open (days)', 'Resolved', 'Average days to resolve', 'Longest to resolve (days)'],
      rows: times.map((t) => [t.factor.label, t.open, t.longestOpen, t.resolved, t.averageDays, t.longestDays]),
    },
  ])

  return (
    <div data-tour="risk-dates">
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="Status">
          <Select id="risk-status" value={filter.status} onChange={(e) => set({ status: e.target.value as RiskDateFilter['status'] })}>
            <option value="">Open and resolved</option>
            <option value="open">Open</option>
            <option value="resolved">Resolved</option>
          </Select>
        </Field>
        <Field label="Identified from"><Input id="identified-from" type="date" value={filter.identifiedFrom} onChange={(e) => set({ identifiedFrom: e.target.value })} /></Field>
        <Field label="Identified to"><Input id="identified-to" type="date" value={filter.identifiedTo} onChange={(e) => set({ identifiedTo: e.target.value })} /></Field>
        <Field label="Resolved from"><Input id="resolved-from" type="date" value={filter.resolvedFrom} onChange={(e) => set({ resolvedFrom: e.target.value })} /></Field>
        <Field label="Resolved to"><Input id="resolved-to" type="date" value={filter.resolvedTo} onChange={(e) => set({ resolvedTo: e.target.value })} /></Field>
      </div>
      <div className="mb-6 flex flex-wrap items-center gap-3 text-sm">
        <p>{open.toLocaleString()} open and {(rows.length - open).toLocaleString()} resolved{average !== null && `, resolved in ${average} days on average`}.</p>
        <div className="ml-auto flex gap-2">
          <Button variant="secondary" onClick={() => { setFilter(NO_DATES); setLimit(PAGE) }}>Clear dates</Button>
          <Button variant="secondary" onClick={exportExcel}>Export to Excel</Button>
        </div>
      </div>

      {rows.length === 0 ? <Empty>No risks match these filters.</Empty> : (
        <>
          <h3 className="mb-2 text-sm font-medium">Time to resolve</h3>
          <div className="mb-8 overflow-x-auto">
            <table className="w-full text-sm" data-tour="resolve-times">
              <thead className="text-left text-xs text-slate-500">
                <tr className="border-b border-slate-100">
                  <th className="py-2 pr-4 font-medium">Risk factor</th>
                  <th className="py-2 pr-4 text-right font-medium">Open now</th>
                  <th className="py-2 pr-4 text-right font-medium">Longest open</th>
                  <th className="py-2 pr-4 text-right font-medium">Resolved</th>
                  <th className="py-2 pr-4 text-right font-medium">Average to resolve</th>
                  <th className="py-2 pr-4 text-right font-medium">Longest to resolve</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {times.map((t) => (
                  <tr key={t.factor.id}>
                    <td className="py-2 pr-4">{t.factor.no ? `${t.factor.no}. ` : ''}{t.factor.label}</td>
                    <td className="py-2 pr-4 text-right">{t.open}</td>
                    <td className="py-2 pr-4 text-right whitespace-nowrap">{daysLabel(t.longestOpen)}</td>
                    <td className="py-2 pr-4 text-right">{t.resolved}</td>
                    <td className="py-2 pr-4 text-right whitespace-nowrap">{daysLabel(t.averageDays)}</td>
                    <td className="py-2 pr-4 text-right whitespace-nowrap">{daysLabel(t.longestDays)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3 className="mb-2 text-sm font-medium">All risks, newest first</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr className="border-b border-slate-100">
                  <th className="py-2 pr-4 font-medium">Student</th>
                  <th className="py-2 pr-4 font-medium">Risk factor</th>
                  <th className="py-2 pr-4 font-medium">Identified on</th>
                  <th className="py-2 pr-4 font-medium">Resolved on</th>
                  <th className="py-2 pr-4 text-right font-medium">Days open</th>
                  <th className="py-2 pr-4 font-medium">How it was resolved</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.slice(0, limit).map((r) => (
                  <tr key={r.id} className="align-top hover:bg-slate-50">
                    <td className="py-2.5 pr-4"><Link to={`/students/${r.student.id}?tab=risk`} className="font-medium hover:text-brand-600">{studentName(r.student)}</Link><div className="text-xs text-slate-500">{groupOf(r)?.code}</div></td>
                    <td className="py-2.5 pr-4">{r.factor.label}<div className="text-xs text-slate-500">{r.detail}</div></td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">{fmtDate(r.identifiedOn)}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">{r.resolvedOn ? fmtDate(r.resolvedOn) : <Badge tone="amber">Open</Badge>}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{r.daysOpen}</td>
                    <td className="py-2.5 pr-4">{r.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > limit && <div className="mt-4 text-center"><Button variant="secondary" onClick={() => setLimit((l) => l + PAGE * 2)}>Show more ({(rows.length - limit).toLocaleString()} remaining)</Button></div>}
        </>
      )}
    </div>
  )
}
