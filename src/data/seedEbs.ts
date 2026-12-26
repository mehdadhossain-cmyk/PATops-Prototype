// Demo data for the EBS requirements: registers, contacts after absence, support, referrals,
// student finance, results, temporary cover, KPI targets and training sessions.
// Everything is made up and dated around today, so the demo always has something due.
import type {
  CollegeCalendar, CommLog, DbState, KpiTarget, LeaveRequest, Register, RetentionResult, RiskFactor, RiskFlag, RiskNote,
  SfeCase, Student, SupportRecord, SupportType, TempCover, TrainingSession, User,
} from './types'
import { REFERRAL_DEPARTMENTS } from './types'
import { isBreak, isWorkingDay, localDate, nextWorkingDay, plusDays, weekday, weekStart } from './dates'

type NewKeys = 'registers' | 'calendar' | 'tempCovers' | 'riskFactors' | 'riskFlags' | 'supportRecords' | 'sfeCases' | 'retentionResults' | 'kpiTargets' | 'trainingSessions'
export type BeforeEbs = Omit<DbState, NewKeys>

function rng(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

/** The PAT used in the guided journeys. */
export const DEMO_PAT = 'Sofia Rahman'

/** Named in the PAT team's requests so far. The full KPI 10a list is still to be confirmed. */
export const seedRiskFactors: RiskFactor[] = [
  { id: 'attendance', label: 'Attendance below 65%', description: 'From the weekly attendance figures', source: 'automatic', active: true },
  { id: 'weeks_absent', label: 'Absent two or more weeks in a row', description: 'From the daily registers', source: 'automatic', active: true },
  { id: 'missed_submissions', label: 'Missed submissions', description: 'From the non-submission lists', source: 'automatic', active: true },
  { id: 'support_plan', label: 'Support plan concern', description: 'An LSA follow-up is late', source: 'automatic', active: true },
  { id: 'wellbeing', label: 'Wellbeing', description: 'A wellbeing form or plan is open', source: 'automatic', active: true },
  { id: 'vle', label: 'Not using the online learning system', description: 'No recent activity', source: 'recorded', active: true },
  { id: 'resit_rwa', label: 'Resits or RWA', description: 'Resitting or repeating with attendance', source: 'recorded', active: true },
  { id: 'academic_failure', label: 'Academic failure', description: 'Failed one or more modules', source: 'recorded', active: true },
  { id: 'misconduct', label: 'Academic misconduct', description: 'An open or upheld case', source: 'recorded', active: true },
]

/** England bank holidays. */
const bankHolidays = [
  '2026-08-31', '2026-12-25', '2026-12-28', '2027-01-01', '2027-03-26', '2027-03-29', '2027-05-03', '2027-05-31', '2027-08-30', '2027-12-27', '2027-12-28',
]

const WEEKS = 6

export function addEbsSeed(d: BeforeEbs): DbState {
  const rand = rng(68012)
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)]
  const now = new Date()
  const today = localDate(now)
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const at = (date: string, hour: number) => {
    const [y, m, dd] = date.split('-').map(Number)
    const t = new Date(y, m - 1, dd, hour, Math.floor(rand() * 60))
    return new Date(Math.min(t.getTime(), now.getTime() - 5 * 60000)).toISOString()
  }

  // One reading week five weeks ago, so the "starts again after a break" rule can be seen.
  const breakFrom = plusDays(weekStart(today), -35)
  const calendar: CollegeCalendar = { bankHolidays, breaks: [{ name: 'Reading week', from: breakFrom, to: plusDays(breakFrom, 6) }] }

  const users: User[] = d.users.map((u, i) => ({ ...u, officePhone: u.officePhone ?? (u.status === 'invited' ? '' : `0161 496 0${String(100 + i)}`) }))
  const students: Student[] = d.students.map((s) => ({ ...s, entry: s.entry ?? (rand() < 0.12 ? 'returning' : 'new') }))
  const demoPat = users.find((u) => u.name === DEMO_PAT && u.role === 'pat')?.id

  const attendance = new Map<string, number>()
  for (const r of d.attendance) attendance.set(r.studentId, r.overall) // records are oldest first
  const byGroup = new Map<string, Student[]>()
  for (const s of students) if (s.status === 'active') byGroup.set(s.groupId, [...(byGroup.get(s.groupId) ?? []), s])
  const intakeStart = new Map(d.intakes.map((i) => [i.id, i.startDate]))

  // Registers for the last six weeks.
  const missing = new Set(students.filter(() => rand() < 0.02).map((s) => s.id)) // stopped attending two to three weeks ago
  const missingFrom = plusDays(weekStart(today), -14)
  const registers: Register[] = []
  for (const g of d.groups) {
    const list = byGroup.get(g.id) ?? []
    if (!list.length) continue
    for (let date = plusDays(weekStart(today), -7 * WEEKS); date <= today; date = plusDays(date, 1)) {
      if (!g.classDays.includes(weekday(date)) || date < (intakeStart.get(g.intakeId) ?? '') || bankHolidays.includes(date) || isBreak(date, calendar)) continue
      if (date === today && clock < g.startTime) continue
      const recent = date > plusDays(today, -8)
      const r = rand()
      const state = r < 0.02 ? 'no_class' : recent && r < 0.07 && g.patId !== demoPat ? 'unmarked' : 'marked'
      const absences: Register['absences'] = []
      if (state === 'marked') {
        for (const s of list) {
          const gone = missing.has(s.id) && date >= missingFrom
          const chance = Math.max(0.02, Math.min(0.9, ((100 - (attendance.get(s.id) ?? 85)) / 100) * 0.75))
          if (gone || rand() < chance) absences.push({ studentId: s.id, authorised: !gone && rand() < 0.08 })
        }
      }
      registers.push({ id: `rg-${registers.length + 1}`, groupId: g.id, date, state, absences })
    }
  }

  // The demo PAT always has a class on the last working day, so contacts are due today.
  let lastWorkingDay = plusDays(today, -1)
  while (!isWorkingDay(lastWorkingDay, calendar)) lastWorkingDay = plusDays(lastWorkingDay, -1)
  const demoGroup = d.groups.find((g) => demoPat && g.patId === demoPat && (byGroup.get(g.id) ?? []).length > 6)
  if (demoGroup && !registers.some((r) => r.date === lastWorkingDay && d.groups.find((g) => g.id === r.groupId)?.patId === demoPat)) {
    const list = byGroup.get(demoGroup.id)!
    registers.push({ id: `rg-${registers.length + 1}`, groupId: demoGroup.id, date: lastWorkingDay, state: 'marked', absences: [list[1], list[4], list[6], ...list.filter((s) => missing.has(s.id))].filter((s, i, a) => a.indexOf(s) === i).map((s) => ({ studentId: s.id, authorised: false })) })
  }

  const comms = [...d.comms, ...absenceContacts()].sort((a, b) => a.at.localeCompare(b.at))

  function absenceContacts(): CommLog[] {
    const notes = [
      'Asked why they missed class. Childcare problem, will attend the next one.',
      'Student was unwell. Sent the slides and agreed to catch up this week.',
      'Shift was changed at short notice. Will speak to their manager about class days.',
      'Train was cancelled. Reminded them to tell me before class next time.',
      'Discussed attendance and offered a catch-up meeting.',
    ]
    const out: CommLog[] = []
    const contacted = new Map<string, string[]>() // student -> dates of contacts
    const note = (id: string, date: string) => contacted.set(id, [...(contacted.get(id) ?? []), date])
    for (const c of d.comms) if (c.studentId && c.kind === 'individual' && !c.voidedAt) note(c.studentId, localDate(c.at))
    const patOf = new Map(d.groups.map((g) => [g.id, g.patId]))
    const activePats = users.filter((u) => u.role === 'pat').map((u) => u.id)
    const care = new Map(activePats.map((id, i) => [id, i % 9 === 4 ? 0.6 : 0.86 + (i % 5) * 0.03]))
    // Contacts the demo PAT still has to make: everyone from the last working day on, and two that are already late.
    let leftLate = 2
    for (const r of [...registers].sort((a, b) => b.date.localeCompare(a.date))) {
      const patId = patOf.get(r.groupId)
      if (!patId) continue
      const due = nextWorkingDay(r.date, calendar)
      if (patId === demoPat && r.date >= lastWorkingDay) continue
      for (const a of r.absences) {
        if (a.authorised || contacted.get(a.studentId)?.some((x) => x >= r.date && x <= due)) continue
        if (patId === demoPat && r.date > plusDays(today, -9)) {
          if (leftLate > 0 && !contacted.get(a.studentId)?.some((x) => x >= r.date)) {
            leftLate--
            note(a.studentId, r.date)
            continue
          }
        }
        const good = patId === demoPat || rand() < (care.get(patId) ?? 0.85) * (due >= today ? 0.55 : 1)
        const on = good ? (rand() < 0.35 ? r.date : due) : rand() < 0.75 ? plusDays(due, 1 + Math.floor(rand() * 3)) : null
        if (!on || on > today || (on === today && now.getHours() < 9)) continue
        note(a.studentId, on)
        const x = rand()
        const outcome = x < 0.62 ? 'reached' : x < 0.86 ? 'no_answer' : x < 0.97 ? 'left_message' : 'wrong_number'
        const when = at(on, on === r.date ? 16 + Math.floor(rand() * 4) : 9 + Math.floor(rand() * 8))
        out.push({
          id: `cla-${out.length + 1}`, authorId: patId, kind: 'individual', studentId: a.studentId, groupIds: [],
          channels: rand() < 0.6 ? ['phone'] : ['whatsapp'], direction: 'outbound', outcome, reason: 'attendance',
          summary: outcome === 'reached' ? pick(notes) : outcome === 'no_answer' ? 'No answer. Sent a message asking them to call back.' : outcome === 'left_message' ? 'Left a voicemail about the missed class.' : 'Number is no longer in use. Asked for an updated number by email.',
          at: when, loggedAt: when, followUpDate: null, followUpDoneAt: null, voidedAt: null, voidReason: '',
        })
      }
    }
    return out
  }

  const patOf = (groupId: string) => d.groups.find((g) => g.id === groupId)?.patId ?? 'u-admin-1'
  const staffFor = (s: Student) => patOf(s.groupId)

  // Risk factors recorded by staff.
  const riskFlags: RiskFlag[] = []
  const flagNotes: [string, string, number][] = [
    ['vle', 'No log-in for three weeks', 0.012],
    ['resit_rwa', 'Repeating one module with attendance', 0.01],
    ['academic_failure', 'Failed one module at first attempt', 0.006],
    ['misconduct', 'Case opened by the module team', 0.003],
  ]
  for (const s of students) {
    if (s.status !== 'active') continue
    const low = (attendance.get(s.id) ?? 100) < 65
    for (const [factorId, note, chance] of flagNotes) {
      if (rand() < chance * (low ? 8 : 1)) riskFlags.push({ id: `rf-${riskFlags.length + 1}`, studentId: s.id, factorId, since: plusDays(today, -7 - Math.floor(rand() * 40)), note, recordedBy: 'u-admin-1', clearedAt: null })
    }
  }

  // Students whose attendance has recovered and whose case is ready to close.
  const riskNotes: RiskNote[] = [...d.riskNotes]
  const noted = new Set(riskNotes.map((n) => n.studentId))
  const flaggedIds = new Set(riskFlags.map((f) => f.studentId))
  const recovered = students.filter((s) => {
    const a = attendance.get(s.id) ?? 0
    return s.status === 'active' && a >= 66 && a < 76 && !noted.has(s.id) && !flaggedIds.has(s.id) && !missing.has(s.id) && patOf(s.groupId) !== 'u-admin-1'
  })
  for (const s of recovered.filter((_, i) => i % 7 === 0)) {
    const add = (days: number, authorId: string, stage: RiskNote['stage'], text: string) => riskNotes.push({ id: `rne-${riskNotes.length + 1}`, studentId: s.id, authorId, at: at(plusDays(today, -days), 11), text, stage })
    add(32, staffFor(s), 'pat_contacted', 'Missed several classes after a change in work hours.')
    add(27, 'u-admin-1', 'action_plan', 'Agreed to attend both classes each week. PAT to check every Friday.')
    add(3, staffFor(s), null, 'Attended every class for the last three weeks.')
  }

  // Support offered and referrals.
  const supportRecords: SupportRecord[] = []
  const reasons: Record<SupportType, string[]> = {
    assessment_help: ['Essay structure and referencing', 'Understanding the assignment brief'],
    reminder: ['Submission deadline next week', 'Upload evidence before Friday'],
    one_to_one: ['Catch-up on missed classes', 'Study plan for the rest of the term'],
    referral: ['Needs help with academic writing', 'Payment has not arrived', 'Wants to change course', 'Struggling to use the online learning system'],
    follow_up: ['Check progress after the one-to-one', 'Check the referral went through'],
  }
  for (const s of students) {
    if (s.status !== 'active') continue
    const low = (attendance.get(s.id) ?? 100) < 65
    if (rand() > (low ? 0.5 : 0.07)) continue
    const type = pick<SupportType>(['assessment_help', 'reminder', 'one_to_one', 'referral', 'referral', 'follow_up'])
    const offeredOn = plusDays(today, -2 - Math.floor(rand() * 40))
    const dueDate = type === 'referral' ? plusDays(offeredOn, 10) : null
    const finished = rand() < (dueDate && dueDate >= today ? 0.15 : 0.82)
    const takes = 2 + Math.floor(rand() * 10)
    const completedOn = finished ? [plusDays(offeredOn, takes), today].sort()[0] : null
    supportRecords.push({
      id: `su-${supportRecords.length + 1}`, studentId: s.id, type, offeredOn, received: finished ? (rand() < 0.88 ? 'received' : 'declined') : 'waiting',
      reason: pick(reasons[type]), department: type === 'referral' ? pick(REFERRAL_DEPARTMENTS) : '', personResponsible: type === 'referral' ? pick(['Helen Marsh', 'Tom Ellery', 'Grace Oduya']) : '',
      dueDate, completedOn, result: finished ? 'Support given and student informed' : '', createdBy: staffFor(s), createdAt: at(offeredOn, 11),
    })
  }

  // Student finance follow-up.
  const sfeCases: SfeCase[] = []
  for (const s of students) {
    if (s.status !== 'active' || rand() > 0.045) continue
    const contact = plusDays(today, -1 - Math.floor(rand() * 14))
    sfeCases.push({
      id: `sfe-${sfeCases.length + 1}`, studentId: s.id, outstanding: pick(['Award letter not uploaded', 'Application not finished', 'Identity evidence requested', 'Course details need correcting']),
      lastContact: contact, nextAction: pick(['Call to check the upload', 'Help finish the application', 'Send the evidence checklist']), nextActionDate: plusDays(today, -4 + Math.floor(rand() * 12)),
      resolvedOn: rand() < 0.25 ? plusDays(contact, 1) : null, updatedBy: staffFor(s), updatedAt: at(contact, 12),
    })
  }

  // The demo PAT's student with the lowest attendance has a full history, so the student page has something in every part.
  const shown = students.filter((s) => s.status === 'active' && patOf(s.groupId) === demoPat && !missing.has(s.id))
    .sort((a, b) => (attendance.get(a.id) ?? 100) - (attendance.get(b.id) ?? 100))[0]
  if (shown && demoPat) {
    const on = (days: number) => plusDays(today, -days)
    const base = { studentId: shown.id, createdBy: demoPat }
    supportRecords.push(
      { ...base, id: 'su-demo-1', type: 'one_to_one', offeredOn: on(26), received: 'received', reason: 'Catch-up on missed classes', department: '', personResponsible: '', dueDate: null, completedOn: on(24), result: 'Agreed a weekly study plan', createdAt: at(on(26), 11) },
      { ...base, id: 'su-demo-2', type: 'referral', offeredOn: on(20), received: 'received', reason: 'Needs help with academic writing', department: 'Academic skills', personResponsible: 'Grace Oduya', dueDate: on(10), completedOn: on(13), result: 'Attended two writing sessions', createdAt: at(on(20), 11) },
      { ...base, id: 'su-demo-3', type: 'follow_up', offeredOn: on(4), received: 'waiting', reason: 'Check progress on the study plan', department: '', personResponsible: '', dueDate: null, completedOn: null, result: '', createdAt: at(on(4), 11) },
    )
    if (!sfeCases.some((c) => c.studentId === shown.id)) sfeCases.push({ id: 'sfe-demo', studentId: shown.id, outstanding: 'Award letter not uploaded', lastContact: on(3), nextAction: 'Call to check the upload', nextActionDate: plusDays(today, 2), resolvedOn: null, updatedBy: demoPat, updatedAt: at(on(3), 12) })
  }

  // Retention results.
  const retentionResults: RetentionResult[] = []
  const result = (s: Student, outcome: RetentionResult['outcome'], reason: string) => {
    const date = plusDays(today, -Math.floor(rand() * 56))
    retentionResults.push({ id: `rr-${retentionResults.length + 1}`, studentId: s.id, outcome, date, reason, recordedBy: 'u-admin-1', recordedAt: at(date, 14) })
  }
  for (const s of students) {
    if (s.status === 'withdrawn' && rand() < 0.35) result(s, 'withdrawn', pick(['Work commitments', 'Moved away from the area', 'No attendance after repeated contact']))
    else if (s.status === 'interrupted' && rand() < 0.4) result(s, 'deferred', pick(['Health reasons, plans to return next intake', 'Family circumstances']))
    else if (s.status === 'active' && (attendance.get(s.id) ?? 0) >= 65 && (attendance.get(s.id) ?? 0) < 74 && rand() < 0.3) result(s, 'retained', pick(['Attendance recovered after an action plan', 'Back in class and up to date with work']))
  }

  // Temporary cover arranged by leads, and one PAT on leave with nobody covering yet.
  const tempCovers: TempCover[] = []
  const campusPats = (c: string) => users.filter((u) => u.role === 'pat' && u.status === 'active' && u.campusId === c)
  const leadOf = (c: string) => users.find((u) => u.role === 'lead' && u.campusId === c)?.id ?? 'u-manager'
  const cover = (campus: string, from: number, to: number, reason: string) => {
    const [away, stand] = campusPats(campus).slice(2)
    const g = d.groups.find((x) => x.patId === away?.id)
    if (g && stand) tempCovers.push({ id: `tc-${tempCovers.length + 1}`, groupId: g.id, coverPatId: stand.id, fromDate: plusDays(today, from), toDate: plusDays(today, to), reason, createdBy: leadOf(campus), createdAt: at(plusDays(today, Math.min(from, 0) - 1), 10), endedAt: null })
  }
  cover('c-derby', -2, 3, 'Training away from campus')
  cover('c-newcastle', 6, 10, 'Annual leave')
  cover('c-sunderland', -20, -14, 'Sick leave')

  const away = campusPats('c-salford').filter((u) => u.id !== demoPat).at(-1)
  const leaveRequests: LeaveRequest[] = [...d.leaveRequests]
  if (away && !leaveRequests.some((r) => r.id === 'lv-uncovered')) {
    leaveRequests.push({
      id: 'lv-uncovered', requesterId: away.id, type: 'other', startDate: today, endDate: plusDays(today, 6), reason: 'Unwell', status: 'approved', createdAt: at(plusDays(today, -1), 17),
      leadDecision: { by: leadOf('c-salford'), at: at(plusDays(today, -1), 18), approved: true, note: 'Get well soon. I will arrange cover.' },
      managerDecision: { by: 'u-manager', at: at(plusDays(today, -1), 19), approved: true, note: '' }, cancelledAt: null,
    })
  }

  const target = (kpiId: KpiTarget['kpiId'], value: number, daysAgo: number): KpiTarget => ({ id: `kt-${kpiId}-${daysAgo}`, kpiId, target: value, from: plusDays(today, -daysAgo), setBy: 'u-manager', example: true })
  const kpiTargets = [
    target('attendance', 75, 180), target('attendance', 80, 45), target('groups_on_target', 60, 180), target('contacted_on_time', 85, 180), target('contacted_on_time', 90, 45),
    target('withdrawals', 20, 180), target('referrals_on_time', 80, 180), target('retained', 60, 180),
  ]

  // Training sessions.
  const pats = users.filter((u) => u.role === 'pat' && u.status === 'active').map((u) => u.id)
  const session = (id: string, topic: string, daysAgo: number, trainer: string, signDays: number, signedShare: number): TrainingSession => {
    const date = plusDays(today, -daysAgo)
    const held = daysAgo > 0
    const attended = held ? pats.filter((p) => p === demoPat || rand() < 0.88) : null
    return {
      id, topic, date, startTime: '14:00', trainer, invitedIds: pats, attendedIds: attended, signOffDue: plusDays(date, signDays), createdBy: 'u-admin-1',
      recordingUrl: held ? `https://example.ac.uk/recordings/${id}` : '', materialsUrl: `https://example.ac.uk/materials/${id}`,
      signOffs: held ? pats.filter((p) => (p === demoPat ? daysAgo > 20 : rand() < signedShare)).map((userId) => ({ userId, at: at(plusDays(date, 1), 10) })) : [],
    }
  }
  const trainingSessions = [
    session('ts-1', 'Recording contacts in the call log', 34, 'Sarah Mitchell', 7, 0.94),
    session('ts-2', 'Supporting students at risk', 4, 'Sarah Mitchell', 9, 0.55),
    session('ts-3', 'Helping students with Student Finance', -7, 'Helen Marsh', 7, 0),
  ]

  return {
    ...d, version: 12, users, students, comms, leaveRequests, riskNotes, registers, calendar, tempCovers, riskFactors: seedRiskFactors, riskFlags,
    supportRecords, sfeCases, retentionResults, kpiTargets, trainingSessions,
  }
}
