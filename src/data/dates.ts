// Calendar helpers. Dates are plain YYYY-MM-DD strings in the college's local time,
// so a contact made at 23:30 counts on the day it was made.
import type { CollegeCalendar, TempCover, Weekday } from './types'

const pad = (n: number) => String(n).padStart(2, '0')

export const localDate = (d: Date | string = new Date()): string => {
  const x = new Date(d)
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`
}

/** Midday avoids any clock-change problems when moving between days. */
const noon = (date: string) => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}

export function plusDays(date: string, n: number): string {
  const d = noon(date)
  d.setDate(d.getDate() + n)
  return localDate(d)
}

const NAMES: Weekday[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const weekday = (date: string): Weekday => NAMES[noon(date).getDay()]

/** Monday of the week a date falls in. */
export const weekStart = (date: string): string => plusDays(date, -((noon(date).getDay() + 6) % 7))

export const isWorkingDay = (date: string, cal: CollegeCalendar): boolean => {
  const d = noon(date).getDay()
  return d !== 0 && d !== 6 && !cal.bankHolidays.includes(date)
}

export function nextWorkingDay(date: string, cal: CollegeCalendar): string {
  let d = plusDays(date, 1)
  while (!isWorkingDay(d, cal)) d = plusDays(d, 1)
  return d
}

export const isBreak = (date: string, cal: CollegeCalendar): boolean => cal.breaks.some((b) => date >= b.from && date <= b.to)

export const isCoverActive = (c: TempCover, today = localDate()): boolean => !c.endedAt && c.fromDate <= today && today <= c.toDate
