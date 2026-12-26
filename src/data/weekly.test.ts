import { describe, expect, it } from 'vitest'
import { localDate, plusDays } from './dates'
import { currentTarget, kpiResults } from './kpis'
import { buildSeed, DB_VERSION } from './seed'
import { DEMO_PAT } from './seedEbs'
import { canDecide, isDecisionOverdue, visibleEscalations } from './support'
import { tasksFor } from './tasks'
import { fullTimeline } from './timeline'
import type { CommLog, DbState, Escalation, KpiTarget, User } from './types'
import { buildReport, canSignWeek, lastFinishedWeek, leadFor, reportTotals, saveFinishedWeeks, signOffDue, signOffRate, signState, visibleReports } from './weekly'

const seed = buildSeed()
const pat = seed.users.find((u) => u.name === DEMO_PAT)!
const campus = pat.campusId!
const lead = leadFor(seed, campus)!
const manager = seed.users.find((u) => u.role === 'manager')!
const admin = seed.users.find((u) => u.role === 'admin' && u.status === 'active')!
const otherLead = seed.users.find((u) => u.role === 'lead' && u.status === 'active' && u.campusId !== campus)!
const group = seed.groups.find((g) => g.patId === pat.id)!
const [s1, s2, s3] = seed.students.filter((s) => s.groupId === group.id && s.status === 'active')
const at = (date: string, h = 12) => new Date(`${date}T${String(h).padStart(2, '0')}:00:00`)
const contact = (studentId: string, when: Date, extra: Partial<CommLog> = {}): CommLog => ({
  id: `c-${studentId}-${+when}`, authorId: pat.id, kind: 'individual', studentId, groupIds: [], channels: ['phone'], direction: 'outbound', outcome: 'reached', reason: 'attendance', summary: 'x',
  at: when.toISOString(), loggedAt: when.toISOString(), followUpDate: null, followUpDoneAt: null, voidedAt: null, voidReason: '', ...extra,
})
// Classes on Monday 30 November and Tuesday 1 December 2026. The week is saved on Monday 7 December.
const WEEK = '2026-11-30'
const saved = at('2026-12-07', 6)
const base: DbState = {
  ...seed, calendar: { bankHolidays: [], breaks: [] }, tempCovers: [], supportRecords: [], escalations: [], weeklyReports: [], comms: [],
  registers: [{ id: 'r1', groupId: group.id, date: WEEK, state: 'marked', absences: [s1, s2, s3].map((s) => ({ studentId: s.id, authorised: false })) }],
}
const mine = (db: DbState) => buildReport(db, campus, WEEK, saved).rows.find((r) => r.patId === pat.id)!
const escalation = (extra: Partial<Escalation> = {}): Escalation => ({
  id: 'e1', studentId: s1.id, reason: 'No reply', escalatedOn: '2026-12-01', recipientId: lead.id, recipientName: '', decisionDue: '2026-12-04', decision: '', decidedAt: null, decidedBy: null, createdBy: pat.id, createdAt: at('2026-12-01').toISOString(), ...extra,
})

describe('saved weekly reports', () => {
  it('counts contacts on time, late and missing', () => {
    const db = { ...base, comms: [contact(s1.id, at('2026-12-01')), contact(s2.id, at('2026-12-03'))] }
    expect(mine(db)).toMatchObject({ absences: 3, onTime: 1, late: 1, notContacted: 1 })
  })
  it('ignores a contact typed in after the week was saved, even if it is dated earlier', () => {
    const db = { ...base, comms: [contact(s1.id, at('2026-12-01'), { loggedAt: at('2026-12-09').toISOString() })] }
    expect(mine(db)).toMatchObject({ onTime: 0, notContacted: 3 })
  })
  it('does not blame a PAT for an absence whose deadline has not passed', () => {
    const db = { ...base, registers: [{ ...base.registers[0], date: '2026-12-04' }] }
    expect(mine(db)).toMatchObject({ absences: 3, inTime: 3, notContacted: 0 })
  })
  it('gives the absences to the PAT who was covering that day', () => {
    const cover = seed.users.find((u) => u.role === 'pat' && u.campusId === campus && u.id !== pat.id && u.status === 'active')!
    const db = { ...base, tempCovers: [{ id: 't', groupId: group.id, coverPatId: cover.id, fromDate: WEEK, toDate: '2026-12-04', reason: '', createdBy: lead.id, createdAt: '', endedAt: null }] }
    const r = buildReport(db, campus, WEEK, saved)
    expect(r.rows.find((x) => x.patId === cover.id)!.absences).toBe(3)
    expect(r.rows.find((x) => x.patId === pat.id)!.absences).toBe(0)
  })
  it('counts late follow-ups, overdue referrals and open escalations', () => {
    const db: DbState = {
      ...base, escalations: [escalation(), escalation({ id: 'e2', decidedAt: at('2026-12-02').toISOString() })],
      comms: [contact(s1.id, at('2026-12-01'), { followUpDate: '2026-12-03' }), contact(s2.id, at('2026-12-01'), { followUpDate: '2026-12-03', followUpDoneAt: at('2026-12-03').toISOString() })],
      supportRecords: [{ id: 'x', studentId: s1.id, type: 'referral', offeredOn: '2026-11-20', received: 'waiting', reason: '', department: 'Registry', personResponsible: '', dueDate: '2026-12-01', completedOn: null, result: '', createdBy: pat.id, createdAt: at('2026-11-20').toISOString() }],
    }
    expect(mine(db)).toMatchObject({ overdueFollowUps: 1, overdueReferrals: 1, openEscalations: 1 })
  })
  it('saves each finished week once and never recalculates it', () => {
    const first = saveFinishedWeeks(base, saved)
    const r = first.weeklyReports.find((x) => x.campusId === campus && x.weekStart === WEEK)!
    expect(reportTotals(r).notContacted).toBe(3)
    const later = saveFinishedWeeks({ ...first, comms: [contact(s1.id, at('2026-12-01'))] }, at('2026-12-10'))
    expect(later.weeklyReports).toBe(first.weeklyReports)
    expect(saveFinishedWeeks(first, at('2026-12-14')).weeklyReports.length).toBeGreaterThan(first.weeklyReports.length)
  })
  it('does not save the week still running or a week with no teaching', () => {
    const db = saveFinishedWeeks({ ...base, calendar: { bankHolidays: [], breaks: [{ name: 'Break', from: '2026-11-23', to: '2026-11-29' }] } }, at('2026-12-06'))
    const weeks = new Set(db.weeklyReports.map((r) => r.weekStart))
    expect(weeks.has(WEEK)).toBe(false)
    expect(weeks.has('2026-11-23')).toBe(false)
    expect(weeks.has('2026-11-16')).toBe(true)
  })
})

describe('lead sign-off', () => {
  const report = buildReport(base, campus, WEEK, saved)
  const sign = (when: string) => ({ ...report, sign: { by: lead.id, at: at(when).toISOString(), comment: '', checks: [] } })
  it('is due on the Tuesday after the week', () => {
    expect(signOffDue(report)).toBe('2026-12-08')
    expect(signState(report, '2026-12-08')).toBe('due')
    expect(signState(report, '2026-12-09')).toBe('overdue')
    expect(signState(sign('2026-12-08'), '2026-12-20')).toBe('signed')
    expect(signState(sign('2026-12-09'), '2026-12-20')).toBe('signed_late')
  })
  it('can only be done by the lead of that campus, once', () => {
    expect(canSignWeek(base, report, lead)).toBe(true)
    for (const u of [otherLead, pat, admin, manager]) expect(canSignWeek(base, report, u)).toBe(false)
    expect(canSignWeek(base, sign('2026-12-08'), lead)).toBe(false)
    const noLead = { ...base, users: base.users.filter((u) => u.id !== lead.id) }
    expect(canSignWeek(noLead, report, manager)).toBe(true)
  })
  it('reminds the lead, then tells the manager and admin when it is late', () => {
    const db = { ...base, weeklyReports: [report] }
    const week = (u: User, d: string) => tasksFor(db, u, at(d)).filter((t) => t.source === 'weekly').length
    expect([week(lead, '2026-12-07'), week(manager, '2026-12-08'), week(pat, '2026-12-09'), week(otherLead, '2026-12-09')]).toEqual([1, 0, 0, 0])
    expect([week(lead, '2026-12-09'), week(manager, '2026-12-09'), week(admin, '2026-12-09')]).toEqual([1, 1, 1])
  })
  it('shows leads only their own campus and PATs nothing', () => {
    expect(visibleReports(seed, lead).every((r) => r.campusId === campus)).toBe(true)
    expect(visibleReports(seed, pat)).toEqual([])
    expect(new Set(visibleReports(seed, manager).map((r) => r.campusId)).size).toBeGreaterThan(1)
  })
  it('counts how often a lead signed on time', () => {
    const db = { ...base, weeklyReports: [sign('2026-12-08'), { ...sign('2026-12-09'), id: 'b', weekStart: '2026-11-23' }, { ...report, id: 'c', weekStart: '2026-12-07' }] }
    expect(signOffRate(db, campus, '2026-12-14')).toEqual({ onTime: 1, total: 2 })
  })
})

describe('escalations', () => {
  it('lets the recipient or a senior role decide, not the PAT who sent it', () => {
    const e = escalation()
    expect([lead, admin, manager].map((u) => canDecide(e, u))).toEqual([true, true, true])
    expect([pat, otherLead].map((u) => canDecide(e, u))).toEqual([false, false])
    expect(canDecide(escalation({ recipientId: null, recipientName: 'Registry' }), pat)).toBe(true)
    expect(canDecide(escalation({ decidedAt: 'x' }), lead)).toBe(false)
  })
  it('reminds the recipient, and the sender once the decision is late', () => {
    const db = { ...base, escalations: [escalation()] }
    const n = (u: User, d: string) => tasksFor(db, u, at(d)).filter((t) => t.source === 'escalation').length
    expect([n(lead, '2026-12-04'), n(pat, '2026-12-04'), n(pat, '2026-12-05')]).toEqual([1, 0, 1])
    expect(isDecisionOverdue(escalation(), '2026-12-04')).toBe(false)
  })
  it('is on the student record with the decision', () => {
    const db = { ...base, escalations: [escalation({ decision: 'Meeting arranged', decidedAt: at('2026-12-02').toISOString(), decidedBy: lead.id })] }
    expect(fullTimeline(db, s1.id).map((t) => t.title)).toEqual(expect.arrayContaining([`Escalated to ${lead.name}`, 'Decision on the escalation']))
    expect(visibleEscalations(db, otherLead)).toEqual([])
  })
})

describe('targets for a lead', () => {
  const t = (id: string, target: number, from: string, campusId?: string): KpiTarget => ({ id, kpiId: 'attendance', target, from, setBy: manager.id, example: false, ...(campusId ? { campusId } : {}) })
  const targets = [t('a', 80, '2026-01-01'), t('b', 70, '2026-06-01', campus), t('c', 85, '2026-07-01')]
  it('uses the lead target for that campus and the general one elsewhere', () => {
    expect(currentTarget(targets, 'attendance', '2026-12-01', campus)?.target).toBe(70)
    expect(currentTarget(targets, 'attendance', '2026-05-01', campus)?.target).toBe(80)
    expect(currentTarget(targets, 'attendance', '2026-12-01', otherLead.campusId)?.target).toBe(85)
    expect(currentTarget(targets, 'attendance', '2026-12-01')?.target).toBe(85)
  })
  it('is applied to the results of one campus but not to all campuses together', () => {
    const db = { ...seed, kpiTargets: targets }
    const one = kpiResults(db, seed.groups.filter((g) => g.campusId === campus), 14).find((r) => r.def.id === 'attendance')!
    const all = kpiResults(db, seed.groups, 14).find((r) => r.def.id === 'attendance')!
    expect([one.target, one.leadTarget, all.target, all.leadTarget]).toEqual([70, true, 85, false])
  })
})

describe('demo data', () => {
  it('has saved weeks, a mix of sign-offs and escalations with and without a decision', () => {
    expect(seed.version).toBe(DB_VERSION)
    const latest = seed.weeklyReports.filter((r) => r.weekStart === lastFinishedWeek())
    if (latest.length) expect(new Set(latest.map((r) => !!r.sign)).size).toBe(2)
    expect(seed.weeklyReports.length).toBeGreaterThanOrEqual(12)
    expect(new Set(seed.escalations.map((e) => !!e.decidedAt)).size).toBe(2)
    for (const r of seed.weeklyReports) if (r.sign) expect(r.sign.checks.length).toBe(r.rows.length)
    expect(seed.weeklyReports.every((r) => localDate(r.savedAt) >= plusDays(r.weekStart, 7) || localDate() === localDate(r.savedAt))).toBe(true)
  })
})
