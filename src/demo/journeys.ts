// The guided journeys: who signs in, where they go and what to look at.
import { patContactList } from '../data/absence'
import { coverClashes } from '../data/cover'
import { isCoverActive, localDate } from '../data/dates'
import { can } from '../data/logic'
import { riskRows } from '../data/risk'
import { DEMO_PAT } from '../data/seedEbs'
import { canSignWeek, visibleReports } from '../data/weekly'
import { openCase, readyForStage1 } from '../data/stages'
import { canSignOff } from '../data/sessions'
import { latestResult, leaveWithoutCover } from '../data/support'
import { fullTimeline } from '../data/timeline'
import type { DbState } from '../data/types'

/** The people and records each journey uses. Chosen when it starts so they stay the same throughout. */
export interface Cast {
  startedAt: string
  pat: string
  lead: string
  admin: string
  manager: string
  richStudent: string
  absentStudent: string
  awayPat: string
  coverGroup: string
  coverFrom: string
  coverTo: string
  coverPat: string
  riskStudent: string
  recoveredStudent: string
  /** A student with one risk that staff recorded and can now resolve. */
  resolveStudent: string
  resolveFlag: string
  session: string
  escalateStudent: string
  weekReport: string
  /** A student who is due to start Stage 1, and one whose referral waits for approval. */
  stageStudent: string
  referralStudent: string
}

export interface Step {
  as: keyof Pick<Cast, 'pat' | 'lead' | 'admin' | 'manager' | 'coverPat'>
  path: (c: Cast) => string
  /** The data-tour name of the part of the screen to outline. */
  target?: string
  title: string
  text: (c: Cast, db: DbState) => string
  /** For steps where the viewer does something: true once it has been done. */
  done?: (db: DbState, c: Cast) => boolean
}

export interface Journey {
  id: string
  title: string
  who: string
  summary: string
  steps: Step[]
}

const nameOf = (db: DbState, id: string) => {
  const s = db.students.find((x) => x.id === id)
  return s ? `${s.firstName} ${s.lastName}` : db.users.find((u) => u.id === id)?.name ?? ''
}
const code = (db: DbState, id: string) => db.groups.find((g) => g.id === id)?.code ?? ''

/** Picks the cast, or says what is missing (for example after the demo data has been changed). */
export function castFor(db: DbState): Cast | null {
  const active = db.users.filter((u) => u.status === 'active')
  const pat = active.find((u) => u.name === DEMO_PAT && u.role === 'pat')
  const lead = active.find((u) => u.role === 'lead' && u.campusId === pat?.campusId)
  const admin = active.find((u) => u.role === 'admin' && can(u, 'attendance'))
  const manager = active.find((u) => u.role === 'manager')
  if (!pat || !lead || !admin || !manager) return null

  const mine = new Set(db.groups.filter((g) => g.patId === pat.id).map((g) => g.id))
  const students = db.students.filter((s) => s.status === 'active' && mine.has(s.groupId))
  const kinds = (id: string) => new Set(fullTimeline(db, id).map((t) => t.kind)).size
  const support = (id: string) => db.supportRecords.filter((r) => r.studentId === id).length
  const richStudent = [...students].sort((a, b) => kinds(b.id) + support(b.id) - kinds(a.id) - support(a.id))[0]?.id ?? ''
  const absentStudent = patContactList(db, pat)[0]?.studentId ?? ''

  const today = localDate()
  const gap = leaveWithoutCover(db, pat.campusId)[0]
  const group = db.groups.find((g) => g.id === gap?.sessions[0]?.groupId)
  const from = gap && gap.leave.startDate > today ? gap.leave.startDate : today
  const cover = group ? active.filter((u) => u.role === 'pat' && u.campusId === group.campusId && u.id !== group.patId && u.id !== pat.id)
    .sort((a, b) => coverClashes(db, a.id, group, from, gap!.leave.endDate).length - coverClashes(db, b.id, group, from, gap!.leave.endDate).length || a.name.localeCompare(b.name))[0] : undefined

  const { atRisk, recovering } = riskRows(db, admin)
  const risk = [...atRisk].sort((a, b) => b.factors.length - a.factors.length)
  const toResolve = atRisk.map((r) => ({ id: r.student.id, flags: r.factors.filter((f) => f.flagId) }))
    .find((r) => r.id !== risk[0]?.student.id && r.flags.length === 1 && r.flags[0].factor.id === 'vle')
  return {
    startedAt: new Date().toISOString(), pat: pat.id, lead: lead.id, admin: admin.id, manager: manager.id, richStudent, absentStudent,
    awayPat: gap?.leave.requesterId ?? '', coverGroup: group?.id ?? '', coverFrom: from, coverTo: gap?.leave.endDate ?? today, coverPat: cover?.id ?? '',
    riskStudent: risk[0]?.student.id ?? '', resolveStudent: toResolve?.id ?? '', resolveFlag: toResolve?.flags[0].flagId ?? '', recoveredStudent: recovering.find((r) => !latestResult(db, r.student.id))?.student.id ?? '',
    escalateStudent: riskRows(db, pat).atRisk.find((r) => r.student.id !== richStudent && r.student.id !== absentStudent && r.student.id !== risk[0]?.student.id && !db.escalations.some((e) => e.studentId === r.student.id))?.student.id ?? '',
    weekReport: visibleReports(db, lead).find((r) => canSignWeek(db, r, lead))?.id ?? '',
    stageStudent: readyForStage1(db, admin).find((r) => r.student.id !== risk[0]?.student.id && r.trigger.startsWith('Absent'))?.student.id ?? readyForStage1(db, admin)[0]?.student.id ?? '',
    referralStudent: db.stageCases.find((c) => !c.closedOn && c.recommendation?.value === 'withdrawal' && !c.approval)?.studentId ?? '',
    session: db.trainingSessions.find((s) => canSignOff(s, pat.id))?.id ?? '',
  }
}

export const JOURNEYS: Journey[] = [
  {
    id: 'student', title: 'See everything about one student', who: 'PAT', summary: 'Attendance, contacts, support and results on one page, then one full report.',
    steps: [
      { as: 'pat', path: () => '/students', target: 'student-filters', title: 'Find the student', text: (c, db) => `A PAT sees only their own students. Search by name, ID, email or phone, or filter by intake and new or returning. We will open ${nameOf(db, c.richStudent)}.` },
      { as: 'pat', path: (c) => `/students/${c.richStudent}`, target: 'snapshot', title: 'The main facts first', text: () => 'Risk, attendance, weeks absent, last contact, missed work, attendance stage, support plans and Student Finance. Anything that needs action is red.' },
      { as: 'pat', path: (c) => `/students/${c.richStudent}?tab=support`, target: 'student-tabs', title: 'Support in one place', text: () => 'Support offered, referrals, Student Finance, missed submissions, LSA and wellbeing are together, so nobody has to open other files.' },
      { as: 'pat', path: (c) => `/students/${c.richStudent}?tab=record`, target: 'student-tabs', title: 'Everything by date', text: () => 'Every contact, absence, referral and result in one list, with who recorded it.' },
      { as: 'pat', path: (c) => `/students/${c.richStudent}/report`, target: 'report-actions', title: 'One full report', text: () => 'The whole record can be saved as a PDF or exported to Excel.' },
    ],
  },
  {
    id: 'absent', title: 'Contact an absent student on time', who: 'PAT', summary: 'Absent students come to the PAT automatically. Saving the contact completes the job.',
    steps: [
      { as: 'pat', path: () => '/', target: 'open-absent', title: 'Start the day', text: () => 'The dashboard shows who was absent and who still needs contact. The PAT does not have to look for them.' },
      { as: 'pat', path: () => '/absent', target: 'contact-table', title: 'Who to contact first', text: () => 'Late students are at the top. The deadline is the end of the next working day. Attendance, weeks absent and last contact are next to each name.' },
      {
        as: 'pat', path: () => '/absent', target: 'log-contact', title: 'Save the contact', text: (c, db) => `Press Log contact for ${nameOf(db, c.absentStudent)}. Choose the result, write what was said and save.`,
        done: (db, c) => db.comms.some((x) => x.studentId === c.absentStudent && x.loggedAt >= c.startedAt),
      },
      { as: 'pat', path: () => '/absent', target: 'contact-table', title: 'Off the list', text: (c, db) => `${nameOf(db, c.absentStudent)} has left the list. Nothing had to be ticked, because the saved contact completes it.` },
      { as: 'pat', path: (c) => `/students/${c.absentStudent}?tab=contact`, target: 'student-tabs', title: 'Already on the student record', text: () => 'The same contact is in the call log and on the student page. It was typed once.' },
    ],
  },
  {
    id: 'cover', title: 'Arrange cover when a PAT is away', who: 'PAT Lead', summary: 'The lead sees the gap, gives the group to another PAT for set dates, and access follows.',
    steps: [
      { as: 'lead', path: () => '/', target: 'attention', title: 'What needs attention', text: () => 'The lead sees late contacts and PATs on leave with classes not covered.' },
      { as: 'lead', path: () => '/absent', target: 'daily-list', title: 'Daily list by PAT', text: () => 'Each PAT, how many students were absent, and how many have been contacted.' },
      { as: 'lead', path: () => '/cover', target: 'uncovered', title: 'Classes without cover', text: (c, db) => `${nameOf(db, c.awayPat)} is away and these classes have nobody. Press Next to arrange cover for ${code(db, c.coverGroup)}.` },
      {
        as: 'lead', path: (c) => `/cover?group=${c.coverGroup}&from=${c.coverFrom}&to=${c.coverTo}`, target: 'cover-form', title: 'Choose who covers', text: (c, db) => `The list shows who is free. Choose ${nameOf(db, c.coverPat)}, add a reason and save.`,
        done: (db, c) => db.tempCovers.some((t) => t.groupId === c.coverGroup && t.coverPatId === c.coverPat && isCoverActive(t, localDate())),
      },
      { as: 'coverPat', path: () => '/', target: 'covering', title: 'The covering PAT signs in', text: (c, db) => `${nameOf(db, c.coverPat)} now sees ${code(db, c.coverGroup)} and its absent students. Access ends by itself after the last date.` },
    ],
  },
  {
    id: 'risk', title: 'Help a student at risk', who: 'PAT Admin', summary: 'Review the reasons, refer the student, resolve a risk with its date, and record when a student is retained.',
    steps: [
      { as: 'admin', path: () => '/at-risk', target: 'risk-table', title: 'The list builds itself', text: () => 'Any one of the 13 high-risk factors adds a student. Low attendance, two weeks absent and missed assessments are found by the system. Each risk shows the day it was identified and how long it has been open.' },
      {
        as: 'admin', path: (c) => `/students/${c.riskStudent}?tab=support`, target: 'refer', title: 'Refer the student', text: (c, db) => `${nameOf(db, c.riskStudent)} has several risk factors. Press Refer to a department, add the person responsible, a date and the reason, then save.`,
        done: (db, c) => db.supportRecords.some((r) => r.studentId === c.riskStudent && r.type === 'referral' && r.createdAt >= c.startedAt),
      },
      {
        as: 'admin', path: (c) => `/students/${c.riskStudent}?tab=risk`, target: 'risk-note-form', title: 'Add a PAT Admin comment', text: () => 'Write a comment for the PAT and save it. PAT notes and PAT Admin comments are kept apart on the risk list.',
        done: (db, c) => db.riskNotes.some((n) => n.studentId === c.riskStudent && n.at >= c.startedAt),
      },
      {
        as: 'admin', path: (c) => `/students/${c.resolveStudent}?tab=risk`, target: 'recorded-risk', title: 'Resolve a risk', text: (c, db) => `${nameOf(db, c.resolveStudent)} is using the online system again. Press Resolve, check the resolution date, say how it was resolved and save.`,
        done: (db, c) => db.riskFlags.some((f) => f.id === c.resolveFlag && f.clearedAt),
      },
      {
        as: 'admin', path: (c) => `/students/${c.recoveredStudent}?tab=risk`, target: 'record-result', title: 'Record a good result', text: (c, db) => `${nameOf(db, c.recoveredStudent)} is attending again. Press Record result, choose Retained and give the reason.`,
        done: (db, c) => db.retentionResults.some((r) => r.studentId === c.recoveredStudent && r.recordedAt >= c.startedAt),
      },
      { as: 'admin', path: () => '/at-risk?tab=dates', target: 'resolve-times', title: 'How long risks take to resolve', text: () => 'Every open and resolved risk is counted here, with the average days to resolve each type. The list below shows both dates, and can be filtered by either one.' },
      { as: 'admin', path: () => '/support', target: 'support-stats', title: 'Results can be counted', text: () => 'Open and overdue referrals and students retained are counted here and on the KPI dashboard.' },
    ],
  },
  {
    id: 'kpi', title: 'Check KPIs and change a target', who: 'PAT Manager', summary: 'Results against targets for every campus, with the numbers behind them.',
    steps: [
      { as: 'manager', path: () => '/', target: 'open-kpis', title: 'Management view', text: () => 'The manager sees every campus on the first screen.' },
      { as: 'manager', path: () => '/kpis', target: 'kpi-cards', title: 'Result, target and change', text: () => 'Continuation and attendance are the two main KPIs. Below them are the things PATs do to get there. The targets are the ones in the August 2026 PAT KPIs.' },
      { as: 'manager', path: () => '/kpis', target: 'kpi-compare', title: 'Compare PAT Leads', text: () => 'Every lead side by side, measured through their PATs. Choose a campus or a PAT at the top to look closer.' },
      {
        as: 'manager', path: () => '/kpis', target: 'edit-target-contacted_on_time', title: 'Change a target', text: () => 'If the policy changes, press Change, enter a new target and save. Earlier targets are kept with their dates.',
        done: (db, c) => db.audit.some((e) => e.type === 'kpi.target' && e.at >= c.startedAt),
      },
      { as: 'manager', path: () => '/absent', target: 'daily-list', title: 'Look behind the number', text: () => 'The manager can go from a KPI to the daily list, and see which PAT and which students are behind it.' },
    ],
  },
  {
    id: 'training', title: 'Sign off a training session', who: 'PAT Admin and PAT', summary: 'Attendance is recorded, each PAT signs off, and reminders are automatic.',
    steps: [
      { as: 'admin', path: () => '/sessions', target: 'session-people', title: 'Who came, who signed', text: () => 'Each session shows who was invited, who attended and who has signed off. Open Show people for the names.' },
      { as: 'pat', path: () => '/tasks', target: 'task-sign-off', title: 'The PAT is reminded', text: () => 'The sign-off is on the PAT task list, with a date.' },
      {
        as: 'pat', path: () => '/sessions', target: 'sign-off', title: 'Sign off', text: () => 'Tick the box and press Sign off. The date and time are saved.',
        done: (db, c) => !!db.trainingSessions.find((s) => s.id === c.session)?.signOffs.some((x) => x.userId === c.pat),
      },
      { as: 'admin', path: (c) => `/staff/${c.pat}`, target: 'staff-sessions', title: 'On the PAT profile', text: () => 'Training is on the PAT profile, with their groups, working days, lead and contact details.' },
    ],
  },
  {
    id: 'week', title: 'Escalate a concern and sign off the week', who: 'PAT, PAT Lead and PAT Manager', summary: 'A concern gets a decision, each lead checks their PATs every week, and the figures are saved.',
    steps: [
      {
        as: 'pat', path: (c) => `/students/${c.escalateStudent}?tab=support`, target: 'escalate', title: 'Escalate a student', text: (c, db) => `Press Escalate for ${nameOf(db, c.escalateStudent)}. It goes to ${nameOf(db, c.lead)}, PAT Lead. Give the reason and save.`,
        done: (db, c) => db.escalations.some((e) => e.studentId === c.escalateStudent && e.createdAt >= c.startedAt),
      },
      {
        as: 'lead', path: (c) => `/students/${c.escalateStudent}?tab=support`, target: 'decide', title: 'The lead decides', text: () => 'The lead has it on their task list. Press Record decision, write what was decided and save. The date and name are kept.',
        done: (db, c) => db.escalations.some((e) => e.studentId === c.escalateStudent && !!e.decidedAt && e.decidedAt >= c.startedAt),
      },
      {
        as: 'lead', path: () => '/weekly', target: 'weekly-check', title: 'Check the week', text: () => 'Tick each PAT after checking their figures, add a note where needed, then press Sign off the week.',
        done: (db, c) => !!db.weeklyReports.find((r) => r.id === c.weekReport)?.sign,
      },
      { as: 'manager', path: () => '/weekly', target: 'weekly-status', title: 'Who has signed', text: () => 'The manager sees which leads signed and who is late. Each saved week can be opened again, and its figures never change.' },
      { as: 'manager', path: () => '/kpis', target: 'kpi-compare', title: 'Targets for each lead', text: () => 'Leads are measured through their PATs. Press Set targets to give a lead their own numbers.' },
    ],
  },
  {
    id: 'stages', title: 'Follow the three attendance stages', who: 'PAT Admin and PAT Manager', summary: 'Start Stage 1, send the letter, approve a referral, and decide on authorised absence.',
    steps: [
      { as: 'admin', path: () => '/stages', target: 'stage-stats', title: 'What needs doing', text: () => 'Who is due to start, open cases at each stage, and any step that is late.' },
      {
        as: 'admin', path: (c) => `/students/${c.stageStudent}?tab=risk`, target: 'stage-start', title: 'Start Stage 1', text: (c, db) => `${nameOf(db, c.stageStudent)} meets a trigger in the attendance policy. Press Start Stage 1.`,
        done: (db, c) => !!openCase(db, c.stageStudent),
      },
      {
        as: 'admin', path: (c) => `/students/${c.stageStudent}?tab=risk`, target: 'stage-next', title: 'Send the letter', text: () => 'Press the button to see what the policy letter includes. Press Letter sent when it has gone. The PAT then has 5 working days to meet the student.',
        done: (db, c) => !!openCase(db, c.stageStudent)?.steps[0].letterSentOn,
      },
      { as: 'admin', path: () => '/stages?tab=absence', target: 'absence-requests', title: 'Authorised absence', text: () => 'The length of the absence decides who approves it. Approved classes stop counting as absence.' },
      {
        as: 'manager', path: (c) => `/students/${c.referralStudent}?tab=risk`, target: 'stage-next', title: 'Approve a referral', text: () => 'A referral needs three letters, three contact attempts and a Stage 3 review on the record. In this demo the manager approves in place of the Head of Academic Services. The university makes the final decision.',
        done: (db, c) => !!openCase(db, c.referralStudent)?.approval,
      },
    ],
  },
]
