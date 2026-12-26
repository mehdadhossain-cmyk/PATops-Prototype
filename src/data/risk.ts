// Attendance and at-risk rules.
import { RESOLVED_STATUSES, type AttendanceRecord, type DbState, type RetentionStage, type RiskFactor, type RiskNote, type Student, type User } from './types'
import { weeksAbsent } from './absence'
import { localDate } from './dates'
import { can, visibleStudents } from './logic'

/** Students below this overall attendance are at risk. */
export const RISK_THRESHOLD = 65
/** This many consecutive weeks with no attendance also puts a student at risk. */
export const RISK_WEEKS_ABSENT = 2
/** An at-risk student with no note or contact for this many days needs attention. */
export const NO_ACTION_DAYS = 14

const day = 24 * 60 * 60 * 1000

export const canDecideRetention = (u: User) => can(u, 'attendance')

const indexCache = new WeakMap<AttendanceRecord[], Map<string, AttendanceRecord[]>>()

/** Attendance history per student, oldest first. Cached per data version. */
export function attendanceIndex(records: AttendanceRecord[]): Map<string, AttendanceRecord[]> {
  const cached = indexCache.get(records)
  if (cached) return cached
  const m = new Map<string, AttendanceRecord[]>()
  for (const r of records) {
    const list = m.get(r.studentId)
    if (list) list.push(r)
    else m.set(r.studentId, [r])
  }
  for (const list of m.values()) list.sort((a, b) => a.weekEnding.localeCompare(b.weekEnding))
  indexCache.set(records, m)
  return m
}

export interface AttendanceSummary {
  current: number | null
  previous: number | null
  change: number | null
  weekEnding: string | null
  history: AttendanceRecord[]
  /** Consecutive most-recent weeks below the threshold. */
  weeksBelow: number
  atRisk: boolean
  /** Below the threshold this week but not last week (or first report). */
  newlyAtRisk: boolean
}

export function attendanceSummary(db: DbState, studentId: string): AttendanceSummary {
  const history = attendanceIndex(db.attendance).get(studentId) ?? []
  const last = history.at(-1) ?? null
  const prev = history.at(-2) ?? null
  let weeksBelow = 0
  for (let i = history.length - 1; i >= 0 && history[i].overall < RISK_THRESHOLD; i--) weeksBelow++
  const atRisk = last !== null && last.overall < RISK_THRESHOLD
  return {
    current: last?.overall ?? null,
    previous: prev?.overall ?? null,
    change: last && prev ? Math.round((last.overall - prev.overall) * 10) / 10 : null,
    weekEnding: last?.weekEnding ?? null,
    history,
    weeksBelow,
    atRisk,
    newlyAtRisk: atRisk && (prev === null || prev.overall >= RISK_THRESHOLD),
  }
}

export function retentionStage(db: DbState, studentId: string): RetentionStage {
  let stage: RetentionStage = 'new'
  let at = ''
  for (const n of db.riskNotes) {
    if (n.studentId === studentId && n.stage && n.at >= at) {
      stage = n.stage
      at = n.at
    }
  }
  return stage
}

/** Latest retention note or direct contact with the student. */
export function lastActionAt(db: DbState, studentId: string): string | null {
  let latest: string | null = null
  for (const n of db.riskNotes) if (n.studentId === studentId && (!latest || n.at > latest)) latest = n.at
  for (const c of db.comms) if (c.studentId === studentId && !c.voidedAt && (!latest || c.at > latest)) latest = c.at
  return latest
}

export interface ActiveFactor {
  factor: RiskFactor
  since: string | null
  detail: string
  /** Set when staff recorded it, so it can be cleared. */
  flagId?: string
}

/** Every risk factor that applies to a student now, with the date it started. */
export function studentFactors(db: DbState, studentId: string, now = new Date()): ActiveFactor[] {
  const s = db.students.find((x) => x.id === studentId)
  if (!s) return []
  const today = localDate(now)
  const out: ActiveFactor[] = []
  const factor = (id: string) => db.riskFactors.find((f) => f.id === id && f.active)
  const add = (id: string, since: string | null, detail: string) => {
    const f = factor(id)
    if (f) out.push({ factor: f, since, detail })
  }

  const att = attendanceSummary(db, studentId)
  if (att.atRisk) add('attendance', att.history.at(-att.weeksBelow)?.weekEnding ?? null, `${att.current}% overall`)
  const streak = weeksAbsent(db, studentId, s.groupId, now)
  if (streak.weeks >= RISK_WEEKS_ABSENT) add('weeks_absent', streak.since, `${streak.weeks} weeks in a row`)
  const missed = db.nonSubmissions.filter((n) => n.studentId === studentId && !RESOLVED_STATUSES.includes(n.status))
  if (missed.length) {
    const deadlines = missed.map((n) => db.submissionPeriods.find((p) => p.id === n.periodId)?.deadline ?? '').filter(Boolean).sort()
    add('missed_submissions', deadlines[0] ?? null, `${missed.length} not submitted`)
  }
  const lsa = db.lsas.find((l) => l.studentId === studentId && (!l.endDate || l.endDate >= today) && l.nextFollowUp && l.nextFollowUp < today)
  if (lsa) add('support_plan', lsa.nextFollowUp, 'LSA follow-up is late')
  const wellbeing = db.wellbeingCases.find((c) => c.studentId === studentId && c.status !== 'declined' && c.status !== 'closed')
  if (wellbeing) add('wellbeing', localDate(wellbeing.formSentAt), wellbeing.status === 'approved' ? 'On a wellbeing plan' : 'Wellbeing form in progress')
  for (const f of db.riskFlags.filter((x) => x.studentId === studentId && !x.clearedAt)) {
    const def = factor(f.factorId)
    if (def) out.push({ factor: def, since: f.since, detail: f.note, flagId: f.id })
  }
  return out
}

/** Latest comment from each side. PAT notes and PAT Admin reviews are shown separately. */
export function latestComments(db: DbState, studentId: string): { pat: RiskNote | null; admin: RiskNote | null } {
  const roles = new Map(db.users.map((u) => [u.id, u.role]))
  const notes = db.riskNotes.filter((n) => n.studentId === studentId).sort((a, b) => a.at.localeCompare(b.at))
  const pat = notes.filter((n) => !isReviewRole(roles.get(n.authorId))).at(-1) ?? null
  const admin = notes.filter((n) => isReviewRole(roles.get(n.authorId))).at(-1) ?? null
  return { pat, admin }
}

export const isReviewRole = (role: User['role'] | undefined) => role === 'admin' || role === 'manager' || role === 'owner'

export interface RiskRow {
  student: Student
  att: AttendanceSummary
  /** Consecutive weeks with no attendance. */
  weeksAbsent: number
  factors: ActiveFactor[]
  stage: RetentionStage
  lastAction: string | null
  noRecentAction: boolean
}

/**
 * Students are added automatically when attendance is below the threshold or they have missed
 * two weeks in a row, and when staff record another risk factor. Students who no longer meet any
 * of these stay in the recovering list until their case is closed.
 */
export function riskRows(db: DbState, viewer: User, now = new Date()): { atRisk: RiskRow[]; recovering: RiskRow[] } {
  const cutoff = new Date(now.getTime() - NO_ACTION_DAYS * day).toISOString()
  const noted = new Set(db.riskNotes.map((n) => n.studentId))
  const activeFactors = new Set(db.riskFactors.filter((f) => f.active).map((f) => f.id))
  const flagged = new Set(db.riskFlags.filter((f) => !f.clearedAt && activeFactors.has(f.factorId)).map((f) => f.studentId))
  const atRisk: RiskRow[] = []
  const recovering: RiskRow[] = []
  for (const s of visibleStudents(db, viewer)) {
    if (s.status !== 'active') continue
    const att = attendanceSummary(db, s.id)
    const streak = weeksAbsent(db, s.id, s.groupId, now).weeks
    const meetsRule = att.atRisk || streak >= RISK_WEEKS_ABSENT || flagged.has(s.id)
    if (!meetsRule && !noted.has(s.id)) continue
    const stage = retentionStage(db, s.id)
    const lastAction = lastActionAt(db, s.id)
    const row = { student: s, att, weeksAbsent: streak, factors: studentFactors(db, s.id, now), stage, lastAction, noRecentAction: !lastAction || lastAction < cutoff }
    if (meetsRule) atRisk.push(row)
    else if (stage !== 'resolved' && stage !== 'withdrawn') recovering.push(row)
  }
  return { atRisk, recovering }
}

/** Teaching week number of a date within an intake (week 1 starts on the intake start date). */
export function teachingWeek(intakeStart: string, date: string): number {
  return Math.floor((new Date(date).getTime() - new Date(intakeStart).getTime()) / (7 * day)) + 1
}

export function latestWeekEnding(db: DbState): string | null {
  return db.attendanceUploads.reduce<string | null>((m, u) => (!m || u.weekEnding > m ? u.weekEnding : m), null)
}
