// Demo escalations, and saved weekly reports with lead sign-offs.
import type { DbState, Escalation, WeeklyReport } from './types'
import { averageAttendance } from './kpis'
import { isBreak, localDate, plusDays } from './dates'
import { DEMO_PAT, type BeforeWeekly } from './seedEbs'
import type { BeforePolicy } from './seedPolicy'
import { buildReport, lastFinishedWeek, leadFor } from './weekly'

/** Campuses whose lead has not signed the latest week yet. */
const WAITING = ['c-salford', 'c-newcastle']

export function addWeeklySeed(before: BeforeWeekly): BeforePolicy {
  const now = new Date()
  const today = localDate(now)
  const at = (date: string, hour: number, minute = 0) => {
    const [y, m, d] = date.split('-').map(Number)
    return new Date(Math.min(new Date(y, m - 1, d, hour, minute).getTime(), now.getTime() - 10 * 60000))
  }
  // The later records are empty here. Version 14 fills them.
  const db: DbState = { ...before, version: 13, escalations: [], weeklyReports: [], stageCases: [], absenceRequests: [], studentChecks: [] }
  const admin = db.users.find((u) => u.role === 'admin' && u.status === 'active')

  // One escalation in each campus for a student with low attendance, at different stages.
  const cases: [number, string, string | null, number][] = [
    [18, 'No reply after three calls and two emails', 'Final attendance meeting arranged with the student', 15],
    [12, 'Attendance has not improved after the action plan', 'Moved to weekly calls and a review in two weeks', 9],
    [9, 'Student says they may leave the course', 'Meeting held. The student will stay and change groups', 6],
    [6, 'Missed the last two support appointments', null, 0],
    [2, 'No contact since the student missed three classes', null, 0],
  ]
  db.campuses.forEach((c, i) => {
    const lead = leadFor(db, c.id)
    const [ago, reason, decision, decidedAgo] = cases[i % cases.length]
    const groups = new Map(db.groups.filter((g) => g.campusId === c.id && g.patId).map((g) => [g.id, g]))
    const s = db.students.filter((x) => x.status === 'active' && groups.has(x.groupId) && db.users.find((u) => u.id === groups.get(x.groupId)!.patId)?.name !== DEMO_PAT)
      .map((x) => ({ x, v: averageAttendance(db, [x.id], today) ?? 100 })).sort((a, b) => a.v - b.v)[3]?.x
    const to = i % 3 === 0 ? admin : lead
    if (!s || !to) return
    const on = plusDays(today, -ago)
    const e: Escalation = {
      id: `es-${i + 1}`, studentId: s.id, reason, escalatedOn: on, recipientId: to.id, recipientName: '', decisionDue: plusDays(on, 5), createdBy: groups.get(s.groupId)!.patId!, createdAt: at(on, 11, 20).toISOString(),
      decision: decision ?? '', decidedAt: decision ? at(plusDays(today, -decidedAgo), 15, 10).toISOString() : null, decidedBy: decision ? to.id : null,
    }
    db.escalations.push(e)
  })

  // Four saved weeks, checked by each lead.
  const last = lastFinishedWeek(today)
  for (let i = 3; i >= 0; i--) {
    const week = plusDays(last, -7 * i)
    if (isBreak(week, db.calendar)) continue
    for (const c of db.campuses) {
      const report = buildReport(db, c.id, week, at(plusDays(week, 7), 6))
      if (!report.rows.length) continue
      const lead = leadFor(db, c.id)
      if (lead && !(i === 0 && WAITING.includes(c.id))) {
        const late = i === 2 && c.id === 'c-sunderland'
        report.sign = {
          by: lead.id, at: at(plusDays(week, late ? 10 : i % 2 ? 8 : 7), 14, 30).toISOString(), comment: late ? 'Signed late because I was on leave on Monday and Tuesday.' : 'Checked the records with each PAT.',
          checks: report.rows.map((r) => ({ patId: r.patId, note: r.notContacted > 3 ? 'Agreed to call these students today' : '' })),
        }
      }
      db.weeklyReports.push(report as WeeklyReport)
    }
  }

  return db
}
