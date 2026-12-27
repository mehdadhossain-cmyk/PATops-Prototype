// Daily absence rules: who was absent, who should contact them, and by when.
// Nothing is ticked off by hand. Saving a contact in the call log completes the absence.
import type { CommLog, DbState, Group, Register, User } from './types'
import { isCoverActive, localDate, nextWorkingDay, plusDays, weekday, weekStart } from './dates'
import { visibleGroups } from './logic'

/** Absences stay on the contact list this long; older ones only count in the reports. */
export const ABSENCE_LIST_DAYS = 14

export type AbsenceStatus = 'late' | 'due_today' | 'due_next' | 'on_time' | 'contacted_late'
export const ABSENCE_STATUS_LABEL: Record<AbsenceStatus, string> = {
  late: 'Late',
  due_today: 'Due today',
  due_next: 'Due next working day',
  on_time: 'Contacted on time',
  contacted_late: 'Contacted late',
}

export interface Absence {
  id: string
  studentId: string
  group: Group
  date: string
  due: string
  status: AbsenceStatus
  /** First contact saved on or after the day of the absence. */
  contact: CommLog | null
  /** The PAT who should make contact: whoever is covering the group today, otherwise the usual PAT. */
  patId: string | null
}

const commCache = new WeakMap<CommLog[], Map<string, CommLog[]>>()

/** Live individual contacts per student, oldest first. */
export function contactsByStudent(comms: CommLog[]): Map<string, CommLog[]> {
  const cached = commCache.get(comms)
  if (cached) return cached
  const m = new Map<string, CommLog[]>()
  for (const c of comms) {
    if (c.voidedAt || c.kind !== 'individual' || !c.studentId) continue
    const list = m.get(c.studentId)
    if (list) list.push(c)
    else m.set(c.studentId, [c])
  }
  for (const list of m.values()) list.sort((a, b) => a.at.localeCompare(b.at))
  commCache.set(comms, m)
  return m
}

export const lastContact = (db: DbState, studentId: string): CommLog | null => contactsByStudent(db.comms).get(studentId)?.at(-1) ?? null

/** Who looks after a group on a date: the covering PAT if there is one, otherwise the usual PAT. */
export function responsiblePat(db: DbState, group: Group, date = localDate()): string | null {
  return db.tempCovers.find((c) => c.groupId === group.id && isCoverActive(c, date))?.coverPatId ?? group.patId
}

/** Every absence that needs a contact, for the given groups. Authorised absence and cancelled classes never count. */
export function absences(db: DbState, groups: Group[], opts: { from?: string; to?: string; now?: Date } = {}): Absence[] {
  const today = localDate(opts.now)
  const to = opts.to ?? today
  const from = opts.from ?? plusDays(today, -ABSENCE_LIST_DAYS)
  const byId = new Map(groups.map((g) => [g.id, g]))
  const contacts = contactsByStudent(db.comms)
  const active = new Set(db.students.filter((s) => s.status === 'active' && byId.has(s.groupId)).map((s) => s.id))
  const pat = new Map(groups.map((g) => [g.id, responsiblePat(db, g, today)]))
  const out: Absence[] = []
  for (const r of db.registers) {
    const group = byId.get(r.groupId)
    if (!group || r.state !== 'marked' || r.date < from || r.date > to) continue
    const due = nextWorkingDay(r.date, db.calendar)
    for (const a of r.absences) {
      if (a.authorised || !active.has(a.studentId)) continue
      const contact = contacts.get(a.studentId)?.find((c) => localDate(c.at) >= r.date) ?? null
      const status: AbsenceStatus = contact
        ? localDate(contact.at) <= due ? 'on_time' : 'contacted_late'
        : due < today ? 'late' : due === today ? 'due_today' : 'due_next'
      out.push({ id: `${r.id}:${a.studentId}`, studentId: a.studentId, group, date: r.date, due, status, contact, patId: pat.get(group.id) ?? null })
    }
  }
  return out
}

export const isOpen = (a: Absence) => a.status === 'late' || a.status === 'due_today' || a.status === 'due_next'

export interface ContactItem {
  studentId: string
  group: Group
  patId: string | null
  /** Open absences, newest first. One contact completes all of them. */
  absences: Absence[]
  /** The most urgent of the open absences. */
  status: AbsenceStatus
  due: string
}

const urgency: AbsenceStatus[] = ['late', 'due_today', 'due_next']

/** One line per student to contact, most urgent first. */
export function contactList(items: Absence[]): ContactItem[] {
  const m = new Map<string, ContactItem>()
  for (const a of items) {
    if (!isOpen(a)) continue
    const row = m.get(a.studentId)
    if (!row) m.set(a.studentId, { studentId: a.studentId, group: a.group, patId: a.patId, absences: [a], status: a.status, due: a.due })
    else {
      row.absences.push(a)
      if (a.due < row.due) Object.assign(row, { due: a.due, status: a.status })
    }
  }
  for (const r of m.values()) r.absences.sort((a, b) => b.date.localeCompare(a.date))
  return [...m.values()].sort((a, b) => urgency.indexOf(a.status) - urgency.indexOf(b.status) || a.due.localeCompare(b.due) || b.absences.length - a.absences.length)
}

/** A PAT's own list: their groups, minus any covered by someone else today, plus any they are covering. */
export function patContactList(db: DbState, pat: User, now = new Date()): ContactItem[] {
  return contactList(absences(db, visibleGroups(db, pat), { now }).filter((a) => a.patId === pat.id))
}

export interface OnTime {
  total: number
  onTime: number
  /** Deadline passed or already contacted; absences still inside their deadline are left out. */
  percent: number | null
}

export function onTimeRate(items: Absence[]): OnTime {
  const judged = items.filter((a) => a.status !== 'due_today' && a.status !== 'due_next')
  const onTime = judged.filter((a) => a.status === 'on_time').length
  return { total: judged.length, onTime, percent: judged.length ? Math.round((onTime / judged.length) * 100) : null }
}

/** Registers nobody has marked yet, for classes that have already been held. Listed apart, never counted as absence. */
export function unmarkedRegisters(db: DbState, groups: Group[], now = new Date()): Register[] {
  const ids = new Set(groups.map((g) => g.id))
  const today = localDate(now)
  return db.registers.filter((r) => r.state === 'unmarked' && ids.has(r.groupId) && r.date <= today).sort((a, b) => b.date.localeCompare(a.date))
}

const registerCache = new WeakMap<Register[], Map<string, Register[]>>()

function registersByGroup(registers: Register[]): Map<string, Register[]> {
  const cached = registerCache.get(registers)
  if (cached) return cached
  const m = new Map<string, Register[]>()
  for (const r of registers) {
    const list = m.get(r.groupId)
    if (list) list.push(r)
    else m.set(r.groupId, [r])
  }
  registerCache.set(registers, m)
  return m
}

export interface AbsenceRun {
  weeks: number
  /** First missed class. */
  since: string
  /** Last class of the second missed week, when the run became a risk. */
  secondWeekOn: string | null
  /** Set when the run is over. */
  ended: { on: string; reason: string } | null
}

/**
 * Runs of weeks in which a student missed every class, latest first.
 * Weeks with no class or no marked register are skipped, a term break restarts the count, and
 * attending or an authorised absence ends it. The current week counts once all its classes are over.
 */
export function absenceRuns(db: DbState, studentId: string, groupId: string, now = new Date(), currentOnly = false): AbsenceRun[] {
  const today = localDate(now)
  const group = db.groups.find((g) => g.id === groupId)
  const weeks = new Map<string, Register[]>()
  for (const r of registersByGroup(db.registers).get(groupId) ?? []) {
    if (r.date > today) continue
    const k = weekStart(r.date)
    weeks.set(k, [...(weeks.get(k) ?? []), r])
  }
  if (!group || weeks.size === 0) return []
  const first = [...weeks.keys()].sort()[0]
  const runs: AbsenceRun[] = []
  // Dates of the missed classes in each week of the run being read, latest week first.
  let missed: string[][] = []
  let ended: AbsenceRun['ended'] = null
  const close = () => {
    if (missed.length) runs.push({ weeks: missed.length, since: missed.at(-1)![0], secondWeekOn: missed.at(-2)?.at(-1) ?? null, ended })
    missed = []
  }
  for (let w = weekStart(today); w >= first; w = plusDays(w, -7)) {
    const pause = db.calendar.breaks.find((b) => w >= b.from && w <= b.to)
    if (pause) {
      close()
      if (currentOnly) return runs
      ended = { on: pause.from, reason: `${pause.name}, the count starts again` }
      continue
    }
    const marked = (weeks.get(w) ?? []).filter((r) => r.state === 'marked').sort((a, b) => a.date.localeCompare(b.date))
    if (marked.length === 0) continue
    const mine = marked.map((r) => ({ date: r.date, absence: r.absences.find((a) => a.studentId === studentId) }))
    const over = mine.find((m) => !m.absence || m.absence.authorised)
    if (over) {
      close()
      if (currentOnly) return runs
      ended = { on: over.date, reason: over.absence ? 'Authorised absence' : 'Attended class' }
      continue
    }
    if (w === weekStart(today) && classDatesLeft(group, today)) continue
    missed.push(mine.map((m) => m.date))
  }
  close()
  return runs
}

/** Consecutive weeks a student missed every class, counting back from the latest week. */
export function weeksAbsent(db: DbState, studentId: string, groupId: string, now = new Date()): { weeks: number; since: string | null } {
  const run = absenceRuns(db, studentId, groupId, now, true)[0]
  return { weeks: run?.weeks ?? 0, since: run?.since ?? null }
}

/** Whether the group still has a class later this week. */
function classDatesLeft(group: Group, today: string): boolean {
  for (let d = plusDays(today, 1); weekStart(d) === weekStart(today); d = plusDays(d, 1)) if (group.classDays.includes(weekday(d))) return true
  return false
}
