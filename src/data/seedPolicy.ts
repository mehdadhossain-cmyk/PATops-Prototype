// v13 -> v14: the rules in the August 2026 PAT KPIs and the November 2026 attendance policy.
// The 13 high-risk factors, the official KPI targets, attendance stages, authorised absence and student checks.
import type { AbsenceRequest, DbState, KpiTarget, RiskFactor, StageCase, StageStep, StudentCheck } from './types'
import { absences } from './absence'
import { CHECKS, semesterOf } from './checks'
import { addWorkingDays, localDate, nextWorkingDay, plusDays, plusTeachingWeeks } from './dates'
import { DEMO_PAT } from './seedEbs'
import { applyApproval, referralBlockers, stageTrigger } from './stages'

const f = (no: number, id: string, type: string, label: string, description: string, source: RiskFactor['source'] = 'recorded', confidential = false): RiskFactor => ({ id, no, type, label, description, source, active: true, ...(confidential ? { confidential } : {}) })

/** The high-risk factors in KPI 10a. Any one of them adds a student. */
export const HIGH_RISK_FACTORS: RiskFactor[] = [
  f(1, 'attendance', 'Attendance', 'Attendance at or below 65%', 'From the weekly attendance figures', 'automatic'),
  f(2, 'weeks_absent', 'Attendance', 'No attendance for 2 weeks in a row', 'From the daily registers, without an accepted reason', 'automatic'),
  f(3, 'vle', 'Engagement', 'No online activity and no reply', 'No VLE activity for 2 teaching weeks, and no reply to at least 2 recorded contact attempts'),
  f(4, 'not_submitted', 'Submission', 'Assessment not submitted', 'Past the deadline with no extension or accepted circumstances', 'automatic'),
  f(5, 'several_outstanding', 'Submission', 'Two or more assessments outstanding', 'In the same assessment period', 'automatic'),
  f(6, 'resit_rwa', 'Submission', 'Resit or resubmission outstanding', 'Any resit or resubmission not yet completed'),
  f(7, 'final_attempt', 'Submission', 'On the final permitted attempt', 'At any assessment'),
  f(8, 'academic_failure', 'Pass', 'Failed one or more modules', 'In this academic year'),
  f(9, 'misconduct', 'Pass', 'Academic misconduct', 'More than one case in a semester, or a confirmed stage 2 case'),
  f(10, 'support_plan', 'Support', 'Support plan not in place or not followed', 'A TLA, LSP or LSA. A plan that is working is not a risk factor', 'automatic', true),
  f(11, 'circumstance', 'Circumstance', 'Temporary injury or circumstance', 'With evidence, preventing attendance or submission', 'recorded', true),
  f(12, 'wellbeing', 'Wellbeing', 'Serious wellbeing or safeguarding concern', 'Recorded by the Wellbeing team', 'recorded', true),
  f(13, 'decline', 'Pattern', 'Steady decline', 'Across two or more factors in one semester'),
]

/** Targets in the PAT KPIs (version 2.1). Continuation uses the Foundation Year stage, the first one a student reaches. */
export const OFFICIAL_TARGETS: Record<KpiTarget['kpiId'], number> = {
  continuation: 93, attendance: 65, low_followed: 100, registers: 100, contacted_on_time: 100, logged_same_day: 100,
  non_submissions: 100, referrals_on_time: 100, profiled: 100, details: 100, canvas: 100, tutorials: 100,
}

function rng(seed: number) {
  let s = seed
  return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296
}

export type BeforePolicy = Omit<DbState, 'stageCases' | 'absenceRequests' | 'studentChecks'>

export function addPolicySeed(before: BeforePolicy): DbState {
  const rand = rng(20261126)
  const today = localDate()
  const cal = before.calendar
  const admin = before.users.find((u) => u.role === 'admin' && u.permissions.includes('attendance'))?.id ?? 'u-admin-1'
  const manager = before.users.find((u) => u.role === 'manager')?.id ?? 'u-manager'
  const demoPat = before.users.find((u) => u.name === DEMO_PAT)?.id
  const patOf = new Map(before.groups.map((g) => [g.id, g.patId]))
  const past = (d: string) => (d < today ? d : today)

  // The official list replaces the example one. Factors that management added themselves stay.
  const known = new Set([...HIGH_RISK_FACTORS.map((x) => x.id), 'missed_submissions'])
  const off = new Set(before.riskFactors.filter((x) => !x.active).map((x) => x.id))
  const riskFactors = [...HIGH_RISK_FACTORS.map((x) => (off.has(x.id) ? { ...x, active: false } : x)), ...before.riskFactors.filter((x) => !known.has(x.id))]
  const riskFlags = before.riskFlags.map((x) => ({ ...x, responsible: patOf.get(before.students.find((s) => s.id === x.studentId)?.groupId ?? '') ?? admin, action: x.action ?? 'Contact the student and agree the next step', reviewDate: x.reviewDate ?? plusDays(today, 7) }))

  // Example targets give way to the official ones. Targets that someone set by hand stay in force.
  const kept = before.kpiTargets.filter((t) => !t.example && t.kpiId in OFFICIAL_TARGETS)
  const official = (Object.keys(OFFICIAL_TARGETS) as KpiTarget['kpiId'][]).map((kpiId): KpiTarget => ({ id: `kt-official-${kpiId}`, kpiId, target: OFFICIAL_TARGETS[kpiId], from: '2026-08-01', setBy: manager, example: false }))

  // The day each need for a referral was found. Most are referred within one working day.
  const supportRecords = before.supportRecords.map((r) => {
    if (r.type !== 'referral' || r.needFoundOn) return r
    return { ...r, needFoundOn: plusDays(r.offeredOn, rand() < 0.88 ? 0 : -5) }
  })

  const db: DbState = { ...before, version: 14, riskFactors, riskFlags, supportRecords, kpiTargets: [...official, ...kept], stageCases: [], absenceRequests: [], studentChecks: [] }

  // First-weeks checks and tutorials.
  const intakeStart = new Map(db.intakes.map((i) => [i.id, i.startDate]))
  const startOf = new Map(db.groups.map((g) => [g.id, intakeStart.get(g.intakeId) ?? '']))
  const share = { profiled: 0.97, canvas: 0.95, details: 0.94, tutorial_1: 0.93, tutorial_2: 0.88, tutorial_3: 0.76 }
  const studentChecks: StudentCheck[] = []
  for (const s of db.students) {
    const start = startOf.get(s.groupId)
    const semester = start ? semesterOf(start, today) : null
    if (!semester || s.status !== 'active') continue
    for (const c of CHECKS) {
      if (c.firstOnly && semester !== start) continue
      const due = plusDays(semester, c.days)
      if (plusDays(due, -7) > today || rand() > share[c.kind] * (due > today ? 0.5 : 1)) continue
      const doneOn = past(plusDays(due, -Math.floor(rand() * 9)))
      studentChecks.push({ id: `ck-${studentChecks.length + 1}`, studentId: s.id, kind: c.kind, semester, doneOn, by: patOf.get(s.groupId) ?? admin, note: '' })
    }
  }
  db.studentChecks = studentChecks

  // Attendance stages. The demo PAT's own students get one case at Stage 1; other campuses have every stage.
  const hit = db.students.filter((s) => s.status === 'active' && patOf.get(s.groupId) && stageTrigger(db, s))
  const mine = hit.filter((s) => patOf.get(s.groupId) === demoPat)
  const rest = hit.filter((s) => patOf.get(s.groupId) !== demoPat)
  const step = (stage: StageStep['stage'], startedOn: string, over: Partial<StageStep> = {}): StageStep => ({ stage, startedOn, startedBy: admin, letterSentOn: past(nextWorkingDay(startedOn, cal)), posted: stage === 3, meetingOn: null, agreed: '', ...over })
  const ago = (weeks: number) => plusDays(today, -7 * weeks)
  const open = (i: number, studentId: string, steps: StageStep[], over: Partial<StageCase> = {}): StageCase => ({ id: `st-${i}`, studentId, trigger: stageTrigger(db, db.students.find((s) => s.id === studentId)!) ?? '', steps, recommendation: null, approval: null, closedOn: null, closedReason: '', ...over })
  const cases: StageCase[] = []
  if (mine[1]) cases.push(open(1, mine[1].id, [step(1, plusDays(today, -3))]))
  rest.forEach((s, i) => {
    if (i % 12 === 0) return // left for the "due to start" list
    const kind = i % 20
    const met = i % 2 === 1
    const first = step(1, ago(3), { meetingOn: met ? past(addWorkingDays(ago(3), 4, cal)) : null, agreed: met ? 'Agreed to attend both classes each week and message the PAT before any absence.' : '' })
    const second = step(2, plusTeachingWeeks(ago(3), 2, cal), { meetingOn: met ? past(addWorkingDays(ago(1), 3, cal)) : null, agreed: met ? 'Attend every class for two weeks. PAT to call each Friday. Catch-up work sent by the lecturer.' : '' })
    if (second.startedOn > today) second.startedOn = today
    const n = cases.length + 1
    if (kind < 14) {
      const started = plusDays(today, -(1 + (i % 12)))
      const sent = past(nextWorkingDay(started, cal))
      cases.push(open(n, s.id, [step(1, started, { letterSentOn: i % 12 < 2 ? null : sent, meetingOn: i % 12 > 7 ? past(addWorkingDays(sent, 2, cal)) : null, agreed: i % 12 > 7 ? 'Student will attend from this week. PAT to check on Monday.' : '' })]))
    } else if (kind < 19) cases.push(open(n, s.id, [first, second]))
    else cases.push(open(n, s.id, [{ ...first, startedOn: ago(9), letterSentOn: nextWorkingDay(ago(9), cal), meetingOn: null, agreed: '' }, { ...second, startedOn: ago(6), letterSentOn: nextWorkingDay(ago(6), cal), meetingOn: null, agreed: '' }, step(3, plusDays(today, -(3 + (i % 5))))]))
  })
  // One finished Stage 3 review is waiting for approval.
  const ready = cases.find((c) => c.steps.length === 3 && !referralBlockers(db, c).length)
  if (ready) ready.recommendation = { value: 'withdrawal', reason: 'Attendance has not improved after three letters, and the student did not come to either meeting.', by: admin, on: today }
  db.stageCases = cases

  // Authorised absence: requests waiting for each decision maker, and some already decided.
  const missed = absences(db, db.groups, { from: plusDays(today, -20) }).filter((a) => a.patId).reverse()
  const requests: AbsenceRequest[] = []
  const used = new Set(cases.map((c) => c.studentId))
  const ask = (a: { studentId: string; date: string } | undefined, days: number, over: Partial<AbsenceRequest> = {}) => {
    if (!a) return
    used.add(a.studentId)
    requests.push({ id: `ar-${requests.length + 1}`, studentId: a.studentId, from: a.date, to: plusDays(a.date, days), reason: 'transport', evidence: false, requestedOn: past(plusDays(a.date, 1)), requestedBy: patOf.get(db.students.find((s) => s.id === a.studentId)?.groupId ?? '') ?? admin, decision: null, decidedOn: null, decidedBy: null, note: '', ...over })
  }
  const pickFrom = (own: boolean) => missed.find((a) => (a.patId === demoPat) === own && !used.has(a.studentId) && a.date >= plusDays(today, -9))
  ask(pickFrom(true), 0, { reason: 'interview', evidence: true, requestedOn: today })
  ask(pickFrom(false), 13, { reason: 'illness_evidenced', evidence: true, requestedOn: plusDays(today, -1) })
  ask(pickFrom(false), 11, { reason: 'illness_self', requestedOn: plusDays(today, -1) })
  ask(pickFrom(false), 27, { reason: 'caring', evidence: true, requestedOn: plusDays(today, -1) })
  for (let i = 0; i < 6; i++) ask(pickFrom(false), i % 2, { reason: (['medical', 'religious', 'legal'] as const)[i % 3], evidence: i % 3 !== 1, requestedOn: plusDays(today, -6), decision: i === 4 ? 'declined' : 'approved', decidedOn: plusDays(today, -5), decidedBy: admin, note: i === 4 ? 'No reason that the policy accepts' : '' })
  db.absenceRequests = requests
  for (const r of requests) if (r.decision === 'approved') db.registers = applyApproval(db, r)
  return db
}

/** Recorded risks that staff have already resolved, so the time to resolve can be shown. Only for fresh demo data. */
export function addResolvedRisks(db: DbState): DbState {
  const today = localDate()
  const admin = db.users.find((u) => u.role === 'admin' && u.permissions.includes('attendance'))?.id ?? 'u-admin-1'
  const patOf = new Map(db.groups.map((g) => [g.id, g.patId]))
  const examples: [string, string, string][] = [
    ['vle', 'No log-in for two weeks and no reply to two calls', 'Student logged in and completed the missed activities'],
    ['resit_rwa', 'One resit outstanding', 'Resit submitted'],
    ['misconduct', 'Second case this semester', 'Case closed after the academic integrity workshop'],
  ]
  const resolved = db.students.filter((s) => s.status === 'active').filter((_, i) => i % 29 === 7).map((s, i): DbState['riskFlags'][number] => {
    const [factorId, note, clearedReason] = examples[i % 7 < 4 ? 0 : i % 7 < 6 ? 1 : 2]
    const resolvedOn = plusDays(today, -(1 + (i * 5) % 30))
    const responsible = patOf.get(s.groupId) ?? admin
    return { id: `rr-${i + 1}`, studentId: s.id, factorId, since: plusDays(resolvedOn, -(3 + (i * 7) % 24)), note, recordedBy: admin, clearedAt: resolvedOn, resolvedOn, clearedReason, action: 'Contact the student and agree the next step', responsible, reviewDate: resolvedOn }
  })
  return { ...db, riskFlags: [...db.riskFlags, ...resolved] }
}
