// The weekly check. When a week ends, each campus gets a report whose figures are saved and never recalculated.
// The PAT Lead goes through it PAT by PAT and signs it before the Tuesday lead meeting.
import type { Campus, DbState, PatWeek, User, WeeklyReport } from './types'
import { absences, responsiblePat } from './absence'
import { isBreak, localDate, plusDays, weekStart } from './dates'
import { averageAttendance } from './kpis'
import { isEscalationOpen, isReferralOverdue } from './support'

/** Finished weeks that are filled in if nobody opened the system when they ended. */
const CATCH_UP_WEEKS = 4

export const lastFinishedWeek = (today = localDate()) => plusDays(weekStart(today), -7)
/** Tuesday after the week ends. */
export const signOffDue = (r: Pick<WeeklyReport, 'weekStart'>) => plusDays(r.weekStart, 8)
export const reportId = (campusId: string, week: string) => `wr-${campusId}-${week}`

export const leadFor = (db: Pick<DbState, 'users'>, campusId: string): User | null =>
  db.users.find((u) => u.role === 'lead' && u.campusId === campusId && u.status === 'active') ?? null

export type SignState = 'signed' | 'signed_late' | 'due' | 'overdue'
export const SIGN_STATE_LABEL: Record<SignState, string> = { signed: 'Signed off', signed_late: 'Signed off late', due: 'Waiting for sign-off', overdue: 'Sign-off overdue' }

export function signState(r: WeeklyReport, today = localDate()): SignState {
  if (r.sign) return localDate(r.sign.at) <= signOffDue(r) ? 'signed' : 'signed_late'
  return signOffDue(r) < today ? 'overdue' : 'due'
}

/** Only the campus lead signs, so a sign-off always means the lead checked. The manager can if a campus has no lead. */
export function canSignWeek(db: DbState, r: WeeklyReport, me: User): boolean {
  if (r.sign) return false
  const lead = leadFor(db, r.campusId)
  return lead ? lead.id === me.id : me.role === 'manager'
}

/** The figures for one campus and week, as they stood at the moment of saving. */
export function weekFigures(db: DbState, campusId: string, week: string, savedAt: Date): PatWeek[] {
  const stamp = savedAt.toISOString()
  const saveDay = localDate(savedAt)
  const end = plusDays(week, 6)
  const groups = db.groups.filter((g) => g.campusId === campusId)
  const groupIds = new Set(groups.map((g) => g.id))
  const students = db.students.filter((s) => s.status === 'active' && groupIds.has(s.groupId))
  const groupOf = new Map(students.map((s) => [s.id, s.groupId]))
  const usual = new Map(groups.map((g) => [g.id, g.patId]))
  const patOf = (studentId: string) => usual.get(groupOf.get(studentId) ?? '') ?? null
  const rows = new Map<string, PatWeek>()
  const row = (patId: string) => {
    let r = rows.get(patId)
    if (!r) rows.set(patId, (r = { patId, attendance: null, absences: 0, onTime: 0, late: 0, notContacted: 0, inTime: 0, overdueFollowUps: 0, overdueReferrals: 0, openEscalations: 0 }))
    return r
  }
  for (const g of groups) if (g.patId && students.some((s) => s.groupId === g.id)) row(g.patId)

  const then = { ...db, comms: db.comms.filter((c) => c.loggedAt <= stamp) }
  for (const a of absences(then, groups, { from: week, to: end, now: savedAt })) {
    const pat = responsiblePat(db, a.group, a.date)
    if (!pat) continue
    const r = row(pat)
    r.absences++
    if (a.status === 'on_time') r.onTime++
    else if (a.status === 'contacted_late') r.late++
    else if (a.status === 'late') r.notContacted++
    else r.inTime++
  }
  for (const c of then.comms) {
    if (!c.studentId || c.voidedAt || !c.followUpDate || c.followUpDate >= saveDay || (c.followUpDoneAt && c.followUpDoneAt <= stamp) || !groupOf.has(c.studentId)) continue
    const r = rows.get(c.authorId)
    if (r) r.overdueFollowUps++
  }
  for (const s of db.supportRecords) {
    const pat = patOf(s.studentId)
    if (pat && s.createdAt <= stamp && isReferralOverdue({ ...s, completedOn: s.completedOn && s.completedOn <= saveDay ? s.completedOn : null }, saveDay)) row(pat).overdueReferrals++
  }
  for (const e of db.escalations) {
    const pat = patOf(e.studentId)
    if (pat && e.createdAt <= stamp && (isEscalationOpen(e) || e.decidedAt! > stamp)) row(pat).openEscalations++
  }
  const name = new Map(db.users.map((u) => [u.id, u.name]))
  return [...rows.values()]
    .map((r) => ({ ...r, attendance: averageAttendance(db, students.filter((s) => usual.get(s.groupId) === r.patId).map((s) => s.id), end) }))
    .sort((a, b) => b.notContacted - a.notContacted || (name.get(a.patId) ?? '').localeCompare(name.get(b.patId) ?? ''))
}

export function buildReport(db: DbState, campusId: string, week: string, savedAt: Date): WeeklyReport {
  return { id: reportId(campusId, week), campusId, weekStart: week, savedAt: savedAt.toISOString(), rows: weekFigures(db, campusId, week, savedAt), sign: null }
}

/** Saves a report for every finished week that has none. Existing reports are never touched. */
export function saveFinishedWeeks(db: DbState, now = new Date()): DbState {
  const last = lastFinishedWeek(localDate(now))
  const have = new Set(db.weeklyReports.map((r) => r.id))
  const added: WeeklyReport[] = []
  for (let i = CATCH_UP_WEEKS - 1; i >= 0; i--) {
    const week = plusDays(last, -7 * i)
    if (isBreak(week, db.calendar)) continue
    for (const c of db.campuses) {
      if (have.has(reportId(c.id, week))) continue
      const r = buildReport(db, c.id, week, now)
      if (r.rows.length) added.push(r)
    }
  }
  return added.length ? { ...db, weeklyReports: [...db.weeklyReports, ...added] } : db
}

/** Reports the viewer can open, newest week first. PATs have their own figures on the KPI dashboard. */
export function visibleReports(db: DbState, me: User): WeeklyReport[] {
  if (me.role === 'pat') return []
  const order = new Map(db.campuses.map((c: Campus, i) => [c.id, i]))
  return db.weeklyReports
    .filter((r) => me.role !== 'lead' || r.campusId === me.campusId)
    .sort((a, b) => b.weekStart.localeCompare(a.weekStart) || order.get(a.campusId)! - order.get(b.campusId)!)
}

/** How often a campus was signed off by the Tuesday, over the saved weeks whose date has passed or that are already signed. */
export function signOffRate(db: DbState, campusId: string, today = localDate()): { onTime: number; total: number } {
  const states = db.weeklyReports.filter((r) => r.campusId === campusId).sort((a, b) => b.weekStart.localeCompare(a.weekStart)).slice(0, 8).map((r) => signState(r, today)).filter((s) => s !== 'due')
  return { onTime: states.filter((s) => s === 'signed').length, total: states.length }
}

export const reportTotals = (r: WeeklyReport) => r.rows.reduce(
  (t, x) => ({ absences: t.absences + x.absences, onTime: t.onTime + x.onTime, late: t.late + x.late, notContacted: t.notContacted + x.notContacted, inTime: t.inTime + x.inTime, overdueFollowUps: t.overdueFollowUps + x.overdueFollowUps, overdueReferrals: t.overdueReferrals + x.overdueReferrals, openEscalations: t.openEscalations + x.openEscalations }),
  { absences: 0, onTime: 0, late: 0, notContacted: 0, inTime: 0, overdueFollowUps: 0, overdueReferrals: 0, openEscalations: 0 },
)
