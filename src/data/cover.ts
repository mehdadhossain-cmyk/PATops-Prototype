// Checks for temporary cover: own classes at the same time, days off and leave.
import type { DbState, Group } from './types'
import { plusDays, weekday } from './dates'
import { leaveOn } from './leave'

const short = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

export function coverClashes(db: DbState, patId: string, group: Group, from: string, to: string): string[] {
  const user = db.users.find((u) => u.id === patId)
  const mine = db.groups.filter((g) => g.patId === patId)
  const out: string[] = []
  // A year is far more than any cover needs, and stops a mistyped date from looping for ever.
  for (let d = from, n = 0; d <= to && n < 366; d = plusDays(d, 1), n++) {
    const wd = weekday(d)
    if (!group.classDays.includes(wd)) continue
    const own = mine.find((g) => g.classDays.includes(wd) && g.startTime < group.endTime && group.startTime < g.endTime)
    if (leaveOn(db, patId, d)) out.push(`on leave ${short(d)}`)
    else if (own) out.push(`teaches ${own.code} at the same time on ${short(d)}`)
    else if (user && !user.workDays.includes(wd)) out.push(`does not work on ${short(d)}`)
  }
  return out
}
