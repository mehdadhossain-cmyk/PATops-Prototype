import { describe, expect, it } from 'vitest'
import { absences, contactList, isOpen, onTimeRate, patContactList, unmarkedRegisters, weeksAbsent } from './absence'
import { coverClashes } from './cover'
import { fullTimeline } from './timeline'
import { localDate, nextWorkingDay, plusDays, weekStart } from './dates'
import { currentTarget, kpiResults } from './kpis'
import { coveredGroups, visibleGroups, visibleStudents } from './logic'
import { latestComments, riskRows, studentFactors } from './risk'
import { buildSeed, migrateToV11 } from './seed'
import { addEbsSeed, DEMO_PAT } from './seedEbs'
import { canSignOff, signOffState } from './sessions'
import { isReferralOverdue, leaveWithoutCover } from './support'
import { tasksFor } from './tasks'
import type { CommLog, DbState, Register, SupportRecord, TempCover } from './types'

const seed = buildSeed()
const pat = seed.users.find((u) => u.name === DEMO_PAT)!
const group = seed.groups.find((g) => g.patId === pat.id)!
const [s1, s2, s3] = seed.students.filter((s) => s.groupId === group.id && s.status === 'active')
// A small, fixed timetable: classes on Mondays and Tuesdays.
const g = { ...group, classDays: ['Mon', 'Tue'] as typeof group.classDays }
const calendar = { bankHolidays: ['2026-12-25', '2026-12-28'], breaks: [{ name: 'Reading week', from: '2026-11-16', to: '2026-11-22' }] }
const reg = (date: string, absent: (string | [string, boolean])[], state: Register['state'] = 'marked'): Register => ({
  id: `r-${date}`, groupId: g.id, date, state, absences: absent.map((a) => (typeof a === 'string' ? { studentId: a, authorised: false } : { studentId: a[0], authorised: a[1] })),
})
const contact = (studentId: string, at: Date, extra: Partial<CommLog> = {}): CommLog => ({
  id: `c-${studentId}-${+at}`, authorId: pat.id, kind: 'individual', studentId, groupIds: [], channels: ['phone'], direction: 'outbound', outcome: 'reached', reason: 'attendance', summary: 'x',
  at: at.toISOString(), loggedAt: at.toISOString(), followUpDate: null, followUpDoneAt: null, voidedAt: null, voidReason: '', ...extra,
})
const make = (registers: Register[], extra: Partial<DbState> = {}): DbState => ({
  ...seed, groups: seed.groups.map((x) => (x.id === g.id ? g : x)), calendar, registers, comms: [], tempCovers: [], attendance: [], riskNotes: [], riskFlags: [], nonSubmissions: [], lsas: [], wellbeingCases: [], ...extra,
})
const local = (date: string, h = 12) => new Date(`${date}T${String(h).padStart(2, '0')}:00:00`)

describe('working days', () => {
  it('skips weekends and bank holidays', () => {
    expect(nextWorkingDay('2026-12-10', calendar)).toBe('2026-12-11')
    expect(nextWorkingDay('2026-12-11', calendar)).toBe('2026-12-14')
    expect(nextWorkingDay('2026-12-24', calendar)).toBe('2026-12-29')
  })
  it('uses Monday as the start of the week', () => {
    expect(weekStart('2026-12-13')).toBe('2026-12-07')
    expect(weekStart('2026-12-07')).toBe('2026-12-07')
    expect(plusDays('2026-10-24', 2)).toBe('2026-10-26')
  })
})

describe('absence contacts', () => {
  const now = local('2026-12-08')
  it('sets the deadline and tells due today from late', () => {
    const db = make([reg('2026-12-07', [s1.id]), reg('2026-12-01', [s2.id]), reg('2026-12-08', [s3.id])])
    const by = Object.fromEntries(absences(db, [g], { now }).map((a) => [a.studentId, a.status]))
    expect(by).toEqual({ [s1.id]: 'due_today', [s2.id]: 'late', [s3.id]: 'due_next' })
  })
  it('ignores authorised absence, cancelled classes and unmarked registers', () => {
    const db = make([reg('2026-12-07', [[s1.id, true]]), reg('2026-12-01', [s2.id], 'no_class'), reg('2026-12-08', [], 'unmarked')])
    expect(absences(db, [g], { now })).toEqual([])
    expect(unmarkedRegisters(db, [g], now).map((r) => r.date)).toEqual(['2026-12-08'])
  })
  it('is completed by saving a contact, and reopened if that entry is voided', () => {
    const registers = [reg('2026-12-07', [s1.id])]
    expect(absences(make(registers, { comms: [contact(s1.id, local('2026-12-08', 9))] }), [g], { now })[0].status).toBe('on_time')
    expect(absences(make(registers, { comms: [contact(s1.id, local('2026-12-08', 9), { voidedAt: 'x' })] }), [g], { now })[0].status).toBe('due_today')
    expect(absences(make(registers, { comms: [contact(s1.id, local('2026-12-06', 9))] }), [g], { now })[0].status).toBe('due_today')
  })
  it('marks a contact after the deadline as late in the on-time report', () => {
    const items = absences(make([reg('2026-12-01', [s1.id, s2.id])], { comms: [contact(s1.id, local('2026-12-02')), contact(s2.id, local('2026-12-04'))] }), [g], { now })
    expect(onTimeRate(items)).toEqual({ total: 2, onTime: 1, percent: 50 })
  })
  it('shows one line per student, most urgent first', () => {
    const list = contactList(absences(make([reg('2026-12-01', [s2.id]), reg('2026-12-07', [s1.id, s2.id])]), [g], { now }))
    expect(list.map((r) => [r.studentId, r.absences.length, r.status])).toEqual([[s2.id, 2, 'late'], [s1.id, 1, 'due_today']])
  })
})

describe('weeks absent in a row', () => {
  const now = local('2026-12-11')
  const weeks = (registers: Register[]) => weeksAbsent(make(registers), s1.id, g.id, now).weeks
  it('counts full weeks back from the latest', () => {
    expect(weeksAbsent(make([reg('2026-12-07', [s1.id]), reg('2026-12-01', [s1.id]), reg('2026-11-24', [])]), s1.id, g.id, now)).toEqual({ weeks: 2, since: '2026-12-01' })
  })
  it('skips weeks with no class or no marked register', () => {
    expect(weeks([reg('2026-12-07', [s1.id]), reg('2026-12-01', [], 'no_class'), reg('2026-11-24', [s1.id]), reg('2026-11-10', [])])).toBe(2)
  })
  it('ends at attendance or an authorised absence', () => {
    expect(weeks([reg('2026-12-07', [s1.id]), reg('2026-12-01', [[s1.id, true]]), reg('2026-11-24', [s1.id])])).toBe(1)
    expect(weeks([reg('2026-12-07', [s1.id]), reg('2026-12-08', [])])).toBe(0)
  })
  it('starts again after a break', () => {
    expect(weeks([reg('2026-12-07', [s1.id]), reg('2026-12-01', [s1.id]), reg('2026-11-24', [s1.id]), reg('2026-11-10', [s1.id])])).toBe(3)
  })
  it('leaves out the current week until its classes are over', () => {
    const db = make([reg('2026-12-07', [s1.id]), reg('2026-12-01', [s1.id])])
    expect(weeksAbsent(db, s1.id, g.id, local('2026-12-07')).weeks).toBe(1)
    expect(weeksAbsent(db, s1.id, g.id, local('2026-12-08')).weeks).toBe(2)
  })
})

describe('risk tracker', () => {
  const now = local('2026-12-11')
  it('adds a student automatically after two weeks absent, even with good attendance', () => {
    const db = make([reg('2026-12-07', [s1.id]), reg('2026-12-01', [s1.id])], { attendance: [{ studentId: s1.id, weekEnding: '2026-12-04', overall: 82 }] })
    const { atRisk } = riskRows(db, pat, now)
    expect(atRisk.map((r) => r.student.id)).toEqual([s1.id])
    expect(atRisk[0].factors).toMatchObject([{ factor: { id: 'weeks_absent' }, since: '2026-12-01' }])
  })
  it('lists recorded factors with their start date and drops cleared or switched-off ones', () => {
    const flag = { id: 'f', studentId: s1.id, factorId: 'vle', since: '2026-12-02', note: 'No log-in', recordedBy: pat.id, clearedAt: null }
    expect(studentFactors(make([], { riskFlags: [flag] }), s1.id, now)).toMatchObject([{ factor: { id: 'vle' }, since: '2026-12-02', flagId: 'f' }])
    expect(riskRows(make([], { riskFlags: [flag] }), pat, now).atRisk).toHaveLength(1)
    expect(riskRows(make([], { riskFlags: [{ ...flag, clearedAt: 'x' }] }), pat, now).atRisk).toHaveLength(0)
    expect(riskRows(make([], { riskFlags: [flag], riskFactors: seed.riskFactors.map((f) => ({ ...f, active: false })) }), pat, now).atRisk).toHaveLength(0)
  })
  it('keeps PAT notes and PAT Admin reviews apart', () => {
    const n = (id: string, authorId: string, at: string) => ({ id, studentId: s1.id, authorId, at, text: id, stage: null })
    const c = latestComments(make([], { riskNotes: [n('p1', pat.id, '2026-12-01'), n('a1', 'u-admin-1', '2026-12-02'), n('p2', pat.id, '2026-12-03')] }), s1.id)
    expect([c.pat?.id, c.admin?.id]).toEqual(['p2', 'a1'])
  })
})

describe('temporary cover', () => {
  const other = seed.users.find((u) => u.role === 'pat' && u.status === 'active' && u.id !== pat.id && u.campusId === pat.campusId)!
  const today = localDate()
  const cover = (from: number, to: number, endedAt: string | null = null): TempCover => ({ id: 'tc', groupId: g.id, coverPatId: other.id, fromDate: plusDays(today, from), toDate: plusDays(today, to), reason: '', createdBy: 'u-lead-3', createdAt: '', endedAt })
  it('gives access only between the dates', () => {
    expect(coveredGroups(make([], { tempCovers: [cover(0, 2)] }), other.id).map((x) => x.id)).toEqual([g.id])
    expect(visibleStudents(make([], { tempCovers: [cover(0, 2)] }), other).some((s) => s.id === s1.id)).toBe(true)
    expect(visibleGroups(make([], { tempCovers: [cover(1, 2)] }), other).some((x) => x.id === g.id)).toBe(false)
    expect(visibleGroups(make([], { tempCovers: [cover(-3, -1)] }), other).some((x) => x.id === g.id)).toBe(false)
    expect(visibleGroups(make([], { tempCovers: [cover(0, 2, 'ended')] }), other).some((x) => x.id === g.id)).toBe(false)
  })
  it('sends absences to the covering PAT while the usual PAT can still see the group', () => {
    const db = make([reg(today, [s1.id])], { tempCovers: [cover(0, 2)] })
    expect(patContactList(db, other).map((r) => r.studentId)).toEqual([s1.id])
    expect(patContactList(db, pat)).toEqual([])
    expect(visibleGroups(db, pat).some((x) => x.id === g.id)).toBe(true)
  })
})

describe('support, KPIs and training sessions', () => {
  it('flags a referral only after its date and while open', () => {
    const r = { type: 'referral', dueDate: '2026-12-10', completedOn: null } as SupportRecord
    expect(isReferralOverdue(r, '2026-12-10')).toBe(false)
    expect(isReferralOverdue(r, '2026-12-11')).toBe(true)
    expect(isReferralOverdue({ ...r, completedOn: '2026-12-12' }, '2026-12-13')).toBe(false)
  })
  it('uses the latest target and keeps the earlier ones', () => {
    const t = (target: number, from: string) => ({ id: from, kpiId: 'attendance' as const, target, from, setBy: 'u', example: true })
    const list = [t(75, '2026-09-01'), t(80, '2026-12-01'), t(85, '2027-01-01')]
    expect(currentTarget(list, 'attendance', '2026-12-10')?.target).toBe(80)
    expect(currentTarget(list, 'attendance', '2026-10-10')?.target).toBe(75)
  })
  it('compares with the period before', () => {
    const now = local('2026-12-15')
    const db = make([reg('2026-12-08', [s1.id]), reg('2026-12-01', [s1.id, s2.id])], {
      kpiTargets: [{ id: 'k', kpiId: 'contacted_on_time', target: 90, from: '2026-01-01', setBy: 'u', example: true }],
      comms: [contact(s1.id, local('2026-12-01', 20)), contact(s1.id, local('2026-12-09'))],
      attendance: [{ studentId: s1.id, weekEnding: '2026-11-27', overall: 70 }, { studentId: s1.id, weekEnding: '2026-12-11', overall: 76 }],
    })
    const by = Object.fromEntries(kpiResults(db, [g], 14, now).map((k) => [k.def.id, k]))
    expect(by.attendance).toMatchObject({ value: 76, previous: 70, change: 6 })
    expect(by.contacted_on_time).toMatchObject({ value: 100, previous: 50, change: 50, target: 90, met: true })
  })
  it('tracks attendance and sign-off', () => {
    const s = { ...seed.trainingSessions[0], invitedIds: ['a', 'b', 'c'], attendedIds: ['a'], signOffDue: '2026-12-10', signOffs: [{ userId: 'c', at: 'x' }] }
    expect(['a', 'b', 'c'].map((u) => signOffState(s, u, '2026-12-10'))).toEqual(['due', 'missed', 'signed'])
    expect(signOffState(s, 'a', '2026-12-11')).toBe('overdue')
    expect(signOffState({ ...s, attendedIds: null, signOffs: [] }, 'a')).toBe('upcoming')
    expect([canSignOff(s, 'a'), canSignOff(s, 'c'), canSignOff(s, 'x')]).toEqual([true, false, false])
  })
})

describe('demo data', () => {
  it('always gives the journey PAT someone to contact', () => {
    expect(patContactList(seed, pat).length).toBeGreaterThan(1)
    expect(tasksFor(seed, pat).some((t) => t.source === 'absence')).toBe(true)
  })
  it('has a Salford PAT on leave with classes to cover', () => {
    expect(leaveWithoutCover(seed, 'c-salford').some((x) => x.leave.id === 'lv-uncovered')).toBe(true)
  })
  it('has a believable share contacted on time', () => {
    const rate = onTimeRate(absences(seed, seed.groups.filter((x) => x.patId), { from: plusDays(localDate(), -28) }))
    expect(rate.percent).toBeGreaterThan(65)
    expect(rate.percent).toBeLessThan(97)
    const open = absences(seed, seed.groups).filter(isOpen)
    expect(open.length).toBeGreaterThan(20)
  })
  it('upgrades saved v10 data', () => {
    const next = addEbsSeed(migrateToV11({ ...seed, version: 10 }))
    expect(next.version).toBe(12)
    expect(next.registers.length).toBeGreaterThan(100)
    expect(next.leaveRequests.filter((r) => r.id === 'lv-uncovered')).toHaveLength(1)
  })
})

describe('cover clashes', () => {
  const d = buildSeed()
  const g = d.groups.find((x) => x.patId && x.classDays.length)!
  it('finds the usual PAT busy with their own class, and stops on a mistyped year', () => {
    const today = localDate()
    expect(coverClashes(d, g.patId!, g, today, plusDays(today, 7)).length).toBeGreaterThan(0)
    expect(coverClashes(d, g.patId!, g, today, '9999-12-31').length).toBeLessThanOrEqual(366)
  })
})

describe('full student record', () => {
  const d = buildSeed()
  it('is newest first and leaves out contacts entered in error', () => {
    const c = d.comms.find((x) => x.studentId && x.kind === 'individual' && !x.voidedAt)!
    const items = fullTimeline(d, c.studentId!)
    expect(items.some((i) => i.id === c.id)).toBe(true)
    expect([...items].sort((a, b) => b.at.localeCompare(a.at)).map((i) => i.id)).toEqual(items.map((i) => i.id))
    const voided = { ...d, comms: d.comms.map((x) => (x.id === c.id ? { ...x, voidedAt: new Date().toISOString() } : x)) }
    expect(fullTimeline(voided, c.studentId!).some((i) => i.id === c.id)).toBe(false)
  })
})
