// One task list built from every module. Tasks are derived from the underlying records,
// so doing the real work (logging a meeting, recording a follow-up…) clears the task.
import type { AssignedTask, DbState, User } from './types'
import { activeModules, can, CONTACT_GAP_DAYS, fmtDate, isProfileComplete, isTop, lastReachedByStudent, moduleDueDate, needsTraining, openFollowUps, patGroups, progressFor, studentName, trainingSummary, visibleGroups, visibleStaff } from './logic'
import { caseActions, visibleCases } from './wellbeing'
import { NO_ACTION_DAYS, latestWeekEnding, riskRows } from './risk'
import { openPeriods, visibleNonSubmissions } from './submissions'
import { lsaStatus, visibleLsas } from './lsa'
import { canDecide, weekdayOf } from './leave'
import { absences, contactList, patContactList } from './absence'
import { localDate } from './dates'
import { isReferralOverdue, leaveWithoutCover, visibleSupport } from './support'
import { sessionsFor, signOffState } from './sessions'
import { isEscalationOpen, isDecisionOverdue, recipientLabel } from './support'
import { isMissed, visibleChecks } from './checks'
import { canDecideAbsence, canDoStep, canRunStages, decisionDue, nextStep, readyForStage1, visibleCases as visibleStages } from './stages'
import { canSeeConfidential } from './risk'
import { canSignWeek, leadFor, signOffDue, signState, visibleReports } from './weekly'
import { needsManager, probationRows } from './probation'

export type TaskSource = 'absence' | 'support' | 'training' | 'profile' | 'call_log' | 'wellbeing' | 'at_risk' | 'non_submission' | 'lsa' | 'leave' | 'assigned' | 'probation' | 'team' | 'weekly' | 'escalation'

export const SOURCE_LABEL: Record<TaskSource, string> = {
  absence: 'Absence',
  support: 'Support',
  training: 'Training',
  profile: 'Profile',
  call_log: 'Call log',
  wellbeing: 'Wellbeing',
  at_risk: 'At risk',
  non_submission: 'Non-submissions',
  lsa: 'LSA',
  leave: 'Leave & cover',
  assigned: 'Assigned',
  probation: 'Probation',
  team: 'Team',
  weekly: 'Weekly check',
  escalation: 'Escalation',
}

export interface Task {
  id: string
  source: TaskSource
  title: string
  detail: string
  /** ISO date the task is due; null = no fixed date. */
  due: string | null
  link: string
  /** Set for assigned tasks, which are ticked off directly. */
  assignedTaskId?: string
}

export type Bucket = 'overdue' | 'today' | 'week' | 'later' | 'undated'
export const BUCKET_LABEL: Record<Bucket, string> = { overdue: 'Overdue', today: 'Due today', week: 'Next 7 days', later: 'Later', undated: 'No fixed date' }

const iso = (d: Date) => d.toISOString().slice(0, 10)
const addDays = (date: string, n: number) => iso(new Date(new Date(`${date}T12:00:00Z`).getTime() + n * 86400000))

export function bucketOf(t: Task, today: string): Bucket {
  if (!t.due) return 'undated'
  if (t.due < today) return 'overdue'
  if (t.due === today) return 'today'
  if (t.due <= addDays(today, 7)) return 'week'
  return 'later'
}

export function tasksFor(db: DbState, me: User, now = new Date()): Task[] {
  const today = iso(now)
  const tasks: Task[] = []
  const name = (id: string) => {
    const s = db.students.find((x) => x.id === id)
    return s ? studentName(s) : 'Student'
  }

  // Profile and training (new joiners).
  if (!isProfileComplete(me)) tasks.push({ id: 'profile', source: 'profile', title: 'Complete your profile', detail: 'Needed before your training unlocks', due: today, link: '/profile' })
  else if (needsTraining(me)) {
    for (const m of activeModules(db).filter((x) => x.required && !progressFor(db, me.id, x.id)?.completedAt)) {
      tasks.push({ id: `tr-${m.id}`, source: 'training', title: `Complete training: ${m.title}`, detail: `~${m.estimatedMinutes} min`, due: iso(moduleDueDate(me, m)), link: `/training/${m.id}` })
    }
  }

  // Absent students to contact, referrals past their date and training sign-offs.
  const localToday = localDate(now)
  if (me.role === 'pat') {
    const list = patContactList(db, me, now)
    const late = list.filter((r) => r.status === 'late').length
    const due = list.filter((r) => r.status === 'due_today').length
    if (late) tasks.push({ id: 'abs-late', source: 'absence', title: `Contact ${late} absent student${late === 1 ? '' : 's'}: past the deadline`, detail: 'Contact was due by the end of the next working day', due: list.find((r) => r.status === 'late')!.due, link: '/absent' })
    if (due) tasks.push({ id: 'abs-due', source: 'absence', title: `Contact ${due} absent student${due === 1 ? '' : 's'} today`, detail: 'Saving the contact completes the task', due: localToday, link: '/absent' })
  }
  if (me.role === 'lead') {
    const late = contactList(absences(db, visibleGroups(db, me), { now })).filter((r) => r.status === 'late')
    const pats = new Set(late.map((r) => r.patId)).size
    if (late.length) tasks.push({ id: 'abs-lead', source: 'absence', title: `${late.length} absent student${late.length === 1 ? '' : 's'} not contacted by the deadline`, detail: `Across ${pats} PAT${pats === 1 ? '' : 's'}`, due: localToday, link: '/absent' })
    for (const x of leaveWithoutCover(db, me.campusId, now)) tasks.push({ id: `lwc-${x.leave.id}`, source: 'leave', title: `Arrange cover: ${db.users.find((u) => u.id === x.leave.requesterId)?.name} is on leave with ${x.sessions.length} class${x.sessions.length === 1 ? '' : 'es'} not covered`, detail: `${x.leave.startDate} to ${x.leave.endDate}`, due: localToday, link: '/cover' })
  }
  if (me.role === 'pat' || me.role === 'lead') {
    const overdue = visibleSupport(db, me).filter((r) => isReferralOverdue(r, localToday))
    if (overdue.length) tasks.push({ id: 'ref-overdue', source: 'support', title: `Chase ${overdue.length} overdue referral${overdue.length === 1 ? '' : 's'}`, detail: [...new Set(overdue.map((r) => r.department))].join(', '), due: overdue.map((r) => r.dueDate!).sort()[0], link: '/support' })
  }
  // Attendance stages, absence requests, checks and risk factor reviews.
  if (canRunStages(me) && !isTop(me.role)) {
    const n = readyForStage1(db, me, now).length
    if (n) tasks.push({ id: 'st-start', source: 'at_risk', title: `Start Stage 1 for ${n} student${n === 1 ? '' : 's'}`, detail: 'The Stage 1 letter goes out within one working day', due: localToday, link: '/stages?tab=start' })
  }
  if (me.role !== 'lead') {
    const mine = visibleStages(db, me).filter((c) => !c.closedOn && canDoStep(db, c, me)).map((c) => ({ c, next: nextStep(db, c) }))
      .filter((x) => x.next.due && x.next.due <= addDays(localToday, 1) && (!isTop(me.role) || x.next.action === 'approve'))
    if (me.role === 'pat' || isTop(me.role)) for (const { c, next } of mine) tasks.push({ id: `st-${c.id}`, source: 'at_risk', title: `${next.label}: ${name(c.studentId)}`, detail: c.trigger, due: next.due, link: `/students/${c.studentId}?tab=risk` })
    else if (mine.length) tasks.push({ id: 'st-steps', source: 'at_risk', title: `${mine.length} attendance stage step${mine.length === 1 ? '' : 's'} due`, detail: [...new Set(mine.map((x) => x.next.label))].slice(0, 3).join(', '), due: mine.map((x) => x.next.due!).sort()[0], link: '/stages' })
    for (const r of db.absenceRequests) if (canDecideAbsence(db, r, me)) tasks.push({ id: `ar-${r.id}`, source: 'absence', title: `Decide on an authorised absence: ${name(r.studentId)}`, detail: `${fmtDate(r.from)}${r.to === r.from ? '' : ` to ${fmtDate(r.to)}`}`, due: decisionDue(db, r), link: '/stages?tab=absence' })
  }
  if (me.role === 'pat') {
    const missed = visibleChecks(db, me, localToday).filter((c) => isMissed(c, localToday))
    if (missed.length) tasks.push({ id: 'checks', source: 'support', title: `${missed.length} check${missed.length === 1 ? '' : 's'} or tutorial${missed.length === 1 ? '' : 's'} late`, detail: 'First-weeks checks and semester tutorials', due: missed.map((c) => c.due).sort()[0], link: '/checks' })
  }
  for (const f of db.riskFlags) {
    if (f.clearedAt || f.responsible !== me.id || !f.reviewDate || f.reviewDate > localToday) continue
    const def = db.riskFactors.find((x) => x.id === f.factorId)
    if (def?.active) tasks.push({ id: `rf-${f.id}`, source: 'at_risk', title: `Review a risk factor: ${name(f.studentId)}`, detail: def.confidential && !canSeeConfidential(me) ? 'Confidential concern' : def.label, due: f.reviewDate, link: `/students/${f.studentId}?tab=risk` })
  }
  // The weekly check: the lead signs, and managers and admins hear when a sign-off is late.
  for (const r of visibleReports(db, me)) {
    if (canSignWeek(db, r, me)) tasks.push({ id: `wk-${r.id}`, source: 'weekly', title: `Check and sign off the week of ${fmtDate(r.weekStart)}`, detail: 'Before the Tuesday lead meeting', due: signOffDue(r), link: `/weekly?week=${r.weekStart}` })
    else if (me.role === 'manager' || me.role === 'admin') {
      if (signState(r, localToday) === 'overdue') tasks.push({ id: `wko-${r.id}`, source: 'weekly', title: `${leadFor(db, r.campusId)?.name ?? 'No PAT Lead'} has not signed off the week of ${fmtDate(r.weekStart)}`, detail: db.campuses.find((c) => c.id === r.campusId)?.name ?? '', due: signOffDue(r), link: `/weekly?week=${r.weekStart}&campus=${r.campusId}` })
    }
  }
  // Escalations: the recipient decides, and whoever sent it hears when the decision is late.
  for (const e of db.escalations.filter(isEscalationOpen)) {
    const link = `/students/${e.studentId}?tab=support`
    if (e.recipientId === me.id) tasks.push({ id: `es-${e.id}`, source: 'escalation', title: `Decide on the escalation for ${name(e.studentId)}`, detail: e.reason, due: e.decisionDue, link })
    else if (e.createdBy === me.id && isDecisionOverdue(e, localToday)) tasks.push({ id: `esl-${e.id}`, source: 'escalation', title: `Chase the decision for ${name(e.studentId)}`, detail: `Sent to ${recipientLabel(db, e)}`, due: e.decisionDue, link })
  }
  for (const s of sessionsFor(db, me.id)) {
    const st = signOffState(s, me.id, localToday)
    if (st === 'due' || st === 'overdue' || st === 'missed') tasks.push({ id: `so-${s.id}`, source: 'training', title: `Sign off training: ${s.topic}`, detail: st === 'missed' ? 'You missed this session. Watch the recording, then sign off' : `Held on ${fmtDate(s.date)}`, due: s.signOffDue, link: '/sessions' })
  }

  // Call log follow-ups I set, and students I haven't reached.
  for (const f of openFollowUps(db.comms.filter((c) => c.authorId === me.id), now)) {
    tasks.push({ id: `fu-${f.log.id}`, source: 'call_log', title: `Follow up with ${f.log.studentId ? name(f.log.studentId) : 'student'}`, detail: f.log.summary, due: f.log.followUpDate, link: f.log.studentId ? `/students/${f.log.studentId}` : '/call-log' })
  }
  if (me.role === 'pat') {
    const groupIds = new Set(patGroups(db, me.id).map((g) => g.id))
    const last = lastReachedByStudent(db.comms.filter((c) => c.authorId === me.id))
    const cutoff = iso(new Date(now.getTime() - CONTACT_GAP_DAYS * 86400000))
    const gap = db.students.filter((s) => s.status === 'active' && groupIds.has(s.groupId) && (last.get(s.id) ?? '') < cutoff).length
    if (gap) tasks.push({ id: 'gap', source: 'call_log', title: `Reach ${gap} student${gap === 1 ? '' : 's'} not contacted in ${CONTACT_GAP_DAYS} days`, detail: 'Open the Not contacted list in your call log', due: null, link: '/call-log' })
  }

  // Wellbeing, attendance risk, non-submissions and LSAs for students I can see (PATs: their own).
  if (me.role === 'pat' || me.role === 'lead') {
    for (const c of visibleCases(db, me)) {
      for (const a of caseActions(c, db.wellbeingMeetings, now)) {
        if (a.kind === 'awaiting_decision') continue
        const due = a.kind === 'meeting_due' ? iso(a.date) : a.kind === 'log_pending' ? addDays(iso(a.date), 2) : today
        tasks.push({ id: `wb-${c.id}-${a.kind}-${iso(a.date)}`, source: 'wellbeing', title: `${name(a.studentId)}: ${a.label}`, detail: '', due: a.urgent ? addDays(today, -1) : due, link: `/students/${a.studentId}` })
      }
    }
    const { atRisk } = riskRows(db, me, now)
    for (const r of atRisk) {
      if (r.att.newlyAtRisk && !r.lastAction) tasks.push({ id: `nr-${r.student.id}`, source: 'at_risk', title: `Contact ${studentName(r.student)}: newly at or below 65% (${r.att.current}%)`, detail: 'Add a note to their retention history', due: addDays(r.att.weekEnding ?? today, 7), link: `/students/${r.student.id}` })
      else if (r.noRecentAction) tasks.push({ id: `na-${r.student.id}`, source: 'at_risk', title: `${studentName(r.student)}: at risk (${r.factors.map((f) => (f.factor.confidential ? f.factor.label : f.detail || f.factor.label)).slice(0, 2).join(', ') || `${r.att.current}%`}) with no action in ${NO_ACTION_DAYS} days`, detail: 'Contact the student and update the retention history', due: addDays(today, -1), link: `/students/${r.student.id}` })
    }
    for (const p of openPeriods(db)) {
      const n = visibleNonSubmissions(db, me, p.id).filter((x) => x.status === 'not_contacted').length
      if (n) tasks.push({ id: `ns-${p.id}`, source: 'non_submission', title: `Follow up ${n} non-submission${n === 1 ? '' : 's'}: ${p.name}`, detail: '', due: p.followUpBy, link: `/non-submissions?period=${p.id}` })
    }
    for (const l of visibleLsas(db, me)) {
      const st = lsaStatus(l, today)
      if (st === 'follow_up_overdue' || st === 'follow_up_due') tasks.push({ id: `lsa-${l.id}`, source: 'lsa', title: `LSA follow-up: ${name(l.studentId)}`, detail: l.comments, due: l.nextFollowUp, link: '/lsa' })
    }
  }

  // Leave and cover.
  for (const c of db.coverSlots.filter((x) => x.coverPatId === me.id && x.status === 'pending')) {
    const r = db.leaveRequests.find((x) => x.id === c.leaveId)
    if (r?.status !== 'awaiting_cover') continue
    tasks.push({ id: `cv-${c.id}`, source: 'leave', title: `Reply to cover request: ${weekdayOf(c.date)} ${c.date} for ${db.users.find((u) => u.id === r.requesterId)?.name}`, detail: db.groups.find((g) => g.id === c.groupId)?.code ?? '', due: addDays(c.date, -3) < today ? today : addDays(c.date, -3), link: '/leave' })
  }
  for (const r of db.leaveRequests.filter((x) => x.requesterId === me.id && x.status === 'awaiting_cover')) {
    const declined = db.coverSlots.filter((c) => c.leaveId === r.id && c.status === 'declined').length
    if (declined) tasks.push({ id: `dc-${r.id}`, source: 'leave', title: `Find another cover: ${declined} session${declined === 1 ? '' : 's'} declined`, detail: `Your leave from ${r.startDate}`, due: today, link: '/leave' })
  }
  for (const r of db.leaveRequests.filter((x) => canDecide(db, me, x))) {
    tasks.push({ id: `ap-${r.id}`, source: 'leave', title: `Approve or reject leave: ${db.users.find((u) => u.id === r.requesterId)?.name}`, detail: `${r.startDate} to ${r.endDate}`, due: addDays(r.startDate, -3) < today ? today : addDays(r.startDate, -3), link: '/leave' })
  }

  // Assigned tasks and personal reminders.
  for (const t of db.assignedTasks.filter((x) => x.assigneeIds.includes(me.id) && !x.completions.some((c) => c.userId === me.id))) {
    tasks.push({ id: `as-${t.id}`, source: 'assigned', title: t.title, detail: t.personal ? 'Personal reminder' : `From ${db.users.find((u) => u.id === t.createdBy)?.name}${t.description ? `, ${t.description}` : ''}`, due: t.dueDate, link: '/tasks', assignedTaskId: t.id })
  }

  // Team-level items for admins, leads and the manager.
  if (me.role !== 'pat') tasks.push(...teamTasks(db, me, now))
  return tasks
}

function teamTasks(db: DbState, me: User, now: Date): Task[] {
  const today = iso(now)
  const out: Task[] = []
  const staff = visibleStaff(db, me)
  if (can(me, 'attendance')) {
    const latest = latestWeekEnding(db)
    const friday = new Date(now)
    friday.setDate(friday.getDate() - ((friday.getDay() + 2) % 7))
    if (!latest || latest < iso(friday)) out.push({ id: 'att-upload', source: 'team', title: `Upload attendance for the week ending ${fmtDate(iso(friday))}`, detail: 'At-risk flags use the latest upload', due: addDays(iso(friday), 3), link: '/attendance' })
  }
  const ready = staff.filter((u) => u.status === 'onboarding' && trainingSummary(db, u).complete)
  if (ready.length && can(me, 'staff')) out.push({ id: 'ready', source: 'team', title: `${ready.length} new joiner${ready.length === 1 ? '' : 's'} finished training: mark active and allocate`, detail: ready.map((u) => u.name).join(', '), due: today, link: '/staff' })
  const overdueTraining = staff.filter((u) => needsTraining(u) && u.status !== 'inactive' && trainingSummary(db, u, now).overdue.length > 0)
  if (overdueTraining.length) out.push({ id: 'tr-overdue', source: 'team', title: `${overdueTraining.length} staff with overdue training`, detail: overdueTraining.map((u) => u.name).join(', '), due: null, link: '/training-tracker' })
  const noPat = visibleGroups(db, me).filter((g) => !g.patId && db.intakes.find((i) => i.id === g.intakeId)?.status !== 'closed')
  if (noPat.length && can(me, 'allocation')) out.push({ id: 'nopat', source: 'team', title: `${noPat.length} group${noPat.length === 1 ? '' : 's'} without a PAT`, detail: '', due: null, link: '/groups?pat=none' })
  if (isTop(me.role)) {
    for (const r of probationRows(db, today).filter(needsManager)) {
      if (r.status === 'awaiting_hr') {
        out.push({ id: `pb-hr-${r.user.id}`, source: 'probation', title: `Confirm ${r.user.name}'s probation outcome to the HR manager`, detail: r.probation.outcome === 'confirmed' ? 'Passed and confirmed' : 'Not passed', due: addDays((r.probation.decidedAt ?? today).slice(0, 10), 2), link: `/probation?open=${r.user.id}` })
      } else {
        out.push({ id: `pb-${r.user.id}`, source: 'probation', title: `Confirm probation: ${r.user.name}`, detail: `${r.daysLeft < 0 ? `Ended ${-r.daysLeft} days ago` : r.daysLeft === 0 ? 'Ends today' : `Ends in ${r.daysLeft} days`}, started ${fmtDate(r.user.startDate)}`, due: r.end, link: `/probation?open=${r.user.id}` })
      }
    }
  }
  for (const t of db.assignedTasks.filter((x) => x.createdBy === me.id && !x.personal)) {
    const open = t.assigneeIds.length - t.completions.length
    if (open > 0 && t.dueDate && t.dueDate < today) out.push({ id: `track-${t.id}`, source: 'team', title: `"${t.title}": ${open} of ${t.assigneeIds.length} not done`, detail: 'Past its due date', due: t.dueDate, link: '/tasks?tab=assigned' })
  }
  return out
}

export function sortTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.title.localeCompare(b.title))
}

/** Who may edit or delete an assigned task or reminder: whoever created it, and the PAT Manager / Master Owner for assigned tasks. */
export function canEditTask(me: User, t: AssignedTask): boolean {
  if (t.personal) return t.createdBy === me.id
  return t.createdBy === me.id || isTop(me.role)
}

/** Who can assign tasks to others. */
export const canAssignTasks = (me: User) => me.role === 'lead' || can(me, 'tasks')
