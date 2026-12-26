import { describe, expect, it } from 'vitest'
import { checksFor, isMissed, semesterOf } from './checks'
import { addWorkingDays, localDate, plusDays, plusTeachingWeeks, workingDaysBetween } from './dates'
import { currentTarget, KPIS, kpiResults } from './kpis'
import { riskRows, studentFactors } from './risk'
import { buildSeed } from './seed'
import { addPolicySeed, HIGH_RISK_FACTORS } from './seedPolicy'
import { applyApproval, canApproveReferral, canDecideAbsence, canDoStep, deciderFor, evidenceNeeded, moveUpBlocker, nextStep, noReplies, readyForStage1, referralBlockers, stageTrigger } from './stages'
import { tasksFor } from './tasks'
import { fullTimeline } from './timeline'
import type { AbsenceRequest, CommLog, DbState, StageCase, StageStep } from './types'

const seed = buildSeed()
const pat = seed.users.find((u) => u.role === 'pat' && u.status === 'active' && seed.groups.some((g) => g.patId === u.id && seed.students.some((s) => s.groupId === g.id && s.status === 'active')))!
const group = seed.groups.find((g) => g.patId === pat.id && seed.students.some((s) => s.groupId === g.id && s.status === 'active'))!
const s1 = seed.students.find((s) => s.groupId === group.id && s.status === 'active')!
const manager = seed.users.find((u) => u.role === 'manager')!
const admin = seed.users.find((u) => u.role === 'admin' && u.permissions.includes('attendance'))!
const lead = seed.users.find((u) => u.role === 'lead' && u.campusId === group.campusId)!
const calendar = { ...seed.calendar, bankHolidays: [], breaks: [] }
const now = new Date(2026, 10, 18, 12)
const empty: DbState = { ...seed, calendar, attendance: [], registers: [], comms: [], riskNotes: [], riskFlags: [], nonSubmissions: [], lsas: [], stageCases: [], absenceRequests: [], studentChecks: [], supportRecords: [], retentionResults: [] }
const att = (overall: number) => [{ studentId: s1.id, weekEnding: '2026-11-13', overall }]
const flag = (factorId: string) => ({ id: `f-${factorId}`, studentId: s1.id, factorId, since: '2026-11-10', note: 'Private words', recordedBy: manager.id, clearedAt: null, action: 'Call', reviewDate: '2026-11-17', responsible: pat.id })
const comm = (at: string, extra: Partial<CommLog> = {}): CommLog => ({ id: `c-${at}`, authorId: pat.id, kind: 'individual', studentId: s1.id, groupIds: [], channels: ['phone'], direction: 'outbound', outcome: 'no_answer', reason: 'attendance', summary: '', at, loggedAt: at, followUpDate: null, followUpDoneAt: null, voidedAt: null, voidReason: '', ...extra } as CommLog)

describe('the 13 high-risk factors', () => {
  it('are numbered 1 to 13, with 10 to 12 confidential', () => {
    expect(HIGH_RISK_FACTORS.map((f) => f.no)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])
    expect(HIGH_RISK_FACTORS.filter((f) => f.confidential).map((f) => f.no)).toEqual([10, 11, 12])
    expect(seed.riskFactors.slice(0, 13).map((f) => f.no)).toEqual(HIGH_RISK_FACTORS.map((f) => f.no))
  })
  it('counts attendance of exactly 65%', () => {
    expect(studentFactors({ ...empty, attendance: att(65) }, s1.id, now).map((f) => f.factor.no)).toEqual([1])
    expect(studentFactors({ ...empty, attendance: att(65.1) }, s1.id, now)).toEqual([])
  })
  it('adds a missed assessment, and a second one in the same period, unless resolved', () => {
    const [p] = seed.submissionPeriods
    const ns = (id: string, status = 'not_contacted') => ({ ...seed.nonSubmissions[0], id, studentId: s1.id, periodId: p.id, status }) as DbState['nonSubmissions'][number]
    const one = { ...empty, nonSubmissions: [ns('a')] }
    expect(studentFactors(one, s1.id, now).map((f) => f.factor.no)).toEqual([4])
    expect(riskRows(one, pat, now).atRisk.map((r) => r.student.id)).toEqual([s1.id])
    expect(studentFactors({ ...empty, nonSubmissions: [ns('a'), ns('b')] }, s1.id, now).map((f) => f.factor.no)).toEqual([4, 5])
    expect(studentFactors({ ...empty, nonSubmissions: [ns('a', 'extension')] }, s1.id, now)).toEqual([])
  })
  it('shows a confidential factor only as a concern unless the viewer may see it', () => {
    const db = { ...empty, riskFlags: [flag('wellbeing'), flag('vle')] }
    const seen = studentFactors(db, s1.id, now, pat)
    expect(seen.map((f) => f.factor.label)).toEqual(['No online activity and no reply', 'Confidential concern'])
    expect(JSON.stringify(seen[1])).not.toContain('Private words')
    expect(studentFactors(db, s1.id, now, lead).at(-1)!.factor.id).toBe('confidential')
    expect(studentFactors(db, s1.id, now, manager).map((f) => f.factor.no)).toEqual([3, 12])
    const wb = { ...empty, riskFlags: [flag('wellbeing')] }
    expect(JSON.stringify(fullTimeline(wb, s1.id, pat))).not.toMatch(/Private words|safeguarding/)
    expect(JSON.stringify(fullTimeline(wb, s1.id, manager))).toContain('Private words')
    expect(JSON.stringify(tasksFor(wb, pat, now))).not.toMatch(/Private words|safeguarding/i)
  })
})

const step = (stage: StageStep['stage'], startedOn: string, over: Partial<StageStep> = {}): StageStep => ({ stage, startedOn, startedBy: admin.id, letterSentOn: null, posted: false, meetingOn: null, agreed: '', ...over })
const stageCase = (steps: StageStep[], over: Partial<StageCase> = {}): StageCase => ({ id: 'st', studentId: s1.id, trigger: 'x', steps, recommendation: null, approval: null, closedOn: null, closedReason: '', ...over })

describe('attendance stages', () => {
  it('lists a student who meets a trigger and has no open case', () => {
    const db = { ...empty, attendance: att(60) }
    expect(stageTrigger(db, s1, now)).toBe('Attendance 60%')
    expect(readyForStage1(db, admin, now).map((r) => r.student.id)).toEqual([s1.id])
    expect(readyForStage1({ ...db, stageCases: [stageCase([step(1, '2026-11-16')])] }, admin, now)).toEqual([])
  })
  it('asks for the letter in 1 working day, then a meeting in 5', () => {
    expect(nextStep(empty, stageCase([step(1, '2026-11-13')]))).toMatchObject({ action: 'send_letter', due: '2026-11-16' })
    const recent = localDate()
    const n = nextStep(empty, stageCase([step(1, recent, { letterSentOn: recent })]))
    expect(n).toMatchObject({ action: 'record_meeting', due: addWorkingDays(recent, 5, calendar) })
  })
  it('moves up only after the letter and two teaching weeks', () => {
    const sent = stageCase([step(1, '2026-11-02', { letterSentOn: '2026-11-03' })])
    expect(moveUpBlocker(empty, stageCase([step(1, '2026-11-02')]), '2026-11-20')).toMatch(/letter/)
    expect(moveUpBlocker(empty, sent, '2026-11-15')).toMatch(/Two teaching weeks/)
    expect(moveUpBlocker(empty, sent, '2026-11-16')).toBeNull()
    expect(plusTeachingWeeks('2026-12-14', 2, { ...calendar, breaks: [{ from: '2026-12-21', to: '2027-01-03', name: 'Break' }] })).toBe('2027-01-11')
  })
  it('allows a withdrawal referral only with three letters and three attempts', () => {
    const steps = [step(1, '2026-10-05', { letterSentOn: '2026-10-06' }), step(2, '2026-10-19', { letterSentOn: '2026-10-20' }), step(3, '2026-11-02', { letterSentOn: '2026-11-03' })]
    expect(referralBlockers(empty, stageCase(steps))).toEqual(['The Stage 3 letter has not been posted', '0 of 3 contact attempts are recorded'])
    const comms = ['2026-10-07', '2026-10-21', '2026-11-04'].map((d) => comm(`${d}T10:00:00.000Z`))
    expect(referralBlockers({ ...empty, comms }, stageCase([...steps.slice(0, 2), { ...steps[2], posted: true }]))).toEqual([])
  })
  it('lets the PAT hold the first meeting, the team do the rest, and the manager approve', () => {
    const today = localDate()
    const meet = stageCase([step(1, today, { letterSentOn: today })])
    const letter = stageCase([step(1, today)])
    const approve = stageCase([step(3, today, { letterSentOn: today })], { recommendation: { value: 'withdrawal', reason: 'x', by: admin.id, on: today } })
    expect([meet, letter, approve].map((c) => canDoStep(empty, c, pat))).toEqual([true, false, false])
    expect([meet, letter, approve].map((c) => canDoStep(empty, c, admin))).toEqual([true, true, false])
    expect(canDoStep(empty, approve, manager)).toBe(true)
    expect(canApproveReferral(lead)).toBe(false)
  })
  it('calls a student not responding only after three attempts over five working days', () => {
    const tries = ['2026-11-09', '2026-11-11', '2026-11-13'].map((d) => comm(`${d}T10:00:00.000Z`))
    const ids = new Set([s1.id])
    expect(noReplies({ ...empty, comms: tries }, ids, '2026-11-01', '2026-11-12')[0]).toMatchObject({ attempts: 3, methods: 1, notResponding: false })
    expect(noReplies({ ...empty, comms: tries }, ids, '2026-11-01', '2026-11-13')[0].notResponding).toBe(true)
    expect(noReplies({ ...empty, comms: tries.slice(0, 2) }, ids, '2026-11-01', '2026-11-20')[0].notResponding).toBe(false)
    expect(noReplies({ ...empty, comms: [...tries, comm('2026-11-16T10:00:00.000Z', { outcome: 'reached' })] }, ids, '2026-11-01', '2026-11-20')).toEqual([])
  })
})

describe('authorised absence', () => {
  const req = (from: string, to: string, over: Partial<AbsenceRequest> = {}): AbsenceRequest => ({ id: `r-${from}`, studentId: s1.id, from, to, reason: 'illness_self', evidence: false, requestedOn: from, requestedBy: pat.id, decision: null, decidedOn: null, decidedBy: null, note: '', ...over })
  it('goes to the PAT up to 5 teaching days, the Team Lead above that, and the Head above 3 weeks in a year', () => {
    expect(workingDaysBetween('2026-11-09', '2026-11-13', calendar)).toBe(5)
    expect(deciderFor(empty, req('2026-11-09', '2026-11-13'))).toBe('pat')
    expect(deciderFor(empty, req('2026-11-09', '2026-11-16'))).toBe('team')
    const used = req('2026-10-05', '2026-10-23', { decision: 'approved' })
    expect(deciderFor({ ...empty, absenceRequests: [used] }, req('2026-11-09', '2026-11-09'))).toBe('head')
    expect(deciderFor({ ...empty, absenceRequests: [{ ...used, decision: 'declined' }] }, req('2026-11-09', '2026-11-09'))).toBe('pat')
    expect(deciderFor({ ...empty, absenceRequests: [{ ...used, from: '2026-05-04', to: '2026-05-22' }] }, req('2026-11-09', '2026-11-09'))).toBe('pat')
  })
  it('limits each decision to the right role', () => {
    const [short, long] = [req('2026-11-09', '2026-11-09'), req('2026-11-09', '2026-11-20')]
    expect([pat, admin, manager].map((u) => canDecideAbsence(empty, short, u))).toEqual([true, true, true])
    expect([pat, admin, manager].map((u) => canDecideAbsence(empty, long, u))).toEqual([false, true, true])
    expect(canDecideAbsence(empty, req('2026-11-09', '2026-12-11'), admin)).toBe(false)
    expect(canDecideAbsence(empty, { ...short, decision: 'approved' }, pat)).toBe(false)
  })
  it('needs evidence above 7 days in a row or 10 self-certified days in a semester', () => {
    expect(evidenceNeeded(empty, req('2026-11-09', '2026-11-15'))).toBe(false)
    expect(evidenceNeeded(empty, req('2026-11-09', '2026-11-16'))).toBe(true)
    const before = [req('2026-10-05', '2026-10-09', { decision: 'approved' }), req('2026-10-19', '2026-10-23', { decision: 'approved' })]
    expect(evidenceNeeded({ ...empty, absenceRequests: before }, req('2026-11-09', '2026-11-09'))).toBe(true)
  })
  it('marks the classes in the dates as authorised once approved', () => {
    const reg = (date: string) => ({ ...seed.registers[0], id: date, groupId: group.id, date, state: 'marked' as const, absences: [{ studentId: s1.id, authorised: false }] }) as DbState['registers'][number]
    const out = applyApproval({ ...empty, registers: [reg('2026-11-06'), reg('2026-11-09')] }, req('2026-11-09', '2026-11-10'))
    expect(out.map((r) => r.absences[0].authorised)).toEqual([false, true])
  })
})

describe('checks and tutorials', () => {
  const db = { ...empty, groups: [{ ...group, intakeId: 'i' }], intakes: [{ ...seed.intakes[0], id: 'i', startDate: '2026-09-21' }] }
  it('adds the first-weeks checks once and three tutorials every semester', () => {
    expect(semesterOf('2026-09-21', '2026-09-20')).toBeNull()
    expect(checksFor(db, [s1], '2026-11-01').map((c) => c.kind)).toHaveLength(6)
    expect(checksFor(db, [s1], '2027-05-01').map((c) => c.kind)).toEqual(['tutorial_1', 'tutorial_2', 'tutorial_3'])
  })
  it('is late after the due date until it is recorded', () => {
    const profiled = (d: DbState) => checksFor(d, [s1], '2026-10-06').find((c) => c.kind === 'profiled')!
    expect(profiled(db).due).toBe('2026-10-05')
    expect(isMissed(profiled(db), '2026-10-05')).toBe(false)
    expect(isMissed(profiled(db), '2026-10-06')).toBe(true)
    const done = { ...db, studentChecks: [{ id: 'k', studentId: s1.id, kind: 'profiled' as const, semester: '2026-09-21', doneOn: '2026-10-01', by: pat.id, note: '' }] }
    expect(isMissed(profiled(done), '2026-10-06')).toBe(false)
  })
})

describe('KPIs', () => {
  it('use the official targets, never as examples, and never grades or submissions rates', () => {
    for (const k of KPIS) expect(currentTarget(seed.kpiTargets, k.id), k.id).toMatchObject({ example: false })
    expect(currentTarget(seed.kpiTargets, 'continuation')?.target).toBe(93)
    expect(currentTarget(seed.kpiTargets, 'attendance')?.target).toBe(65)
    expect(currentTarget(seed.kpiTargets, 'contacted_on_time')?.target).toBe(100)
    expect(KPIS.map((k) => k.label).join()).not.toMatch(/grade|pass rate|submission rate/i)
  })
  it('count continuation from everyone who enrolled', () => {
    const students = seed.students.filter((s) => s.groupId === group.id).map((s, i) => ({ ...s, status: i === 0 ? ('withdrawn' as const) : ('active' as const) }))
    const r = kpiResults({ ...empty, students }, [group], 14).find((x) => x.def.id === 'continuation')!
    expect(r.value).toBeCloseTo(((students.length - 1) / students.length) * 100, 0)
  })
  it('count a referral as on time within one working day of the need', () => {
    const today = localDate()
    const rec = (id: string, needFoundOn: string) => ({ ...seed.supportRecords.find((x) => x.type === 'referral')!, id, studentId: s1.id, offeredOn: today, needFoundOn })
    const r = kpiResults({ ...empty, supportRecords: [rec('a', today), rec('b', plusDays(today, -10))] }, [group], 14).find((x) => x.def.id === 'referrals_on_time')!
    expect(r.value).toBe(50)
  })
})

describe('upgrade from version 13', () => {
  it('keeps targets, factors and switched-off factors that the user set', () => {
    const mine = { ...seed.kpiTargets[0], id: 'mine', kpiId: 'contacted_on_time' as const, target: 95, from: localDate(), example: false }
    const old = {
      ...seed, version: 13,
      kpiTargets: [{ ...mine, id: 'ex', example: true, target: 85 }, mine],
      riskFactors: [{ id: 'vle', label: 'Old', description: '', source: 'recorded' as const, active: false }, { id: 'missed_submissions', label: 'Old', description: '', source: 'automatic' as const, active: true }, { id: 'rfx-1', label: 'Mine', description: '', source: 'recorded' as const, active: true }],
    }
    const next = addPolicySeed(old)
    expect(next.version).toBe(14)
    expect(currentTarget(next.kpiTargets, 'contacted_on_time')?.target).toBe(95)
    expect(next.kpiTargets.some((t) => t.example)).toBe(false)
    expect(next.riskFactors).toHaveLength(14)
    expect(next.riskFactors.find((f) => f.id === 'vle')).toMatchObject({ no: 3, active: false })
    expect(next.riskFactors.at(-1)!.label).toBe('Mine')
    expect(next.students).toBe(old.students)
  })
})
