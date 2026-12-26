// Support, referrals, student finance follow-up, retention results and leave without cover.
import type { DbState, Escalation, LeaveRequest, RetentionResult, SfeCase, SupportRecord, User } from './types'
import { isCoverActive, localDate, plusDays } from './dates'
import { seesAllCampuses, visibleStudents } from './logic'
import { sessionsToCover } from './leave'

export const isReferralOverdue = (r: SupportRecord, today = localDate()) => r.type === 'referral' && !r.completedOn && !!r.dueDate && r.dueDate < today

export const isEscalationOpen = (e: Escalation) => !e.decidedAt
export const isDecisionOverdue = (e: Escalation, today = localDate()) => isEscalationOpen(e) && e.decisionDue < today
export const recipientLabel = (db: Pick<DbState, 'users'>, e: Escalation) => (e.recipientId ? (db.users.find((u) => u.id === e.recipientId)?.name ?? 'Unknown') : e.recipientName)

/** The person it was sent to, or anyone senior to a PAT Lead. For a department outside the team, whoever escalated it can enter the reply. */
export const canDecide = (e: Escalation, me: User) => isEscalationOpen(e) && (e.recipientId === me.id || seesAllCampuses(me.role) || (!e.recipientId && e.createdBy === me.id))

export function visibleEscalations(db: DbState, viewer: User): Escalation[] {
  const ids = new Set(visibleStudents(db, viewer).map((s) => s.id))
  return db.escalations.filter((e) => ids.has(e.studentId)).sort((a, b) => Number(isEscalationOpen(b)) - Number(isEscalationOpen(a)) || b.escalatedOn.localeCompare(a.escalatedOn))
}

export function visibleSupport(db: DbState, viewer: User): SupportRecord[] {
  const ids = new Set(visibleStudents(db, viewer).map((s) => s.id))
  return db.supportRecords.filter((r) => ids.has(r.studentId)).sort((a, b) => b.offeredOn.localeCompare(a.offeredOn))
}

export function visibleSfe(db: DbState, viewer: User): SfeCase[] {
  const ids = new Set(visibleStudents(db, viewer).map((s) => s.id))
  return db.sfeCases.filter((r) => ids.has(r.studentId)).sort((a, b) => (a.nextActionDate ?? '9999').localeCompare(b.nextActionDate ?? '9999'))
}

export function visibleResults(db: DbState, viewer: User): RetentionResult[] {
  const ids = new Set(visibleStudents(db, viewer).map((s) => s.id))
  return db.retentionResults.filter((r) => ids.has(r.studentId)).sort((a, b) => b.date.localeCompare(a.date))
}

export const latestResult = (db: DbState, studentId: string): RetentionResult | null =>
  db.retentionResults.filter((r) => r.studentId === studentId).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt)).at(-1) ?? null

export interface UncoveredLeave {
  leave: LeaveRequest
  sessions: { date: string; groupId: string }[]
}

/** Approved leave in the next four weeks with classes nobody is covering. */
export function leaveWithoutCover(db: DbState, campusId: string | null, now = new Date()): UncoveredLeave[] {
  const today = localDate(now)
  const until = plusDays(today, 28)
  const campusOf = new Map(db.users.map((u) => [u.id, u.campusId]))
  return db.leaveRequests
    .filter((r) => r.status === 'approved' && r.endDate >= today && r.startDate <= until && (!campusId || campusOf.get(r.requesterId) === campusId))
    .map((leave) => ({
      leave,
      sessions: sessionsToCover(db, leave.requesterId, leave.startDate < today ? today : leave.startDate, leave.endDate)
        .map((s) => ({ date: s.date, groupId: s.group.id }))
        .filter((s) => !db.coverSlots.some((c) => c.leaveId === leave.id && c.date === s.date && c.groupId === s.groupId && c.status === 'accepted'))
        .filter((s) => !db.tempCovers.some((c) => c.groupId === s.groupId && isCoverActive(c, s.date))),
    }))
    .filter((x) => x.sessions.length > 0)
}
