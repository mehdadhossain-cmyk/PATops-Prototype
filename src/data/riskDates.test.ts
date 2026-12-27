import { describe, expect, it } from 'vitest'
import { absenceRuns } from './absence'
import { riskRows } from './risk'
import { averageDays, matchesDates, NO_DATES, resolveTimes, riskDates, studentRiskDates } from './riskDates'
import { buildSeed } from './seed'
import type { DbState, FollowUpStatus, NonSubmission, Register } from './types'

const seed = buildSeed()
const manager = seed.users.find((u) => u.role === 'manager')!
const g = seed.groups.find((x) => x.patId && seed.students.some((s) => s.groupId === x.id && s.status === 'active'))!
const pat = seed.users.find((u) => u.id === g.patId)!
const s1 = seed.students.find((s) => s.groupId === g.id && s.status === 'active')!
const now = new Date(2026, 10, 27, 12)
const empty: DbState = { ...seed, calendar: { bankHolidays: [], breaks: [] }, attendance: [], registers: [], comms: [], riskNotes: [], riskFlags: [], nonSubmissions: [], submissionPeriods: [], lsas: [], lsaUpdates: [] }
const att = (...points: [string, number][]) => points.map(([weekEnding, overall]) => ({ studentId: s1.id, weekEnding, overall }))
const reg = (date: string, absent: boolean, authorised = false): Register => ({ ...seed.registers[0], id: date, groupId: g.id, date, state: 'marked', absences: absent ? [{ ...seed.registers.flatMap((r) => r.absences)[0], studentId: s1.id, authorised }] : [] })
const of = (db: Partial<DbState>, viewer = manager) => studentRiskDates({ ...empty, ...db }, s1, viewer, now).map((r) => [r.factor.id, r.identifiedOn, r.resolvedOn, r.daysOpen])

describe('risk identification and resolution dates', () => {
  it('takes attendance risks from the weekly figures', () => {
    const attendance = att(['2026-10-30', 70], ['2026-11-06', 65], ['2026-11-13', 60], ['2026-11-20', 66])
    expect(of({ attendance })).toEqual([['attendance', '2026-11-06', '2026-11-20', 14]])
    expect(of({ attendance: [...attendance, ...att(['2026-11-27', 64])] })).toEqual([['attendance', '2026-11-27', null, 0], ['attendance', '2026-11-06', '2026-11-20', 14]])
  })
  it('identifies weeks absent on the last class of the second week, and resolves it on the class attended', () => {
    const missed = [reg('2026-11-02', true), reg('2026-11-03', true), reg('2026-11-09', true), reg('2026-11-10', true)]
    expect(of({ registers: [...missed, reg('2026-11-16', true), reg('2026-11-17', false)] })).toEqual([['weeks_absent', '2026-11-10', '2026-11-17', 7]])
    expect(of({ registers: missed })).toEqual([['weeks_absent', '2026-11-10', null, 17]])
    expect(of({ registers: [reg('2026-11-02', true), reg('2026-11-09', false)] })).toEqual([])
  })
  it('ends weeks absent at a break or an authorised absence', () => {
    const registers = [reg('2026-11-02', true), reg('2026-11-09', true), reg('2026-11-23', true)]
    const calendar = { bankHolidays: [], breaks: [{ name: 'Reading week', from: '2026-11-16', to: '2026-11-22' }] }
    expect(of({ registers, calendar })).toEqual([['weeks_absent', '2026-11-09', '2026-11-16', 7]])
    expect(absenceRuns({ ...empty, registers: [reg('2026-11-02', true), reg('2026-11-09', true), reg('2026-11-16', true, true)] }, s1.id, g.id, now)[0].ended).toEqual({ on: '2026-11-16', reason: 'Authorised absence' })
  })
  it('follows each missed assessment from the deadline', () => {
    const period = { ...seed.submissionPeriods[0], id: 'p', deadline: '2026-11-02' }
    const ns = (id: string, status: FollowUpStatus, on: string): NonSubmission => ({ ...seed.nonSubmissions[0], id, periodId: 'p', studentId: s1.id, status, updatedAt: new Date(`${on}T12:00:00`).toISOString() })
    const at = (...nonSubmissions: NonSubmission[]) => of({ submissionPeriods: [period], nonSubmissions })
    expect(at(ns('a', 'submitted_late', '2026-11-06'), ns('b', 'contacted', '2026-11-06'))).toEqual([
      ['not_submitted', '2026-11-02', null, 25], ['not_submitted', '2026-11-02', '2026-11-06', 4], ['several_outstanding', '2026-11-02', '2026-11-06', 4],
    ])
    expect(at(ns('a', 'submitted_late', '2026-11-06'), ns('b', 'submitted_late', '2026-11-12')).at(-1)).toEqual(['several_outstanding', '2026-11-02', '2026-11-06', 4])
    expect(at(ns('a', 'extension', '2026-10-30'))).toEqual([])
  })
  it('uses the resolution date that staff enter, and hides confidential risks', () => {
    const flag = (factorId: string) => ({ id: factorId, studentId: s1.id, factorId, since: '2026-11-02', note: 'x', recordedBy: manager.id, clearedAt: '2026-11-20T10:00:00.000Z', resolvedOn: '2026-11-18', clearedReason: 'Done' })
    const riskFlags = [flag('vle'), flag('wellbeing')]
    expect(of({ riskFlags })).toEqual([['vle', '2026-11-02', '2026-11-18', 16], ['wellbeing', '2026-11-02', '2026-11-18', 16]])
    expect(of({ riskFlags }, pat).map((r) => r[0])).toEqual(['vle'])
    expect(of({ riskFlags: riskFlags.map((f) => ({ ...f, clearedAt: null })) }, pat).map((r) => r[0])).toEqual(['vle'])
  })
})

describe('risk date filters and report', () => {
  const rows = studentRiskDates({ ...empty, attendance: att(['2026-11-06', 60], ['2026-11-13', 70], ['2026-11-20', 60]), riskFlags: [{ id: 'f', studentId: s1.id, factorId: 'attendance', since: '2026-11-02', note: '', recordedBy: 'x', clearedAt: 'x', resolvedOn: '2026-11-10' }] }, s1, manager, now)
  const count = (f: Partial<typeof NO_DATES>) => rows.filter((r) => matchesDates(r, { ...NO_DATES, ...f })).length
  it('filters by status and by either date, both ends included', () => {
    expect([count({}), count({ status: 'open' }), count({ status: 'resolved' })]).toEqual([3, 1, 2])
    expect(count({ identifiedFrom: '2026-11-06', identifiedTo: '2026-11-20' })).toBe(2)
    expect(count({ resolvedFrom: '2026-11-13' })).toBe(1)
    expect(count({ resolvedTo: '2026-11-13' })).toBe(2)
  })
  it('averages resolved risks only', () => {
    expect(averageDays(rows)).toBe(7.5)
    expect(resolveTimes(rows)).toMatchObject([{ open: 1, longestOpen: 7, resolved: 2, averageDays: 7.5, longestDays: 8 }])
    expect(averageDays(rows.filter((r) => !r.resolvedOn))).toBeNull()
  })
})

describe('demo data', () => {
  it('lists the same open risks as the at-risk list, and has resolved ones', () => {
    const rows = riskDates(seed, manager)
    const listed = riskRows(seed, manager).atRisk.flatMap((r) => r.factors.filter((f) => f.identifiedOn))
    expect(rows.filter((r) => !r.resolvedOn)).toHaveLength(listed.length)
    expect(rows.filter((r) => r.resolvedOn).length).toBeGreaterThan(20)
    expect(rows.every((r) => r.daysOpen >= 0 && (!r.resolvedOn || r.resolvedOn >= r.identifiedOn))).toBe(true)
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length)
  })
})
