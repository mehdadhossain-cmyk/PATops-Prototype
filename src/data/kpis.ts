// KPI results for any set of groups: one PAT, one campus or everyone.
import type { DbState, Group, KpiId, KpiTarget } from './types'
import { absences, contactsByStudent, onTimeRate } from './absence'
import { checksFor, TUTORIALS } from './checks'
import { localDate, nextWorkingDay, plusDays } from './dates'
import { attendanceIndex, isLowAttendance } from './risk'

export interface KpiDef {
  id: KpiId
  label: string
  hint: string
  unit: '%' | ''
  better: 'higher' | 'lower'
  /** Number in the PAT KPIs (version 2.1). The two main KPIs carry the overall result. */
  no: string
  main?: boolean
  /** Shown when PATs or PAT Leads are compared. */
  compare?: boolean
}

const k = (no: string, id: KpiId, label: string, hint: string, extra: Partial<KpiDef> = {}): KpiDef => ({ no, id, label, hint, unit: '%', better: 'higher', ...extra })

/** The KPIs that can be worked out from the records. Grades, pass rates and submission rates are never PAT KPIs. */
export const KPIS: KpiDef[] = [
  k('Main 1', 'continuation', 'Continuation', 'Students still on their course, of everyone who enrolled. The target is 93% from Foundation Year to Level 4, 84% to Level 5, 82% to Level 6, and 80% graduating', { main: true, compare: true }),
  k('Main 2', 'attendance', 'Attendance', 'Average of active students in the latest weekly figures. 100% is expected and 65% is the minimum', { main: true, compare: true }),
  k('4b', 'low_followed', 'Low attendance followed up', 'Students at or below 65% with a contact or comment in the last 14 days', { compare: true }),
  k('4a', 'registers', 'Registers taken', 'Of classes that were held in the period', { compare: true }),
  k('5', 'contacted_on_time', 'Absent students contacted on time', 'Same day or by the end of the next working day', { compare: true }),
  k('17', 'logged_same_day', 'Contacts logged the same day', 'Of contacts made in the period', {}),
  k('8', 'non_submissions', 'Missed submissions followed up', 'Of assessments missed in open periods', {}),
  k('12', 'referrals_on_time', 'Referrals made within one working day', 'Counted from the day the need was found', { compare: true }),
  k('1', 'profiled', 'New students profiled', 'Due in the first 2 weeks', {}),
  k('3a', 'canvas', 'Canvas access confirmed', 'Due in the first 2 weeks', {}),
  k('3', 'details', 'Contact details checked', 'Due in the first 3 weeks', {}),
  k('14b', 'tutorials', 'Tutorials held', 'Three for each student each semester, counted once they are due', { compare: true }),
]

/** The target in force. A target set for one campus and its lead is used before the general one. */
export function currentTarget(targets: KpiTarget[], id: KpiId, today = localDate(), campusId?: string | null): KpiTarget | null {
  const own = campusId ? latest(targets.filter((t) => t.campusId === campusId), id, today) : null
  return own ?? latest(targets.filter((t) => !t.campusId), id, today)
}

function latest(targets: KpiTarget[], id: KpiId, today: string): KpiTarget | null {
  return targets.filter((t) => t.kpiId === id && t.from <= today).reduce<KpiTarget | null>((best, t) => (!best || t.from >= best.from ? t : best), null)
}

export interface KpiResult {
  def: KpiDef
  value: number | null
  previous: number | null
  change: number | null
  target: number | null
  /** True when the target was set for this campus and its lead. */
  leadTarget: boolean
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

/** The campus these groups belong to, when it is only one. */
export const singleCampus = (groups: Group[]): string | null => (groups.length && groups.every((g) => g.campusId === groups[0].campusId) ? groups[0].campusId : null)

export function kpiResults(db: DbState, groups: Group[], days: number, now = new Date()): KpiResult[] {
  const today = localDate(now)
  const start = plusDays(today, -days + 1)
  const prevEnd = plusDays(start, -1)
  const prevStart = plusDays(start, -days)
  const groupIds = new Set(groups.map((g) => g.id))
  const students = db.students.filter((s) => groupIds.has(s.groupId))
  const active = students.filter((s) => s.status === 'active').map((s) => s.id)
  const ids = new Set(students.map((s) => s.id))
  const campus = singleCampus(groups)
  const activeSet = new Set(active)
  const checks = checksFor(db, students, today)
  const contacts = contactsByStudent(db.comms)
  const roles = new Map(db.users.map((u) => [u.id, u.role]))

  const measure = (id: KpiId, from: string, to: string): { value: number | null; basis: string } => {
    switch (id) {
      case 'attendance':
        return { value: averageAttendance(db, active, to), basis: `${active.length.toLocaleString()} active students` }
      case 'continuation': {
        // Earlier dates put back students who left after them.
        const left = new Set(db.retentionResults.filter((r) => r.outcome === 'withdrawn' && r.date > to).map((r) => r.studentId))
        const on = students.filter((s) => s.status !== 'withdrawn' || left.has(s.id)).length
        return { value: students.length ? round1((on / students.length) * 100) : null, basis: `${on.toLocaleString()} of ${students.length.toLocaleString()} enrolled` }
      }
      case 'low_followed': {
        const index = attendanceIndex(db.attendance)
        const low = active.filter((id) => isLowAttendance(index.get(id)?.filter((r) => r.weekEnding <= to).at(-1)?.overall))
        const since = plusDays(to, -14)
        const inTime = (at: string) => localDate(at) > since && localDate(at) <= to
        const noted = new Set(db.riskNotes.filter((n) => inTime(n.at)).map((n) => n.studentId))
        const ok = low.filter((id) => noted.has(id) || contacts.get(id)?.some((c) => inTime(c.at))).length
        return { value: pct(ok, low.length), basis: `${ok} of ${low.length} students` }
      }
      case 'registers': {
        const held = db.registers.filter((r) => groupIds.has(r.groupId) && r.state !== 'no_class' && r.date >= from && r.date <= to)
        const ok = held.filter((r) => r.state === 'marked').length
        return { value: pct(ok, held.length), basis: `${ok} of ${held.length} classes` }
      }
      case 'logged_same_day': {
        const made = [...ids].flatMap((id) => contacts.get(id) ?? []).filter((c) => roles.get(c.authorId) === 'pat' && localDate(c.at) >= from && localDate(c.at) <= to)
        const ok = made.filter((c) => localDate(c.loggedAt) === localDate(c.at)).length
        return { value: pct(ok, made.length), basis: `${ok} of ${made.length} contacts` }
      }
      case 'non_submissions': {
        const openIds = new Set(db.submissionPeriods.filter((p) => p.status === 'open' && p.deadline <= to).map((p) => p.id))
        const list = db.nonSubmissions.filter((n) => openIds.has(n.periodId) && activeSet.has(n.studentId))
        const ok = list.filter((n) => n.status !== 'not_contacted' && n.updatedAt && localDate(n.updatedAt) <= to).length
        return { value: pct(ok, list.length), basis: `${ok} of ${list.length} assessments` }
      }
      case 'profiled':
      case 'canvas':
      case 'details':
      case 'tutorials': {
        const due = checks.filter((c) => (id === 'tutorials' ? TUTORIALS.includes(c.kind) : c.kind === id) && c.due <= to)
        const ok = due.filter((c) => c.done && c.done.doneOn <= to).length
        return { value: pct(ok, due.length), basis: `${ok.toLocaleString()} of ${due.length.toLocaleString()} ${id === 'tutorials' ? 'tutorials' : 'students'}` }
      }
      case 'contacted_on_time': {
        const r = onTimeRate(absences(db, groups, { from, to, now }))
        return { value: r.percent, basis: `${r.onTime} of ${r.total} absences` }
      }
      case 'referrals_on_time': {
        const made = db.supportRecords.filter((r) => r.type === 'referral' && ids.has(r.studentId) && r.offeredOn >= from && r.offeredOn <= to)
        const ok = made.filter((r) => r.offeredOn <= nextWorkingDay(r.needFoundOn ?? r.offeredOn, db.calendar)).length
        return { value: pct(ok, made.length), basis: `${ok} of ${made.length} referrals` }
      }
    }
  }

  return KPIS.map((def) => {
    const cur = measure(def.id, start, today)
    const prev = measure(def.id, prevStart, prevEnd)
    const row = currentTarget(db.kpiTargets, def.id, today, campus)
    const target = row?.target ?? null
    return {
      def,
      value: cur.value,
      previous: prev.value,
      change: cur.value !== null && prev.value !== null ? round1(cur.value - prev.value) : null,
      target,
      leadTarget: !!row?.campusId,
      met: cur.value === null || target === null ? null : def.better === 'higher' ? cur.value >= target : cur.value <= target,
      basis: cur.basis,
    }
  })
}
