// Core domain types for the PATops prototype.
// These are kept backend-agnostic so the localStorage store can later be
// swapped for a real API without touching the UI.

export type Role = 'owner' | 'manager' | 'admin' | 'lead' | 'pat'

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Master Owner',
  manager: 'PAT Manager',
  admin: 'PAT Admin',
  lead: 'PAT Lead',
  pat: 'PAT',
}

export type Weekday = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun'
export const WEEKDAYS: Weekday[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export type Shift = 'morning' | 'evening'

/** Experience level of a PAT. */
export type PatLevel = 'trainee' | 'junior' | 'senior'
export const PAT_LEVELS: PatLevel[] = ['trainee', 'junior', 'senior']
export const PAT_LEVEL_LABEL: Record<PatLevel, string> = { trainee: 'Trainee', junior: 'Junior', senior: 'Senior' }

/**
 * Areas of the app an admin can be given access to. The Master Owner and the PAT Manager
 * always have every permission and are the only ones who can grant them.
 */
export type Permission = 'allocation' | 'schedules' | 'staff' | 'training' | 'academic' | 'attendance' | 'submissions' | 'lsa' | 'tasks' | 'audit' | 'settings' | 'confidential'
export const PERMISSIONS: { key: Permission; label: string; hint: string }[] = [
  { key: 'allocation', label: 'PAT allocation', hint: 'Allocation board, drafts and publishing, PAT allocation settings, changing a group’s PAT' },
  { key: 'schedules', label: 'Working days & hours', hint: 'Set PATs’ shift, working days, days off and working hours (PATs can’t change their own)' },
  { key: 'staff', label: 'Staff accounts', hint: 'Create accounts, edit profiles, PAT level, activate and deactivate staff' },
  { key: 'training', label: 'Training content', hint: 'Edit training modules and quizzes' },
  { key: 'academic', label: 'Intakes, groups & students', hint: 'Create, edit and delete intakes and groups; edit and import student records' },
  { key: 'attendance', label: 'Attendance & retention', hint: 'Upload weekly attendance and make retention decisions' },
  { key: 'submissions', label: 'Non-submissions', hint: 'Create submission periods and import non-submissions' },
  { key: 'lsa', label: 'LSA records', hint: 'Import the PAT LSA records sheet' },
  { key: 'tasks', label: 'Assign tasks', hint: 'Assign tasks to PATs and see everyone’s assigned tasks' },
  { key: 'audit', label: 'Audit export', hint: 'Export any staff member’s audit pack' },
  { key: 'settings', label: 'Settings', hint: 'Campuses, partner universities and courses' },
  { key: 'confidential', label: 'Confidential tracker', hint: 'See and record risk factors 10 to 12: support plans, temporary circumstances and wellbeing concerns' },
]

export type StaffStatus = 'invited' | 'onboarding' | 'active' | 'inactive'

export interface Campus {
  id: string
  name: string
}

export interface EmergencyContact {
  name: string
  relationship: string
  phone: string
}

export interface User {
  id: string
  name: string
  email: string
  role: Role
  /** Leads and PATs belong to a campus; admins and the manager cover all campuses. */
  campusId: string | null
  status: StaffStatus
  startDate: string // ISO date
  /** PATs only. */
  level: PatLevel | null
  /** Admins only: the areas they have been given access to. */
  permissions: Permission[]
  phone: string
  /** Desk or office number, separate from the mobile number. */
  officePhone?: string
  shift: Shift | null
  workDays: Weekday[]
  emergencyContact: EmergencyContact | null
  bio: string
  profileCompletedAt: string | null
  createdAt: string
  createdBy: string | null
}

export interface QuizQuestion {
  id: string
  question: string
  options: string[]
  answerIndex: number
}

export interface TrainingModule {
  id: string
  title: string
  description: string
  /** Plain text / markdown-lite body shown to the trainee. */
  content: string
  /** Optional external resource (video, PDF, SharePoint link later). */
  resourceUrl: string
  estimatedMinutes: number
  order: number
  required: boolean
  quiz: QuizQuestion[]
  /** Percentage needed to pass the quiz (0-100). */
  passMark: number
  /** Days after the trainee's start date by which this module is due. */
  dueDays: number
  archived: boolean
}

export interface QuizAttempt {
  at: string
  score: number // percentage
  passed: boolean
}

export interface TrainingProgress {
  userId: string
  moduleId: string
  startedAt: string | null
  /** Trainee confirmed they read/watched the material. */
  acknowledgedAt: string | null
  attempts: QuizAttempt[]
  /** Set when material acknowledged AND quiz passed (or no quiz). */
  completedAt: string | null
}

export interface AuditEvent {
  id: string
  at: string
  actorId: string
  /** Who/what the event is about - used later for one-click per-PAT export. */
  subjectUserId: string | null
  type: string
  message: string
}

export interface University {
  id: string
  name: string
  shortName: string
}

export interface Course {
  id: string
  name: string
  universityId: string
}

export type IntakeStatus = 'planning' | 'active' | 'closed'

/** A cohort start for one partner university, e.g. "UoW September 2026". */
export interface Intake {
  id: string
  universityId: string
  name: string
  startDate: string // ISO date
  endDate: string // ISO date, expected programme end
  status: IntakeStatus
}

/** Teaching session blocks used for allocation: morning 09-13, afternoon 13-17, evening 17-21. */
export type Slot = 'Mor' | 'Afr' | 'Eve'
export const SLOTS: Slot[] = ['Mor', 'Afr', 'Eve']
export const SLOT_LABEL: Record<Slot, string> = { Mor: 'Morning', Afr: 'Afternoon', Eve: 'Evening' }

export interface ClassSession {
  day: Weekday
  slots: Slot[]
}

/** A teaching group. Group membership is decided by other departments and imported here. */
export interface Group {
  id: string
  code: string
  intakeId: string
  courseId: string
  campusId: string
  shift: Shift
  classDays: Weekday[]
  startTime: string // "09:00"
  endTime: string // "13:00"
  patId: string | null
  /** Structured class sessions (from the allocation sheet). When absent they're derived from classDays and times. */
  sessions?: ClassSession[]
  /** The "Group Day" text exactly as it appeared on the allocation sheet. */
  rawDays?: string
  room?: string
  /** Expected size before students are enrolled (from the allocation sheet). */
  expectedStudents?: number | null
  /** Allocation-sheet columns kept so exports match the original layout. */
  sheet?: { university: string; course: string; cohort: string; year: string; semester: string; startingFrom: string; letter: string }
}

export type StudentStatus = 'active' | 'interrupted' | 'withdrawn'

export interface Student {
  id: string
  firstName: string
  lastName: string
  personalEmail: string
  uniEmail: string
  phone: string
  emergencyContactName: string
  emergencyContactPhone: string
  /** EBS person code. */
  ebsPersonCode: string
  /** Partner university student ID. */
  uniStudentId: string
  groupId: string
  status: StudentStatus
  /** New to the college or returning from an earlier intake. Recorded per intake. */
  entry?: StudentEntry
}

export type StudentEntry = 'new' | 'returning'
export const ENTRY_LABEL: Record<StudentEntry, string> = { new: 'New student', returning: 'Returning student' }

export type Channel = 'in_person' | 'phone' | 'sms' | 'email' | 'whatsapp' | 'teams'
export const CHANNEL_LABEL: Record<Channel, string> = {
  in_person: 'In person',
  phone: 'Phone call',
  sms: 'Text message',
  email: 'Email',
  whatsapp: 'WhatsApp',
  teams: 'Teams',
}

export type ContactReason =
  | 'welcome'
  | 'attendance'
  | 'academic'
  | 'assessment'
  | 'wellbeing'
  | 'finance'
  | 'personal'
  | 'admin'
  | 'other'
export const REASON_LABEL: Record<ContactReason, string> = {
  welcome: 'Welcome / induction',
  attendance: 'Attendance',
  academic: 'Academic support',
  assessment: 'Assessment / submission',
  wellbeing: 'Wellbeing',
  finance: 'Finance / SFE',
  personal: 'Personal circumstances',
  admin: 'Admin / enrolment',
  other: 'Other',
}

export type ContactOutcome = 'reached' | 'no_answer' | 'left_message' | 'wrong_number'
export const OUTCOME_LABEL: Record<ContactOutcome, string> = {
  reached: 'Spoke / replied',
  no_answer: 'No answer',
  left_message: 'Left message',
  wrong_number: 'Wrong number',
}

/** One logged interaction with a student, or an announcement to one or more groups. */
export interface CommLog {
  id: string
  authorId: string
  kind: 'individual' | 'announcement'
  /** Set for individual contacts. */
  studentId: string | null
  /** Set for announcements. */
  groupIds: string[]
  /** One or more channels, e.g. a WhatsApp message followed up by email. */
  channels: Channel[]
  direction: 'outbound' | 'inbound'
  outcome: ContactOutcome
  reason: ContactReason
  summary: string
  /** When the contact happened (may be earlier than when it was logged). */
  at: string
  loggedAt: string
  followUpDate: string | null
  followUpDoneAt: string | null
  /** Entries are never deleted; they're voided with a reason to keep the audit trail. */
  voidedAt: string | null
  voidReason: string
}

export type WellbeingStatus = 'form_sent' | 'submitted' | 'approved' | 'declined' | 'closed'

/** Broad category only. Details stay in the wellbeing team's own system (data minimisation). */
export type WellbeingCategory = 'health' | 'pregnancy' | 'mental_health' | 'caring' | 'bereavement' | 'disability' | 'other'
export const WELLBEING_CATEGORY_LABEL: Record<WellbeingCategory, string> = {
  health: 'Physical health / illness',
  pregnancy: 'Pregnancy / maternity',
  mental_health: 'Mental health',
  caring: 'Caring responsibilities',
  bereavement: 'Bereavement',
  disability: 'Disability / long-term condition',
  other: 'Other',
}

/** One wellbeing referral for a student, from form sent through to plan closure. */
export interface WellbeingCase {
  id: string
  studentId: string
  category: WellbeingCategory
  status: WellbeingStatus
  formSentAt: string
  formSentBy: string
  submittedAt: string | null
  decisionAt: string | null
  /** Who recorded the wellbeing team's decision in PATops. */
  decisionRecordedBy: string | null
  declineReason: string
  /** Bi-weekly meetings are scheduled from this date (the approval date by default). */
  planStart: string | null
  closedAt: string | null
  closeReason: string
}

/** A fortnightly wellbeing meeting that took place (or was attempted). */
export interface WellbeingMeeting {
  id: string
  caseId: string
  /** Which fortnight of the plan this meeting covers (0 = first). */
  cycle: number
  heldAt: string
  outcome: 'held' | 'no_show'
  /** PAT confirms the Teams meeting was recorded, as the wellbeing team requires. */
  recorded: boolean
  /** When the PAT confirmed the support was logged in the wellbeing team's system. */
  loggedAt: string | null
  recordedBy: string
}

/** One student's attendance as reported for a week (cumulative % to date, as on the weekly sheet). */
export interface AttendanceRecord {
  studentId: string
  /** ISO date of the Friday/Sunday the report covers up to. */
  weekEnding: string
  /** Overall attendance to date, 0-100. */
  overall: number
}

export interface AttendanceUpload {
  id: string
  weekEnding: string
  uploadedAt: string
  uploadedBy: string
  source: string
  rows: number
}

/** Where a student at risk is in the retention process. */
export type RetentionStage = 'new' | 'pat_contacted' | 'admin_review' | 'action_plan' | 'withdrawal_recommended' | 'resolved' | 'withdrawn'
export const STAGE_LABEL: Record<RetentionStage, string> = {
  new: 'Newly flagged',
  pat_contacted: 'PAT contacted',
  admin_review: 'Admin reviewing',
  action_plan: 'Action plan agreed',
  withdrawal_recommended: 'Withdrawal recommended',
  resolved: 'Resolved / kept',
  withdrawn: 'Withdrawn',
}

/** Entry in an at-risk student's retention history, written by PATs and admins. */
export interface RiskNote {
  id: string
  studentId: string
  authorId: string
  at: string
  text: string
  /** Set when this note moved the student to a new stage. */
  stage: RetentionStage | null
}

/** A submission window for one or more intakes, e.g. "Semester 1 final assessments". */
export interface SubmissionPeriod {
  id: string
  name: string
  intakeIds: string[]
  deadline: string // ISO date the assessments were due
  /** PATs should have followed up every student by this date. */
  followUpBy: string
  status: 'open' | 'closed'
  createdBy: string
  createdAt: string
}

export type FollowUpStatus =
  | 'not_contacted'
  | 'contacted'
  | 'no_response'
  | 'will_submit'
  | 'extension'
  | 'mitigating'
  | 'submitted_late'
  | 'withdrawn'

export const FOLLOW_UP_LABEL: Record<FollowUpStatus, string> = {
  not_contacted: 'Not contacted',
  contacted: 'Contacted',
  no_response: 'No response',
  will_submit: 'Will submit',
  extension: 'Extension granted',
  mitigating: 'Mitigating circumstances',
  submitted_late: 'Submitted late',
  withdrawn: 'Withdrawn / interrupted',
}

/** Outcomes that close the follow-up. */
export const RESOLVED_STATUSES: FollowUpStatus[] = ['extension', 'mitigating', 'submitted_late', 'withdrawn']

/** One missed assessment for one student in a submission period. */
export interface NonSubmission {
  id: string
  periodId: string
  studentId: string
  assessment: string
  status: FollowUpStatus
  note: string
  /** When the student says they'll submit (for "will submit"). */
  expectedDate: string | null
  updatedAt: string | null
  updatedBy: string | null
}

/** A Learning Support Agreement signed between a PAT and a student (mirrors the PAT LSA records sheet). */
export interface Lsa {
  id: string
  studentId: string
  startDate: string // ISO date
  endDate: string | null
  nextFollowUp: string | null
  /** Latest comment, as shown in the "Comments" column of the sheet. */
  comments: string
  createdBy: string
  createdAt: string
  updatedAt: string
  updatedBy: string
}

/** Every change to an LSA, so the history isn't lost when a comment is overwritten. */
export interface LsaUpdate {
  id: string
  lsaId: string
  at: string
  by: string
  summary: string
  /** Set when this change ended a late follow-up, with the day it became late. */
  lateSince?: string
}

export type LeaveType = 'annual' | 'toil' | 'medical_appointment' | 'unpaid' | 'other'
export const LEAVE_TYPE_LABEL: Record<LeaveType, string> = {
  annual: 'Annual leave',
  toil: 'Time off in lieu',
  medical_appointment: 'Medical appointment',
  unpaid: 'Unpaid leave',
  other: 'Other',
}

export type LeaveStatus = 'awaiting_cover' | 'awaiting_lead' | 'awaiting_manager' | 'approved' | 'rejected' | 'cancelled'
export const LEAVE_STATUS_LABEL: Record<LeaveStatus, string> = {
  awaiting_cover: 'Waiting for cover',
  awaiting_lead: 'Waiting for PAT Lead',
  awaiting_manager: 'Waiting for PAT Manager',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
}

export interface Decision {
  by: string
  at: string
  approved: boolean
  note: string
}

export interface LeaveRequest {
  id: string
  requesterId: string
  type: LeaveType
  startDate: string
  endDate: string
  reason: string
  status: LeaveStatus
  createdAt: string
  leadDecision: Decision | null
  managerDecision: Decision | null
  cancelledAt: string | null
}

/** One class session during the leave that needs another PAT to cover it. */
export interface CoverSlot {
  id: string
  leaveId: string
  date: string
  groupId: string
  coverPatId: string
  status: 'pending' | 'accepted' | 'declined'
  respondedAt: string | null
  note: string
}

/** A task an admin/lead assigns to staff (or a personal reminder, when assigned to yourself). */
export interface AssignedTask {
  id: string
  title: string
  description: string
  dueDate: string | null
  createdBy: string
  createdAt: string
  assigneeIds: string[]
  completions: { userId: string; at: string }[]
  personal: boolean
}

/** Per-PAT allocation settings (what used to live in the allocation notes tab). */
export interface AllocationProfile {
  userId: string
  /** e.g. "09:00-17:00". Defaults from the PAT's shift when empty. */
  workHours: string | null
  availableFrom: string | null
  maxStudents: number | null
  minStudents: number | null
  targetGroups: number | null
  /** Target number of groups per university short name, e.g. { CCCU: 2, UOW: 1 }. */
  uniTargets: Record<string, number>
  preferredCampusIds: string[]
  notes: string
}

export interface DraftAssignment {
  patId: string | null
  source: 'current' | 'manual' | 'auto'
  locked: boolean
  /** Why the auto-allocator chose this PAT. */
  reason: string
  /** Required when an admin places a group against a hard rule. */
  overrideReason: string
}

export interface AllocationDraft {
  id: string
  name: string
  groupIds: string[]
  assignments: Record<string, DraftAssignment>
  createdBy: string
  createdAt: string
  updatedAt: string
  status: 'draft' | 'published'
  publishedAt: string | null
  publishedBy: string | null
}

export type ProbationOutcome = 'confirmed' | 'not_passed'
export const PROBATION_OUTCOME_LABEL: Record<ProbationOutcome, string> = { confirmed: 'Passed and confirmed', not_passed: 'Not passed' }

/** A PAT's probation. It ends 4 months after the start date unless the manager extends it. */
export interface Probation {
  userId: string
  /** Set when the manager extends the probation. */
  extendedTo: string | null
  outcome: ProbationOutcome | null
  decidedAt: string | null
  decidedBy: string | null
  note: string
  /** When the manager confirmed the outcome to the HR manager. */
  hrNotifiedAt: string | null
  hrNotifiedBy: string | null
  /** Every step, for the probation timeline. */
  events: { at: string; by: string; text: string }[]
}

/** A private note about a member of staff. Only the PAT Manager and the Master Owner can see these. */
export interface StaffNote {
  id: string
  userId: string
  authorId: string
  at: string
  editedAt: string | null
  text: string
}

export interface AppSettings {
  /** Who probation outcomes are confirmed to. */
  hrManagerName: string
  hrManagerEmail: string
}

export interface DbState {
  version: number
  campuses: Campus[]
  universities: University[]
  courses: Course[]
  intakes: Intake[]
  groups: Group[]
  students: Student[]
  comms: CommLog[]
  wellbeingCases: WellbeingCase[]
  wellbeingMeetings: WellbeingMeeting[]
  attendance: AttendanceRecord[]
  attendanceUploads: AttendanceUpload[]
  riskNotes: RiskNote[]
  submissionPeriods: SubmissionPeriod[]
  nonSubmissions: NonSubmission[]
  lsas: Lsa[]
  lsaUpdates: LsaUpdate[]
  leaveRequests: LeaveRequest[]
  coverSlots: CoverSlot[]
  assignedTasks: AssignedTask[]
  allocationProfiles: AllocationProfile[]
  allocationDrafts: AllocationDraft[]
  probations: Probation[]
  staffNotes: StaffNote[]
  settings: AppSettings
  users: User[]
  trainingModules: TrainingModule[]
  trainingProgress: TrainingProgress[]
  registers: Register[]
  calendar: CollegeCalendar
  tempCovers: TempCover[]
  riskFactors: RiskFactor[]
  riskFlags: RiskFlag[]
  supportRecords: SupportRecord[]
  sfeCases: SfeCase[]
  retentionResults: RetentionResult[]
  kpiTargets: KpiTarget[]
  trainingSessions: TrainingSession[]
  escalations: Escalation[]
  weeklyReports: WeeklyReport[]
  stageCases: StageCase[]
  absenceRequests: AbsenceRequest[]
  studentChecks: StudentCheck[]
  audit: AuditEvent[]
}

// ---- Daily registers ---------------------------------------------------------

export type RegisterState = 'marked' | 'unmarked' | 'no_class'

/** One class session for one group. Only absent students are stored. */
export interface Register {
  id: string
  groupId: string
  date: string // YYYY-MM-DD
  state: RegisterState
  absences: { studentId: string; authorised: boolean }[]
}

/** Dates that change the absence rules. */
export interface CollegeCalendar {
  bankHolidays: string[]
  /** Weeks with no teaching. A run of absent weeks starts again after a break. */
  breaks: { name: string; from: string; to: string }[]
}

// ---- Temporary cover ---------------------------------------------------------

/** A PAT Lead gives a group to another PAT for set dates. Access starts and ends on those dates. */
export interface TempCover {
  id: string
  groupId: string
  coverPatId: string
  fromDate: string
  toDate: string
  reason: string
  createdBy: string
  createdAt: string
  endedAt: string | null
}

// ---- Risk factors ------------------------------------------------------------

export interface RiskFactor {
  id: string
  label: string
  description: string
  /** Automatic factors are worked out from the records; the others are recorded by staff. */
  source: 'automatic' | 'recorded'
  active: boolean
  /** Number in the PAT KPIs, 1 to 13. Factors added by management have none. */
  no?: number
  type?: string
  /** Confidential factors are shown to other staff only as "a confidential concern exists". */
  confidential?: boolean
}

export interface RiskFlag {
  id: string
  studentId: string
  factorId: string
  since: string // YYYY-MM-DD
  note: string
  recordedBy: string
  clearedAt: string | null
  /** What is being done, and when it is looked at again. */
  action?: string
  reviewDate?: string | null
  responsible?: string
  clearedReason?: string
  /** The day the risk was resolved. Older entries only have clearedAt. */
  resolvedOn?: string
}

// ---- Support, referrals, student finance and results ---------------------------

export type SupportType = 'assessment_help' | 'reminder' | 'one_to_one' | 'referral' | 'follow_up'
export const SUPPORT_TYPE_LABEL: Record<SupportType, string> = {
  assessment_help: 'Assessment help',
  reminder: 'Reminder',
  one_to_one: 'One-to-one meeting',
  referral: 'Referral',
  follow_up: 'Follow-up',
}

export type SupportReceived = 'waiting' | 'received' | 'declined'
export const SUPPORT_RECEIVED_LABEL: Record<SupportReceived, string> = {
  waiting: 'Offered, waiting',
  received: 'Received',
  declined: 'Declined by student',
}

export const REFERRAL_DEPARTMENTS = ['Academic skills', 'Wellbeing team', 'Student Finance support', 'Registry', 'Careers', 'IT support']

export interface SupportRecord {
  id: string
  studentId: string
  type: SupportType
  offeredOn: string // YYYY-MM-DD
  /** Referrals only: the day the need was found. The referral is due within one working day. */
  needFoundOn?: string
  received: SupportReceived
  /** What the support or referral is for. */
  reason: string
  /** Referrals only. */
  department: string
  personResponsible: string
  dueDate: string | null
  completedOn: string | null
  result: string
  createdBy: string
  createdAt: string
}

/** A concern passed to someone who can decide what happens next. */
export interface Escalation {
  id: string
  studentId: string
  reason: string
  escalatedOn: string // YYYY-MM-DD
  /** The member of staff who decides, or null when it goes to a department outside the PAT team. */
  recipientId: string | null
  /** The department, when recipientId is null. */
  recipientName: string
  decisionDue: string
  decision: string
  decidedAt: string | null
  decidedBy: string | null
  createdBy: string
  createdAt: string
}

export const ESCALATION_DEPARTMENTS = ['Academic office', 'Registry', 'Safeguarding team']

export interface SfeCase {
  id: string
  studentId: string
  /** What the student still has to do. */
  outstanding: string
  lastContact: string | null
  nextAction: string
  nextActionDate: string | null
  resolvedOn: string | null
  updatedBy: string
  updatedAt: string
}

export type RetentionOutcome = 'retained' | 'withdrawn' | 'deferred' | 'transferred'
export const RETENTION_OUTCOME_LABEL: Record<RetentionOutcome, string> = {
  retained: 'Retained',
  withdrawn: 'Withdrawn',
  deferred: 'Deferred',
  transferred: 'Transferred',
}

export interface RetentionResult {
  id: string
  studentId: string
  outcome: RetentionOutcome
  date: string
  reason: string
  recordedBy: string
  recordedAt: string
}

// ---- KPI targets -------------------------------------------------------------

export type KpiId =
  | 'continuation' | 'attendance' | 'low_followed' | 'registers' | 'contacted_on_time' | 'logged_same_day'
  | 'non_submissions' | 'referrals_on_time' | 'profiled' | 'details' | 'canvas' | 'tutorials'

/** Every change adds a row, so earlier targets are kept. */
export interface KpiTarget {
  id: string
  kpiId: KpiId
  /** Set for one PAT Lead's campus. Without it, the target is for everyone. */
  campusId?: string
  target: number
  from: string // YYYY-MM-DD
  setBy: string
  /** Demo targets are examples until management confirms the real numbers. */
  example: boolean
}

// ---- Weekly reports and lead sign-off -----------------------------------------

/** One PAT's figures for one week. Saved as numbers so later changes never alter them. */
export interface PatWeek {
  patId: string
  attendance: number | null
  absences: number
  onTime: number
  late: number
  /** Past the deadline with no contact. */
  notContacted: number
  /** No contact yet, but the deadline had not passed when the week was saved. */
  inTime: number
  overdueFollowUps: number
  overdueReferrals: number
  openEscalations: number
}

export interface WeeklyReport {
  id: string
  campusId: string
  weekStart: string // Monday, YYYY-MM-DD
  savedAt: string
  rows: PatWeek[]
  /** The PAT Lead's check: one entry for each PAT, and when it was signed. */
  sign: { by: string; at: string; comment: string; checks: { patId: string; note: string }[] } | null
}

// ---- Live training sessions ----------------------------------------------------

export interface TrainingSession {
  id: string
  topic: string
  date: string
  startTime: string
  trainer: string
  invitedIds: string[]
  recordingUrl: string
  materialsUrl: string
  /** null until attendance has been taken. */
  attendedIds: string[] | null
  signOffs: { userId: string; at: string }[]
  signOffDue: string
  createdBy: string
}

// ---- Attendance stages, authorised absence and student checks --------------------

export type StageNo = 1 | 2 | 3
export type StageRecommendation = 'continue' | 'interruption' | 'withdrawal'
export const RECOMMENDATION_LABEL: Record<StageRecommendation, string> = {
  continue: 'Continue with support',
  interruption: 'Interruption of study',
  withdrawal: 'Referral for withdrawal',
}

/** What happened at one stage. Dates are YYYY-MM-DD. */
export interface StageStep {
  stage: StageNo
  startedOn: string
  startedBy: string
  letterSentOn: string | null
  /** Stage 3 only: the letter also goes by post. */
  posted: boolean
  meetingOn: string | null
  /** What was agreed. At Stage 2 this is the engagement plan. */
  agreed: string
}

/** One student going through the three attendance stages. Earlier steps are kept. */
export interface StageCase {
  id: string
  studentId: string
  trigger: string
  steps: StageStep[]
  recommendation: { value: StageRecommendation; reason: string; by: string; on: string } | null
  /** Approval by the Head of Academic Services. Needed before a withdrawal referral. */
  approval: { by: string; on: string } | null
  closedOn: string | null
  closedReason: string
}

/** The reason categories in the attendance policy. */
export type AbsenceReason = 'illness_self' | 'illness_evidenced' | 'medical' | 'bereavement' | 'caring' | 'religious' | 'interview' | 'legal' | 'transport' | 'personal' | 'support_plan'
export const ABSENCE_REASON_LABEL: Record<AbsenceReason, string> = {
  illness_self: 'Illness, self-certified',
  illness_evidenced: 'Illness, with evidence',
  medical: 'Medical appointment',
  bereavement: 'Bereavement',
  caring: 'Caring emergency',
  religious: 'Religious observance',
  interview: 'Employment interview',
  legal: 'Jury service or legal',
  transport: 'Transport or weather disruption',
  personal: 'Other significant personal circumstance',
  support_plan: 'Support plan arrangement',
}

export interface AbsenceRequest {
  id: string
  studentId: string
  from: string
  to: string
  reason: AbsenceReason
  evidence: boolean
  requestedOn: string
  requestedBy: string
  decision: 'approved' | 'declined' | null
  decidedOn: string | null
  decidedBy: string | null
  note: string
}

export type CheckKind = 'profiled' | 'details' | 'canvas' | 'tutorial_1' | 'tutorial_2' | 'tutorial_3'

/** Saved when a check or tutorial has been done. What is still missing is worked out from the intake dates. */
export interface StudentCheck {
  id: string
  studentId: string
  kind: CheckKind
  /** Start of the semester the check belongs to. */
  semester: string
  doneOn: string
  by: string
  note: string
}
