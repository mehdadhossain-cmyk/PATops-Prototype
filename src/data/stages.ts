// The three attendance stages and authorised absence, from the Student Attendance and Engagement Monitoring Policy (version 2.0).
import type { AbsenceRequest, DbState, StageCase, StageNo, StageRecommendation, StageStep, Student, User } from './types'
import { contactsByStudent, weeksAbsent } from './absence'
import { addWorkingDays, localDate, nextWorkingDay, plusTeachingWeeks, workingDaysBetween } from './dates'
import { can, isTop, visibleStudents } from './logic'
import { attendanceSummary, RISK_WEEKS_ABSENT } from './risk'

export const STAGE_TITLE: Record<StageNo, string> = { 1: 'First concern', 2: 'Formal warning and engagement plan', 3: 'Final warning and full review' }

/** The policy's own letter templates. Their wording is fixed, so the app only lists the facts to fill in. */
export const STAGE_LETTER: Record<StageNo, { subject: string; includes: string[] }> = {
  1: { subject: 'Your attendance, we would like to help', includes: ['The sessions missed', '100% expected and 65% minimum attendance', 'A meeting with the PAT within 5 working days', 'How to request an authorised absence', 'Support from the Wellbeing Office', 'What happens at Stage 2'] },
  2: { subject: 'Formal notice about your attendance', includes: ['The record since the Stage 1 letter', 'A meeting within 5 working days with the Team Lead and the PAT', 'The engagement plan to agree and sign', 'Interruption of study or a Temporary Learning Agreement as options', 'What happens at Stage 3'] },
  3: { subject: 'Final notice before referral for withdrawal', includes: ['The record since Stage 2', '5 working days to respond', 'The university rule that applies', 'The effect on fees and student finance', 'Contact details for the PAT, Team Lead and Wellbeing Office'] },
}

/** PAT Admins with attendance access act as the Attendance and Engagement team in this demo. */
export const canRunStages = (u: User) => can(u, 'attendance')
/** The PAT Manager stands in for the Head of Academic Services in this demo. */
export const canApproveReferral = (u: User) => isTop(u.role)

/** Contact attempts needed before a student is treated as not responding, and the working days they are spread over. */
export const ATTEMPTS_NEEDED = 3
export const ATTEMPT_DAYS = 5
export const STAGE_WEEKS = 2

/** Why a student should be at Stage 1 now, or null. */
export function stageTrigger(db: DbState, s: Student, now = new Date()): string | null {
  const absent = weeksAbsent(db, s.id, s.groupId, now)
  if (absent.weeks >= RISK_WEEKS_ABSENT) return `Absent ${absent.weeks} weeks in a row`
  const att = attendanceSummary(db, s.id)
  if (att.atRisk) return `Attendance ${att.current}%`
  if (db.riskFlags.some((f) => f.studentId === s.id && f.factorId === 'vle' && !f.clearedAt)) return 'No online activity and no reply'
  return null
}

export const openCase = (db: DbState, studentId: string): StageCase | null => db.stageCases.find((c) => c.studentId === studentId && !c.closedOn) ?? null
export const currentStep = (c: StageCase): StageStep => c.steps[c.steps.length - 1]

/** Active students who meet a trigger and have no open case. */
export function readyForStage1(db: DbState, viewer: User, now = new Date()): { student: Student; trigger: string }[] {
  const open = new Set(db.stageCases.filter((c) => !c.closedOn).map((c) => c.studentId))
  const out: { student: Student; trigger: string }[] = []
  for (const student of visibleStudents(db, viewer)) {
    if (student.status !== 'active' || open.has(student.id)) continue
    const trigger = stageTrigger(db, student, now)
    if (trigger) out.push({ student, trigger })
  }
  return out
}

export function visibleCases(db: DbState, viewer: User): StageCase[] {
  const ids = new Set(visibleStudents(db, viewer).map((s) => s.id))
  return db.stageCases.filter((c) => ids.has(c.studentId))
}

/** Attempts to reach the student since a date. A reply from the student is counted apart. */
export function attemptsSince(db: DbState, studentId: string, from: string): { attempts: number; reached: boolean } {
  const list = (contactsByStudent(db.comms).get(studentId) ?? []).filter((c) => localDate(c.at) >= from)
  return { attempts: list.filter((c) => c.direction === 'outbound').length, reached: list.some((c) => c.outcome === 'reached') }
}

/** The Stage 3 results that end the case straight away. A withdrawal referral stays open until the university decides. */
export const RECOMMEND_CLOSES: Record<StageRecommendation, string> = { continue: 'Continues with support', interruption: 'Interruption of study agreed', withdrawal: '' }

/** PATs hold the Stage 1 meeting. Letters, later meetings and reviews belong to the Attendance and Engagement team. */
export function canDoStep(db: DbState, c: StageCase, me: User): boolean {
  const { action } = nextStep(db, c)
  if (action === 'approve') return canApproveReferral(me)
  if (action === 'record_meeting' && currentStep(c).stage === 1 && me.role !== 'admin') return visibleStudents(db, me).some((s) => s.id === c.studentId)
  return canRunStages(me)
}

export type StageAction = 'send_letter' | 'record_meeting' | 'review' | 'recommend' | 'approve' | 'referred'
export interface NextStep {
  action: StageAction
  label: string
  due: string | null
}

/** The one thing to do next on a case, and by when. */
export function nextStep(db: DbState, c: StageCase): NextStep {
  const step = currentStep(c)
  const cal = db.calendar
  if (!step.letterSentOn) return { action: 'send_letter', label: `Send the Stage ${step.stage} letter`, due: nextWorkingDay(step.startedOn, cal) }
  if (step.stage === 3) {
    if (!c.recommendation) return { action: 'recommend', label: 'Complete the Stage 3 review', due: addWorkingDays(step.letterSentOn, 5, cal) }
    if (c.recommendation.value === 'withdrawal' && !c.approval) return { action: 'approve', label: 'Approve the referral', due: nextWorkingDay(c.recommendation.on, cal) }
    if (c.approval) return { action: 'referred', label: 'With the university, which makes the final decision', due: null }
  }
  if (step.stage !== 3 && !step.meetingOn && reviewDate(db, c) > localDate()) return { action: 'record_meeting', label: step.stage === 1 ? 'Meet the student' : 'Meet the student and agree the plan', due: addWorkingDays(step.letterSentOn, 5, cal) }
  return { action: 'review', label: 'Review attendance', due: reviewDate(db, c) }
}

/** Two teaching weeks after the stage began. */
export const reviewDate = (db: Pick<DbState, 'calendar'>, c: StageCase): string => plusTeachingWeeks(currentStep(c).startedOn, STAGE_WEEKS, db.calendar)

/** Why a case cannot move to the next stage yet, or null when it can. */
export function moveUpBlocker(db: DbState, c: StageCase, today = localDate()): string | null {
  const step = currentStep(c)
  if (step.stage === 3) return 'Stage 3 is the last stage'
  if (!step.letterSentOn) return `The Stage ${step.stage} letter has not been sent`
  if (reviewDate(db, c) > today) return 'Two teaching weeks have not passed'
  return null
}

/** A referral for withdrawal needs all three stages, their letters and three contact attempts. */
export function referralBlockers(db: DbState, c: StageCase): string[] {
  const out: string[] = []
  for (const n of [1, 2, 3] as StageNo[]) {
    const s = c.steps.find((x) => x.stage === n)
    if (!s) out.push(`Stage ${n} is not recorded`)
    else if (!s.letterSentOn) out.push(`The Stage ${n} letter has not been sent`)
  }
  if (c.steps.length === 3 && !currentStep(c).posted) out.push('The Stage 3 letter has not been posted')
  const { attempts } = attemptsSince(db, c.studentId, c.steps[0].startedOn)
  if (attempts < ATTEMPTS_NEEDED) out.push(`${attempts} of ${ATTEMPTS_NEEDED} contact attempts are recorded`)
  return out
}

// ---- Students who have not replied ------------------------------------------------

export interface NoReply {
  studentId: string
  attempts: number
  methods: number
  first: string
  /** True after three attempts over five working days. */
  notResponding: boolean
}

/** Students tried since an absence in the last weeks who have not been reached. */
export function noReplies(db: DbState, studentIds: Set<string>, since: string, today = localDate()): NoReply[] {
  const out: NoReply[] = []
  for (const [studentId, all] of contactsByStudent(db.comms)) {
    if (!studentIds.has(studentId)) continue
    const lastReply = all.filter((c) => c.outcome === 'reached' || c.direction === 'inbound').at(-1)?.at ?? ''
    const tries = all.filter((c) => c.at > lastReply && c.direction === 'outbound' && c.reason === 'attendance' && localDate(c.at) >= since)
    if (!tries.length) continue
    const first = localDate(tries[0].at)
    out.push({ studentId, attempts: tries.length, methods: new Set(tries.flatMap((c) => c.channels)).size, first, notResponding: tries.length >= ATTEMPTS_NEEDED && workingDaysBetween(first, today, db.calendar) >= ATTEMPT_DAYS })
  }
  return out.sort((a, b) => Number(b.notResponding) - Number(a.notResponding) || a.first.localeCompare(b.first))
}

// ---- Authorised absence ------------------------------------------------------------

export const PAT_LIMIT_DAYS = 5
/** Three teaching weeks in one academic year. */
export const YEAR_LIMIT_DAYS = 15
export const SELF_CERTIFIED_LIMIT = 10
const SEMESTER_DAYS = 182

export const teachingDays = (db: Pick<DbState, 'calendar'>, r: Pick<AbsenceRequest, 'from' | 'to'>) => workingDaysBetween(r.from, r.to, db.calendar)

const daysApart = (from: string, to: string) => Math.round((new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / 86400000)
/** The academic year starts in August. */
const academicYear = (date: string) => Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 8 ? 1 : 0)

export type Decider = 'pat' | 'team' | 'head'
export const DECIDER_LABEL: Record<Decider, string> = { pat: 'PAT', team: 'Attendance and Engagement Team Lead', head: 'Head of Academic Services' }

const earlier = (db: DbState, r: AbsenceRequest) => db.absenceRequests.filter((x) => x.studentId === r.studentId && x.id !== r.id && x.decision === 'approved')

export function deciderFor(db: DbState, r: AbsenceRequest): Decider {
  const days = teachingDays(db, r)
  const year = earlier(db, r).filter((x) => academicYear(x.from) === academicYear(r.from)).reduce((n, x) => n + teachingDays(db, x), 0)
  if (year + days > YEAR_LIMIT_DAYS) return 'head'
  return days > PAT_LIMIT_DAYS ? 'team' : 'pat'
}

/** Evidence is needed above seven days in a row, or above ten self-certified teaching days in a semester. */
export function evidenceNeeded(db: DbState, r: AbsenceRequest): boolean {
  if (daysApart(r.from, r.to) + 1 > 7) return true
  if (r.evidence) return false
  const own = earlier(db, r).filter((x) => !x.evidence && Math.abs(daysApart(x.from, r.from)) < SEMESTER_DAYS).reduce((n, x) => n + teachingDays(db, x), 0)
  return own + teachingDays(db, r) > SELF_CERTIFIED_LIMIT
}

export const decisionDue = (db: Pick<DbState, 'calendar'>, r: AbsenceRequest) => addWorkingDays(r.requestedOn, 2, db.calendar)

export function canDecideAbsence(db: DbState, r: AbsenceRequest, me: User): boolean {
  if (r.decision) return false
  const who = deciderFor(db, r)
  if (who === 'head') return isTop(me.role)
  if (who === 'team') return can(me, 'attendance')
  return can(me, 'attendance') || (me.role !== 'admin' && visibleStudents(db, me).some((s) => s.id === r.studentId))
}

export function visibleRequests(db: DbState, viewer: User): AbsenceRequest[] {
  const ids = new Set(visibleStudents(db, viewer).map((s) => s.id))
  return db.absenceRequests.filter((r) => ids.has(r.studentId)).sort((a, b) => Number(!!a.decision) - Number(!!b.decision) || b.requestedOn.localeCompare(a.requestedOn))
}

/** Marks the student's sessions in the approved dates as authorised, so they stop counting as absence. */
export function applyApproval(db: DbState, r: AbsenceRequest): DbState['registers'] {
  const groupId = db.students.find((s) => s.id === r.studentId)?.groupId
  return db.registers.map((x) => x.groupId === groupId && x.date >= r.from && x.date <= r.to && x.absences.some((a) => a.studentId === r.studentId)
    ? { ...x, absences: x.absences.map((a) => (a.studentId === r.studentId ? { ...a, authorised: true } : a)) } : x)
}
