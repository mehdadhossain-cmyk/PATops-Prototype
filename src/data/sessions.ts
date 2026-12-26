// Live training sessions: attendance, sign-off and reminders.
import type { DbState, TrainingSession, User } from './types'
import { localDate } from './dates'
import { visibleStaff } from './logic'

export type SignOffState = 'upcoming' | 'missed' | 'signed' | 'due' | 'overdue'
export const SIGN_OFF_LABEL: Record<SignOffState, string> = {
  upcoming: 'Upcoming',
  missed: 'Missed',
  signed: 'Signed off',
  due: 'Waiting for sign-off',
  overdue: 'Sign-off overdue',
}

/** PATs who missed a session still sign off, after watching the recording. */
export function signOffState(s: TrainingSession, userId: string, today = localDate()): SignOffState {
  if (s.signOffs.some((x) => x.userId === userId)) return 'signed'
  if (!s.attendedIds) return 'upcoming'
  if (today > s.signOffDue) return 'overdue'
  return s.attendedIds.includes(userId) ? 'due' : 'missed'
}

export const canSignOff = (s: TrainingSession, userId: string) => s.invitedIds.includes(userId) && !!s.attendedIds && !s.signOffs.some((x) => x.userId === userId)

export const sessionsFor = (db: DbState, userId: string) => db.trainingSessions.filter((s) => s.invitedIds.includes(userId)).sort((a, b) => b.date.localeCompare(a.date))

/** Sessions with at least one invited person the viewer can see. */
export function visibleSessions(db: DbState, viewer: User): TrainingSession[] {
  const ids = new Set(visibleStaff(db, viewer).map((u) => u.id))
  return db.trainingSessions.filter((s) => s.createdBy === viewer.id || s.invitedIds.some((id) => ids.has(id))).sort((a, b) => b.date.localeCompare(a.date))
}
