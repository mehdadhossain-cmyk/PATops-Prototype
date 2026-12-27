import { Link, useParams } from 'react-router-dom'
import { StudentRecord } from '../components/Timeline'
import { Button, Empty } from '../components/ui'
import { campusName, courseName, fmtDate, fmtDateTime, intakeLabel, studentName, userName, visibleStudents } from '../data/logic'
import { studentFactors } from '../data/risk'
import { studentRiskDates } from '../data/riskDates'
import { daysLabel } from '../components/RiskDates'
import { fullTimeline, studentSnapshot, TIMELINE_LABEL } from '../data/timeline'
import { downloadExcel } from '../lib/excel'
import { useDb } from '../store/db'

/** One student's full record on a page that prints cleanly or saves as a PDF. */
export function StudentReportPage() {
  const { id } = useParams()
  const { db, me } = useDb()
  if (!me) return null
  const s = visibleStudents(db, me).find((x) => x.id === id)
  if (!s) return <Empty>Student not found or not visible to you.</Empty>
  const g = db.groups.find((x) => x.id === s.groupId)
  const snap = studentSnapshot(db, s.id, me)
  const factors = studentFactors(db, s.id, undefined, me)
  const resolved = studentRiskDates(db, s, me).filter((r) => r.resolvedOn)
  const details: [string, string][] = [
    ['EBS person code', s.ebsPersonCode], ['Uni student ID', s.uniStudentId], ['Phone', s.phone], ['Uni email', s.uniEmail], ['Personal email', s.personalEmail],
    ['Course', g ? courseName(db, g.courseId) : ''], ['Intake', g ? `${intakeLabel(db, g.intakeId)}, ${snap.entry.toLowerCase()}` : ''], ['Campus', g ? campusName(db, g.campusId) : ''], ['Group', g?.code ?? ''], ['PAT', g?.patId ? userName(db, g.patId) : 'No PAT'],
    ['Overall attendance', snap.attendance === null ? 'No data' : `${snap.attendance}%`], ['Weeks absent in a row', String(snap.weeksAbsent)], ['Risk', snap.risk.label], ['Attendance stage', snap.attendanceStage], ['Missed submissions', String(snap.missedSubmissions)],
    ['LSA', snap.lsa], ['Wellbeing', snap.wellbeing], ['Student Finance', snap.finance], ['Retention result', snap.result],
  ]
  const exportExcel = () => downloadExcel(`student-record-${s.ebsPersonCode}.xlsx`, [
    { name: 'Student', columns: ['Detail', 'Value'], rows: [['Name', studentName(s)], ...details] },
    { name: 'Risk factors', columns: ['Risk factor', 'Identified on', 'Resolved on', 'Days open', 'Detail', 'How it was resolved'], rows: [...factors.map((f) => [f.factor.label, f.identifiedOn, '', f.daysOpen, f.detail, '']), ...resolved.map((r) => [r.factor.label, r.identifiedOn, r.resolvedOn, r.daysOpen, r.detail, r.reason])] },
    { name: 'Record', columns: ['Date', 'Type', 'What happened', 'Detail', 'Recorded by'], rows: fullTimeline(db, s.id, me).map((i) => [i.at.length > 10 ? fmtDateTime(i.at) : fmtDate(i.at), TIMELINE_LABEL[i.kind], i.title, i.detail, i.by ? userName(db, i.by) : '']) },
  ])
  return (
    <div className="mx-auto max-w-4xl rounded-xl border border-slate-200 bg-white p-8 print:border-0 print:p-0">
      <div className="mb-6 flex items-center justify-between gap-3 print:hidden">
        <Link to={`/students/${s.id}`} className="text-sm text-brand-600 hover:underline">Back to {studentName(s)}</Link>
        <div className="flex gap-2" data-tour="report-actions"><Button variant="secondary" onClick={exportExcel}>Export to Excel</Button><Button onClick={() => window.print()}>Print or save as PDF</Button></div>
      </div>
      <h1 className="text-2xl font-semibold">{studentName(s)}</h1>
      <p className="mt-1 text-sm text-slate-600">Full student record, {fmtDateTime(new Date())}, for {me.name}</p>
      <dl className="mt-6 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">{details.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-b border-slate-100 pb-1.5"><dt className="text-slate-600">{k}</dt><dd className="text-right font-medium break-all">{v || 'None'}</dd></div>)}</dl>
      <h2 className="mt-8 mb-2 text-lg font-semibold">Risk factors</h2>
      {factors.length ? <ul className="space-y-1 text-sm">{factors.map((f) => <li key={f.flagId ?? f.factor.id}>{f.factor.label}{f.identifiedOn && `, identified ${fmtDate(f.identifiedOn)}, open ${daysLabel(f.daysOpen)}`}{f.detail && `. ${f.detail}`}</li>)}</ul> : <p className="text-sm">None at the moment.</p>}
      {resolved.length > 0 && (
        <>
          <h3 className="mt-4 mb-1 text-sm font-semibold">Resolved</h3>
          <ul className="space-y-1 text-sm">{resolved.map((r) => <li key={r.id}>{r.factor.label}, identified {fmtDate(r.identifiedOn)}, resolved {fmtDate(r.resolvedOn!)}, open {daysLabel(r.daysOpen)}. {r.reason}</li>)}</ul>
        </>
      )}
      <h2 className="mt-8 mb-2 text-lg font-semibold">Everything recorded, newest first</h2>
      <StudentRecord studentId={s.id} all />
    </div>
  )
}
