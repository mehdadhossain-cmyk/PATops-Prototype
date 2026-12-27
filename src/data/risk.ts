// Attendance and at-risk rules.
import { RESOLVED_STATUSES, type AttendanceRecord, type DbState, type RetentionStage, type RiskFactor, type RiskFlag, type RiskNote, type Student, type User } from './types'
import { absenceRuns, weeksAbsent } from './absence'
import { daysBetween, localDate, plusDays } from './dates'
import { can, visibleStudents } from './logic'

/** Students at or below this overall attendance are at risk (high-risk factor 1). */
export const RISK_THRESHOLD = 65
/** This many consecutive weeks with no attendance also puts a student at risk. */
export const RISK_WEEKS_ABSENT = 2
/** An at-risk student with no note or contact for this many days needs attention. */
export const NO_ACTION_DAYS = 14

export const isLowAttendance = (v: number | null | undefined): boolean => v !== null && v !== undefined && v <= RISK_THRESHOLD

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
  /** Consecutive most-recent weeks at or below the threshold. */
  weeksBelow: number
  atRisk: boolean
  /** At or below the threshold this week but not last week (or first report). */
  newlyAtRisk: boolean
}

export function attendanceSummary(db: DbState, studentId: string): AttendanceSummary {
  const history = attendanceIndex(db.attendance).get(studentId) ?? []
  const last = history.at(-1) ?? null
  const prev = history.at(-2) ?? null
  let weeksBelow = 0
  for (let i = history.length - 1; i >= 0 && isLowAttendance(history[i].overall); i--) weeksBelow++
  const atRisk = isLowAttendance(last?.overall)
  return {
    current: last?.overall ?? null,
    previous: prev?.overall ?? null,
    change: last && prev ? Math.round((last.overall - prev.overall) * 10) / 10 : null,
    weekEnding: last?.weekEnding ?? null,
    history,
    weeksBelow,
    atRisk,
    newlyAtRisk: atRisk && (prev === null || !isLowAttendance(prev.overall)),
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
  /** When the situation started. */
  since: string | null
  /** The day the rule for this factor was met. Not shown for a confidential concern. */
  identifiedOn: string | null
  daysOpen: number | null
  detail: string
  /** Set when staff recorded it, so it can be cleared. */
  flagId?: string
  flag?: RiskFlag
}

/** Who can open the confidential tracker. Everyone else sees only that a concern exists. */
export const canSeeConfidential = (u: User | null | undefined): boolean => !!u && can(u, 'confidential')

export const CONFIDENTIAL_ID = 'confidential'
const confidentialFactor: RiskFactor = { id: CONFIDENTIAL_ID, label: 'Confidential concern', description: 'Details are in the confidential tracker', source: 'recorded', active: true, confidential: true }

/** Missed assessments with no extension or accepted circumstances. */
const outstandingWork = (db: DbState, studentId: string) => db.nonSubmissions.filter((n) => n.studentId === studentId && !RESOLVED_STATUSES.includes(n.status))

/** An LSA that is running but whose follow-up is late, so nobody has confirmed it is working. */
const lateSupportPlan = (db: DbState, studentId: string, today: string) => db.lsas.find((l) => l.studentId === studentId && (!l.endDate || l.endDate >= today) && l.nextFollowUp && l.nextFollowUp < today)

/**
 * Every high-risk factor that applies to a student now, with the date it started.
 * Confidential factors are replaced by one line without details unless the viewer may open the confidential tracker.
 */
export function studentFactors(db: DbState, studentId: string, now = new Date(), viewer?: User | null): ActiveFactor[] {
  const s = db.students.find((x) => x.id === studentId)
  if (!s) return []
  const today = localDate(now)
  const out: ActiveFactor[] = []
  const factor = (id: string) => db.riskFactors.find((f) => f.id === id && f.active)
  const dates = (identifiedOn: string | null) => ({ identifiedOn, daysOpen: identifiedOn ? Math.max(0, daysBetween(identifiedOn, today)) : null })
  const add = (id: string, since: string | null, detail: string, identifiedOn = since) => {
    const f = factor(id)
    if (f) out.push({ factor: f, since, detail, ...dates(identifiedOn) })
  }

  const att = attendanceSummary(db, studentId)
  if (att.atRisk) add('attendance', att.history.at(-att.weeksBelow)?.weekEnding ?? null, `${att.current}% overall`)
  const run = absenceRuns(db, studentId, s.groupId, now, true)[0]
  if (run && run.weeks >= RISK_WEEKS_ABSENT) add('weeks_absent', run.since, `${run.weeks} weeks in a row`, run.secondWeekOn)
  const missed = outstandingWork(db, studentId)
  if (missed.length) {
    const deadline = (id: string) => db.submissionPeriods.find((p) => p.id === id)?.deadline ?? null
    const perPeriod = new Map<string, number>()
    for (const n of missed) perPeriod.set(n.periodId, (perPeriod.get(n.periodId) ?? 0) + 1)
    add('not_submitted', missed.map((n) => deadline(n.periodId)).filter((d) => d !== null).sort()[0] ?? null, `${missed.length} not submitted`)
    const several = [...perPeriod].find(([, n]) => n >= 2)
    if (several) add('several_outstanding', deadline(several[0]), `${several[1]} in the same period`)
  }
  const lsa = lateSupportPlan(db, studentId, today)
  if (lsa?.nextFollowUp) add('support_plan', lsa.nextFollowUp, 'Support plan follow-up is late', plusDays(lsa.nextFollowUp, 1))
  for (const f of db.riskFlags) {
    if (f.studentId !== studentId || f.clearedAt) continue
    const def = factor(f.factorId)
    if (def) out.push({ factor: def, since: f.since, detail: f.note, flag: f, flagId: f.id, ...dates(f.since) })
  }
  out.sort((a, b) => (a.factor.no ?? 99) - (b.factor.no ?? 99))
  if (canSeeConfidential(viewer) || !out.some((f) => f.factor.confidential)) return out
  return [...out.filter((f) => !f.factor.confidential), { factor: confidentialFactor, since: null, identifiedOn: null, daysOpen: null, detail: 'Details are in the confidential tracker' }]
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
 * Any one of the 13 high-risk factors puts a student on the list. Students who no longer meet any
 * of them stay in the recovering list until their case is closed.
 */
export function riskRows(db: DbState, viewer: User, now = new Date()): { atRisk: RiskRow[]; recovering: RiskRow[] } {
  const cutoff = new Date(now.getTime() - NO_ACTION_DAYS * day).toISOString()
  const noted = new Set(db.riskNotes.map((n) => n.studentId))
  const activeFactors = new Set(db.riskFactors.filter((f) => f.active).map((f) => f.id))
  const flagged = new Set(db.riskFlags.filter((f) => !f.clearedAt && activeFactors.has(f.factorId)).map((f) => f.studentId))
  const today = localDate(now)
  if (activeFactors.has('not_submitted')) for (const n of db.nonSubmissions) if (!RESOLVED_STATUSES.includes(n.status)) flagged.add(n.studentId)
  if (activeFactors.has('support_plan')) for (const l of db.lsas) if (lateSupportPlan(db, l.studentId, today)) flagged.add(l.studentId)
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
    const row = { student: s, att, weeksAbsent: streak, factors: studentFactors(db, s.id, now, viewer), stage, lastAction, noRecentAction: !lastAction || lastAction < cutoff }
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
