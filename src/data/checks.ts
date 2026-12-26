// First-weeks checks and tutorials. Only finished checks are saved; what is missing is worked out from the intake dates.
import type { CheckKind, DbState, Student, StudentCheck, User } from './types'
import { localDate, plusDays } from './dates'
import { visibleStudents } from './logic'

export const CHECKS: { kind: CheckKind; label: string; days: number; firstOnly: boolean }[] = [
  { kind: 'profiled', label: 'Profiling contact', days: 14, firstOnly: true },
  { kind: 'canvas', label: 'Canvas access', days: 14, firstOnly: true },
  { kind: 'details', label: 'Contact details', days: 21, firstOnly: true },
  { kind: 'tutorial_1', label: 'Tutorial 1, start of semester', days: 21, firstOnly: false },
  { kind: 'tutorial_2', label: 'Tutorial 2, middle', days: 56, firstOnly: false },
  { kind: 'tutorial_3', label: 'Tutorial 3, before assessments', days: 84, firstOnly: false },
]
export const CHECK_LABEL = Object.fromEntries(CHECKS.map((c) => [c.kind, c.label])) as Record<CheckKind, string>
export const TUTORIALS: CheckKind[] = ['tutorial_1', 'tutorial_2', 'tutorial_3']

/** Demo semesters run for 26 weeks from the intake's start date. */
const SEMESTER_DAYS = 182

export function semesterOf(intakeStart: string, date = localDate()): string | null {
  if (date < intakeStart) return null
  let start = intakeStart
  while (plusDays(start, SEMESTER_DAYS) <= date) start = plusDays(start, SEMESTER_DAYS)
  return start
}

export interface CheckState {
  studentId: string
  kind: CheckKind
  semester: string
  due: string
  done: StudentCheck | null
}

const key = (studentId: string, semester: string, kind: CheckKind) => `${studentId}:${semester}:${kind}`
const cache = new WeakMap<StudentCheck[], Map<string, StudentCheck>>()
function index(list: StudentCheck[]): Map<string, StudentCheck> {
  let m = cache.get(list)
  if (!m) cache.set(list, (m = new Map(list.map((c) => [key(c.studentId, c.semester, c.kind), c]))))
  return m
}

/** Every check that belongs to the current semester, whether done, due or still to come. */
export function checksFor(db: Pick<DbState, 'groups' | 'intakes' | 'studentChecks'>, students: Student[], today = localDate()): CheckState[] {
  const intake = new Map(db.intakes.map((i) => [i.id, i.startDate]))
  const start = new Map(db.groups.map((g) => [g.id, intake.get(g.intakeId) ?? '']))
  const done = index(db.studentChecks)
  const out: CheckState[] = []
  for (const s of students) {
    const from = start.get(s.groupId)
    const semester = from ? semesterOf(from, today) : null
    if (!semester || s.status !== 'active') continue
    for (const c of CHECKS) {
      if (c.firstOnly && semester !== from) continue
      out.push({ studentId: s.id, kind: c.kind, semester, due: plusDays(semester, c.days), done: done.get(key(s.id, semester, c.kind)) ?? null })
    }
  }
  return out
}

export const isMissed = (c: CheckState, today = localDate()) => !c.done && c.due < today

export const visibleChecks = (db: DbState, viewer: User, today = localDate()): CheckState[] => checksFor(db, visibleStudents(db, viewer), today)
