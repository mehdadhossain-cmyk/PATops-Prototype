// Everything recorded about one student, newest first. Used by the profile and the printed report.
import type { DbState, User } from './types'
import {
  ABSENCE_REASON_LABEL, ENTRY_LABEL, FOLLOW_UP_LABEL, OUTCOME_LABEL, REASON_LABEL, RETENTION_OUTCOME_LABEL, STAGE_LABEL, SUPPORT_RECEIVED_LABEL, SUPPORT_TYPE_LABEL,
} from './types'
import { lastContact, weeksAbsent } from './absence'
import { localDate } from './dates'
import { channelsLabel, studentTimeline } from './logic'
import { attendanceSummary, isReviewRole, canSeeConfidential, retentionStage, studentFactors } from './risk'
import { latestResult, recipientLabel } from './support'
import { CHECK_LABEL } from './checks'
import { currentStep, openCase, STAGE_TITLE } from './stages'

export type TimelineKind = 'contact' | 'absence' | 'risk' | 'support' | 'wellbeing' | 'submission' | 'finance' | 'result'
export const TIMELINE_LABEL: Record<TimelineKind, string> = {
  contact: 'Contact', absence: 'Absence', risk: 'Risk tracker', support: 'Support', wellbeing: 'Wellbeing', submission: 'Submissions', finance: 'Student Finance', result: 'Result',
}

export interface TimelineItem {
  id: string
  /** Date, or date and time, for sorting. */
  at: string
  kind: TimelineKind
  title: string
  detail: string
  by: string | null
}

/** Without a viewer who may open the confidential tracker, confidential risk factors are left out. */
export function fullTimeline(db: DbState, studentId: string, viewer?: User | null): TimelineItem[] {
  const s = db.students.find((x) => x.id === studentId)
  if (!s) return []
  const roles = new Map(db.users.map((u) => [u.id, u.role]))
  const out: TimelineItem[] = []
  for (const c of studentTimeline(db, s)) {
    if (c.voidedAt) continue
    out.push({ id: c.id, at: c.at, kind: 'contact', title: c.kind === 'announcement' ? `Group announcement by ${channelsLabel(c)}` : `${channelsLabel(c)}, ${OUTCOME_LABEL[c.outcome].toLowerCase()}. ${REASON_LABEL[c.reason]}`, detail: c.summary, by: c.authorId })
  }
  for (const r of db.registers) {
    if (r.groupId !== s.groupId || r.state !== 'marked') continue
    const a = r.absences.find((x) => x.studentId === studentId)
    if (a) out.push({ id: r.id, at: r.date, kind: 'absence', title: a.authorised ? 'Authorised absence' : 'Absent from class', detail: '', by: null })
  }
  for (const n of db.riskNotes) if (n.studentId === studentId) out.push({ id: n.id, at: n.at, kind: 'risk', title: `${isReviewRole(roles.get(n.authorId)) ? 'PAT Admin comment' : 'PAT note'}${n.stage ? `, moved to ${STAGE_LABEL[n.stage]}` : ''}`, detail: n.text, by: n.authorId })
  for (const f of db.riskFlags) if (f.studentId === studentId) {
    const def = db.riskFactors.find((x) => x.id === f.factorId)
    if (def?.confidential && !canSeeConfidential(viewer)) continue
    out.push({ id: f.id, at: f.since, kind: 'risk', title: `Risk identified: ${def?.label ?? ''}`, detail: f.note, by: f.recordedBy })
    if (f.clearedAt) out.push({ id: `${f.id}-c`, at: f.resolvedOn ?? f.clearedAt, kind: 'risk', title: `Risk resolved: ${def?.label ?? ''}`, detail: f.clearedReason ?? '', by: null })
  }
  for (const c of db.stageCases) if (c.studentId === studentId) {
    for (const s of c.steps) {
      out.push({ id: `${c.id}-${s.stage}`, at: s.startedOn, kind: 'risk', title: `Stage ${s.stage}: ${STAGE_TITLE[s.stage].toLowerCase()}`, detail: s.stage === 1 ? c.trigger : '', by: s.startedBy })
      if (s.letterSentOn) out.push({ id: `${c.id}-${s.stage}-l`, at: s.letterSentOn, kind: 'risk', title: `Stage ${s.stage} letter sent`, detail: '', by: null })
      if (s.meetingOn) out.push({ id: `${c.id}-${s.stage}-m`, at: s.meetingOn, kind: 'risk', title: `Stage ${s.stage} meeting`, detail: s.agreed, by: null })
    }
    if (c.recommendation) out.push({ id: `${c.id}-r`, at: c.recommendation.on, kind: 'risk', title: 'Stage 3 review', detail: c.recommendation.reason, by: c.recommendation.by })
    if (c.approval) out.push({ id: `${c.id}-a`, at: c.approval.on, kind: 'risk', title: 'Withdrawal referral approved', detail: '', by: c.approval.by })
    if (c.closedOn) out.push({ id: `${c.id}-x`, at: c.closedOn, kind: 'risk', title: 'Attendance stages closed', detail: c.closedReason, by: null })
  }
  for (const r of db.absenceRequests) if (r.studentId === studentId) out.push({ id: r.id, at: r.decidedOn ?? r.requestedOn, kind: 'absence', title: `Authorised absence ${r.decision ?? 'requested'}, ${r.from}${r.to === r.from ? '' : ` to ${r.to}`}`, detail: `${ABSENCE_REASON_LABEL[r.reason]}${r.note ? `. ${r.note}` : ''}`, by: r.decidedBy ?? r.requestedBy })
  for (const c of db.studentChecks) if (c.studentId === studentId) out.push({ id: c.id, at: c.doneOn, kind: 'support', title: CHECK_LABEL[c.kind], detail: c.note, by: c.by })
  for (const r of db.supportRecords) {
    if (r.studentId !== studentId) continue
    out.push({ id: r.id, at: r.offeredOn, kind: 'support', title: r.type === 'referral' ? `Referred to ${r.department}` : SUPPORT_TYPE_LABEL[r.type], detail: `${r.reason}. ${SUPPORT_RECEIVED_LABEL[r.received]}${r.result ? `. ${r.result}` : ''}`, by: r.createdBy })
  }
  for (const e of db.escalations) if (e.studentId === studentId) {
    out.push({ id: e.id, at: e.createdAt, kind: 'support', title: `Escalated to ${recipientLabel(db, e)}`, detail: e.reason, by: e.createdBy })
    if (e.decidedAt) out.push({ id: `${e.id}-d`, at: e.decidedAt, kind: 'support', title: 'Decision on the escalation', detail: e.decision, by: e.decidedBy })
  }
  for (const c of db.wellbeingCases) {
    if (c.studentId !== studentId) continue
    out.push({ id: c.id, at: c.formSentAt, kind: 'wellbeing', title: 'Wellbeing form sent', detail: '', by: c.formSentBy })
    if (c.decisionAt) out.push({ id: `${c.id}-d`, at: c.decisionAt, kind: 'wellbeing', title: c.status === 'declined' ? 'Wellbeing plan not needed' : 'Wellbeing plan started', detail: '', by: c.decisionRecordedBy })
    for (const m of db.wellbeingMeetings) if (m.caseId === c.id) out.push({ id: m.id, at: m.heldAt, kind: 'wellbeing', title: m.outcome === 'held' ? 'Wellbeing meeting held' : 'Student missed a wellbeing meeting', detail: '', by: m.recordedBy })
  }
  for (const n of db.nonSubmissions) if (n.studentId === studentId) {
    const p = db.submissionPeriods.find((x) => x.id === n.periodId)
    out.push({ id: n.id, at: p?.deadline ?? localDate(), kind: 'submission', title: `Did not submit: ${n.assessment}`, detail: `${FOLLOW_UP_LABEL[n.status]}${n.note ? `. ${n.note}` : ''}`, by: n.updatedBy })
  }
  for (const f of db.sfeCases) if (f.studentId === studentId) out.push({ id: f.id, at: f.updatedAt, kind: 'finance', title: f.resolvedOn ? 'Student Finance completed' : `Student Finance: ${f.outstanding}`, detail: f.resolvedOn ? f.outstanding : f.nextAction, by: f.updatedBy })
  for (const r of db.retentionResults) if (r.studentId === studentId) out.push({ id: r.id, at: r.recordedAt, kind: 'result', title: RETENTION_OUTCOME_LABEL[r.outcome], detail: r.reason, by: r.recordedBy })
  return out.sort((a, b) => b.at.localeCompare(a.at))
}

export interface StudentSnapshot {
  attendance: number | null
  weeksAbsent: number
  lastContactAt: string | null
  risk: { level: 'none' | 'high'; label: string }
  /** The attendance stage the student is at now. */
  attendanceStage: string
  stage: string
  missedSubmissions: number
  lsa: string
  wellbeing: string
  finance: string
  result: string
  entry: string
}

/** The short summary at the top of the student page. */
export function studentSnapshot(db: DbState, studentId: string, viewer?: User | null): StudentSnapshot {
  const s = db.students.find((x) => x.id === studentId)!
  const today = localDate()
  const factors = studentFactors(db, studentId, undefined, viewer)
  const open = openCase(db, studentId)
  const lsa = db.lsas.find((l) => l.studentId === studentId && (!l.endDate || l.endDate >= today))
  const wb = db.wellbeingCases.find((c) => c.studentId === studentId && c.status !== 'declined' && c.status !== 'closed')
  const sfe = db.sfeCases.find((c) => c.studentId === studentId && !c.resolvedOn)
  const result = latestResult(db, studentId)
  return {
    attendance: attendanceSummary(db, studentId).current,
    weeksAbsent: weeksAbsent(db, studentId, s.groupId).weeks,
    lastContactAt: lastContact(db, studentId)?.at ?? null,
    risk: factors.length ? { level: 'high', label: `High risk, ${factors.length} factor${factors.length === 1 ? '' : 's'}` } : { level: 'none', label: 'Not at risk' },
    attendanceStage: open ? `Stage ${currentStep(open).stage}` : 'None',
    stage: STAGE_LABEL[retentionStage(db, studentId)],
    missedSubmissions: db.nonSubmissions.filter((n) => n.studentId === studentId && ['not_contacted', 'contacted', 'no_response', 'will_submit'].includes(n.status)).length,
    lsa: lsa ? (lsa.nextFollowUp && lsa.nextFollowUp < today ? 'Follow-up late' : 'In place') : 'None',
    wellbeing: wb ? (wb.status === 'approved' ? 'On a plan' : 'Form in progress') : 'None',
    finance: sfe ? sfe.outstanding : 'Nothing outstanding',
    result: result ? RETENTION_OUTCOME_LABEL[result.outcome] : 'Not recorded',
    entry: ENTRY_LABEL[s.entry ?? 'new'],
  }
}
