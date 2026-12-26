// KPI results for any set of groups: one PAT, one campus or everyone.
import type { DbState, Group, KpiId, KpiTarget } from './types'
import { absences, onTimeRate } from './absence'
import { localDate, plusDays } from './dates'
import { attendanceIndex } from './risk'

export interface KpiDef {
  id: KpiId
  label: string
  hint: string
  unit: '%' | ''
  /** Withdrawals should stay under the target; everything else should reach it. */
  better: 'higher' | 'lower'
}

export const KPIS: KpiDef[] = [
  { id: 'attendance', label: 'Overall attendance', hint: 'Average of active students in the latest weekly figures', unit: '%', better: 'higher' },
  { id: 'groups_on_target', label: 'Groups meeting the attendance target', hint: 'Share of groups whose average is at or above the target', unit: '%', better: 'higher' },
  { id: 'contacted_on_time', label: 'Absent students contacted on time', hint: 'Same day or by the end of the next working day', unit: '%', better: 'higher' },
  { id: 'withdrawals', label: 'Withdrawals', hint: 'Students withdrawn in the period', unit: '', better: 'lower' },
  { id: 'referrals_on_time', label: 'Referrals completed on time', hint: 'Of referrals that were due in the period', unit: '%', better: 'higher' },
  { id: 'retained', label: 'At-risk students retained', hint: 'Of retention results recorded in the period', unit: '%', better: 'higher' },
]

export function currentTarget(targets: KpiTarget[], id: KpiId, today = localDate()): KpiTarget | null {
  return targets.filter((t) => t.kpiId === id && t.from <= today).reduce<KpiTarget | null>((best, t) => (!best || t.from >= best.from ? t : best), null)
}

export interface KpiResult {
  def: KpiDef
  value: number | null
  previous: number | null
  change: number | null
  target: number | null
  met: boolean | null
  /** What the figure is based on, e.g. "118 of 131 absences". */
  basis: string
}

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : null)
const round1 = (n: number) => Math.round(n * 10) / 10

/** Average attendance of a group's active students as of a date. */
export function averageAttendance(db: DbState, studentIds: string[], asOf: string): number | null {
  const index = attendanceIndex(db.attendance)
  let sum = 0
  let n = 0
  for (const id of studentIds) {
    const rec = index.get(id)?.filter((r) => r.weekEnding <= asOf).at(-1)
    if (rec) {
      sum += rec.overall
      n++
    }
  }
  return n ? round1(sum / n) : null
}

export interface GroupAttendance {
  group: Group
  value: number | null
  change: number | null
}

export function groupAttendance(db: DbState, groups: Group[], days: number, now = new Date()): GroupAttendance[] {
  const today = localDate(now)
  const byGroup = new Map<string, string[]>()
  for (const s of db.students) if (s.status === 'active') byGroup.set(s.groupId, [...(byGroup.get(s.groupId) ?? []), s.id])
  return groups.map((group) => {
    const ids = byGroup.get(group.id) ?? []
    const value = averageAttendance(db, ids, today)
    const before = averageAttendance(db, ids, plusDays(today, -days))
    return { group, value, change: value !== null && before !== null ? round1(value - before) : null }
  })
}

export function kpiResults(db: DbState, groups: Group[], days: number, now = new Date()): KpiResult[] {
  const today = localDate(now)
  const start = plusDays(today, -days + 1)
  const prevEnd = plusDays(start, -1)
  const prevStart = plusDays(start, -days)
  const groupIds = new Set(groups.map((g) => g.id))
  const students = db.students.filter((s) => groupIds.has(s.groupId))
  const active = students.filter((s) => s.status === 'active').map((s) => s.id)
  const ids = new Set(students.map((s) => s.id))
  const attendanceTarget = currentTarget(db.kpiTargets, 'attendance', today)?.target ?? 0

  const measure = (id: KpiId, from: string, to: string): { value: number | null; basis: string } => {
    switch (id) {
      case 'attendance':
        return { value: averageAttendance(db, active, to), basis: `${active.length.toLocaleString()} active students` }
      case 'groups_on_target': {
        const values = groups.map((g) => averageAttendance(db, students.filter((s) => s.groupId === g.id && s.status === 'active').map((s) => s.id), to)).filter((v) => v !== null)
        const ok = values.filter((v) => v >= attendanceTarget).length
        return { value: pct(ok, values.length), basis: `${ok} of ${values.length} groups` }
      }
      case 'contacted_on_time': {
        const r = onTimeRate(absences(db, groups, { from, to, now }))
        return { value: r.percent, basis: `${r.onTime} of ${r.total} absences` }
      }
      case 'withdrawals': {
        const n = db.retentionResults.filter((r) => ids.has(r.studentId) && r.outcome === 'withdrawn' && r.date >= from && r.date <= to).length
        return { value: n, basis: `${n} student${n === 1 ? '' : 's'}` }
      }
      case 'referrals_on_time': {
        const due = db.supportRecords.filter((r) => r.type === 'referral' && ids.has(r.studentId) && r.dueDate && r.dueDate >= from && r.dueDate <= to)
        const ok = due.filter((r) => r.completedOn && r.completedOn <= r.dueDate!).length
        return { value: pct(ok, due.length), basis: `${ok} of ${due.length} referrals` }
      }
      case 'retained': {
        const results = db.retentionResults.filter((r) => ids.has(r.studentId) && r.date >= from && r.date <= to)
        const ok = results.filter((r) => r.outcome === 'retained').length
        return { value: pct(ok, results.length), basis: `${ok} of ${results.length} results` }
      }
    }
  }

  return KPIS.map((def) => {
    const cur = measure(def.id, start, today)
    const prev = measure(def.id, prevStart, prevEnd)
    const target = currentTarget(db.kpiTargets, def.id, today)?.target ?? null
    return {
      def,
      value: cur.value,
      previous: prev.value,
      change: cur.value !== null && prev.value !== null ? round1(cur.value - prev.value) : null,
      target,
      met: cur.value === null || target === null ? null : def.better === 'higher' ? cur.value >= target : cur.value <= target,
      basis: cur.basis,
    }
  })
}
