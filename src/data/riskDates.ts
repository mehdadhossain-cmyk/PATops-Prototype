// Every risk with the day it was identified, the day it was resolved and how long it was open.
// Risks the system finds are worked out from the attendance, registers and submission lists, so
// their dates cannot be typed in or changed by hand.
import { FOLLOW_UP_LABEL, RESOLVED_STATUSES, type DbState, type RiskFactor, type Student, type User } from './types'
import { absenceRuns } from './absence'
import { daysBetween, localDate } from './dates'
import { visibleStudents } from './logic'
import { attendanceIndex, canSeeConfidential, isLowAttendance, RISK_WEEKS_ABSENT, studentFactors } from './risk'

export interface RiskPeriod {
  id: string
  student: Student
  factor: RiskFactor
  detail: string
  identifiedOn: string
  /** Null while the risk is open. */
  resolvedOn: string | null
  /** Days from identification to resolution, or to today. */
  daysOpen: number
  /** How it was resolved. */
  reason: string
}

/** Open and resolved risks for one student, newest first. Confidential ones only for viewers of that tracker. */
export function studentRiskDates(db: DbState, student: Student, viewer: User, now = new Date()): RiskPeriod[] {
  const today = localDate(now)
  const confidential = canSeeConfidential(viewer)
  const factors = new Map(db.riskFactors.filter((f) => f.active && (confidential || !f.confidential)).map((f) => [f.id, f]))
  const out: RiskPeriod[] = []
  const add = (id: string, factorId: string, detail: string, identifiedOn: string, resolvedOn: string | null, reason = '') => {
    const factor = factors.get(factorId)
    // Settled before it became a risk, for example an extension agreed before the deadline.
    if (!factor || (resolvedOn && resolvedOn < identifiedOn)) return
    out.push({ id, student, factor, detail, identifiedOn, resolvedOn, daysOpen: Math.max(0, daysBetween(identifiedOn, resolvedOn ?? today)), reason })
  }

  // Open risks are the same ones the at-risk list shows.
  for (const f of studentFactors(db, student.id, now, viewer)) if (f.identifiedOn) add(`${student.id}:${f.flagId ?? f.factor.id}`, f.factor.id, f.detail, f.identifiedOn, null)

  // Attendance that fell to the minimum or lower and then rose above it.
  let low: { weekEnding: string; overall: number } | null = null
  for (const r of attendanceIndex(db.attendance).get(student.id) ?? []) {
    if (isLowAttendance(r.overall)) low ??= r
    else if (low) {
      add(`${student.id}:attendance:${low.weekEnding}`, 'attendance', `${low.overall}% overall`, low.weekEnding, r.weekEnding, `Attendance back to ${r.overall}%`)
      low = null
    }
  }
  for (const run of absenceRuns(db, student.id, student.groupId, now)) {
    if (run.ended && run.secondWeekOn && run.weeks >= RISK_WEEKS_ABSENT) add(`${student.id}:weeks:${run.since}`, 'weeks_absent', `${run.weeks} weeks in a row`, run.secondWeekOn, run.ended.on, run.ended.reason)
  }

  // Missed assessments. "Several outstanding" ends when only one is left.
  const work = db.nonSubmissions.filter((n) => n.studentId === student.id)
  for (const p of db.submissionPeriods) {
    const items = work.filter((n) => n.periodId === p.id)
    const done = items.filter((n) => RESOLVED_STATUSES.includes(n.status) && n.updatedAt).map((n) => ({ n, on: localDate(n.updatedAt!) })).filter((x) => x.on >= p.deadline).sort((a, b) => a.on.localeCompare(b.on))
    for (const { n, on } of done) add(n.id, 'not_submitted', n.assessment, p.deadline, on, FOLLOW_UP_LABEL[n.status])
    const open = items.filter((n) => !RESOLVED_STATUSES.includes(n.status)).length
    if (open <= 1 && open + done.length >= 2) add(`${student.id}:several:${p.id}`, 'several_outstanding', `${open + done.length} in the same period`, p.deadline, done[done.length - 2 + open].on, open ? 'One assessment left' : 'All assessments settled')
  }

  const plans = new Set(db.lsas.filter((l) => l.studentId === student.id).map((l) => l.id))
  for (const u of db.lsaUpdates) if (u.lateSince && plans.has(u.lsaId)) add(u.id, 'support_plan', 'Support plan follow-up was late', u.lateSince, localDate(u.at), 'Follow-up completed')

  for (const f of db.riskFlags) if (f.studentId === student.id && f.clearedAt) add(f.id, f.factorId, f.note, f.since, f.resolvedOn ?? localDate(f.clearedAt), f.clearedReason)
  return out.sort((a, b) => b.identifiedOn.localeCompare(a.identifiedOn))
}

export const riskDates = (db: DbState, viewer: User, now = new Date()): RiskPeriod[] =>
  visibleStudents(db, viewer).filter((s) => s.status === 'active').flatMap((s) => studentRiskDates(db, s, viewer, now))

export interface RiskDateFilter {
  status: '' | 'open' | 'resolved'
  identifiedFrom: string
  identifiedTo: string
  resolvedFrom: string
  resolvedTo: string
}
export const NO_DATES: RiskDateFilter = { status: '', identifiedFrom: '', identifiedTo: '', resolvedFrom: '', resolvedTo: '' }

const within = (d: string | null, from: string, to: string) => (!from && !to) || (d !== null && (!from || d >= from) && (!to || d <= to))

/** Both ends of each date range are included. A resolution range leaves out risks that are still open. */
export const matchesDates = (r: RiskPeriod, f: RiskDateFilter): boolean =>
  (!f.status || (f.status === 'open') === (r.resolvedOn === null)) && within(r.identifiedOn, f.identifiedFrom, f.identifiedTo) && within(r.resolvedOn, f.resolvedFrom, f.resolvedTo)

export interface ResolveTime {
  factor: RiskFactor
  open: number
  longestOpen: number | null
  resolved: number
  averageDays: number | null
  longestDays: number | null
}

/** How long risks take to resolve, for each factor that has any. */
export function resolveTimes(rows: RiskPeriod[]): ResolveTime[] {
  const by = new Map<string, RiskPeriod[]>()
  for (const r of rows) by.set(r.factor.id, [...(by.get(r.factor.id) ?? []), r])
  return [...by.values()]
    .map((list) => {
      const open = list.filter((r) => !r.resolvedOn).map((r) => r.daysOpen)
      const done = list.filter((r) => r.resolvedOn).map((r) => r.daysOpen)
      return {
        factor: list[0].factor, open: open.length, longestOpen: open.length ? Math.max(...open) : null,
        resolved: done.length, averageDays: averageDays(list), longestDays: done.length ? Math.max(...done) : null,
      }
    })
    .sort((a, b) => (a.factor.no ?? 99) - (b.factor.no ?? 99))
}

/** Average days from identification to resolution, to one decimal place. Open risks are not counted. */
export function averageDays(rows: RiskPeriod[]): number | null {
  const done = rows.filter((r) => r.resolvedOn)
  return done.length ? Math.round((done.reduce((n, r) => n + r.daysOpen, 0) / done.length) * 10) / 10 : null
}
