import { Link, useParams } from 'react-router-dom'
import { LevelBadge, ModuleStatusBadge, RoleBadge, StaffStatusBadge } from '../components/StatusBadges'
import { Avatar, Button, Card, Empty, PageHeader, Progress, Select, Stat } from '../components/ui'
import { AccessCard } from '../components/Access'
import { ProbationCard } from '../components/Probation'
import { StaffNotesCard } from '../components/StaffNotes'
import { WorkPatternCard } from '../components/WorkPattern'
import { hasProbation } from '../data/probation'
import { sessionsFor, SIGN_OFF_LABEL, signOffState } from '../data/sessions'
import { PAT_LEVEL_LABEL, PAT_LEVELS, type PatLevel, type User } from '../data/types'
import {
  activeModules,
  campusName,
  can,
  canEditStaffMember,
  CONTACT_GAP_DAYS,
  fmtDate,
  fmtDateTime,
  fmtSchedule,
  groupStudents,
  hasWorkPattern,
  isProfileComplete,
  isTop,
  moduleDueDate,
  moduleStatus,
  needsTraining,
  PAT_STUDENT_CAP,
  patCommStats,
  patGroups,
  patStudentCount,
  progressFor,
  trainingSummary,
  visibleStaff,
} from '../data/logic'
import { casePatId, compliance } from '../data/wellbeing'
import { NO_ACTION_DAYS, RISK_THRESHOLD, riskRows } from '../data/risk'
import { openPeriods, progress, visibleNonSubmissions } from '../data/submissions'
import { lsaStatus, visibleLsas } from '../data/lsa'
import { AllocationSettings } from '../components/AllocationSettings'
import { useDb } from '../store/db'

export function StaffDetailPage() {
  const { id } = useParams()
  const { db, me, setStaffStatus, setPatLevel } = useDb()
  if (!me) return null
  const u = visibleStaff(db, me).find((x) => x.id === id)
  if (!u) return <p>Staff member not found or not visible to you.</p>

  const manage = canEditStaffMember(me, u)
  const t = needsTraining(u) ? trainingSummary(db, u) : null
  const now = new Date()
  const history = db.audit.filter((e) => e.subjectUserId === u.id).slice().reverse()
  const nameOf = (uid: string) => db.users.find((x) => x.id === uid)?.name ?? 'System'

  return (
    <div>
      <div className="mb-2 text-sm">
        <Link to="/staff" className="text-brand-600 hover:underline">← Staff</Link>
      </div>
      <PageHeader
        title={u.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <RoleBadge role={u.role} /> <LevelBadge level={u.level} /> <StaffStatusBadge status={u.status} /> {u.email}, {campusName(db, u.campusId)}
          </span>
        }
        actions={
          <>
            <Link to={`/audit/${u.id}`}><Button variant="secondary">Export audit pack</Button></Link>
          {manage && (
            <>
              <Link to={`/staff/${u.id}/edit`}><Button variant="secondary">Edit profile</Button></Link>
              {u.status === 'onboarding' && t?.complete && (
                <Button onClick={() => setStaffStatus(u.id, 'active')}>Mark ready and active</Button>
              )}
              {u.status === 'active' && <Button variant="secondary" onClick={() => setStaffStatus(u.id, 'inactive')}>Deactivate</Button>}
              {u.status === 'inactive' && <Button variant="secondary" onClick={() => setStaffStatus(u.id, 'active')}>Reactivate</Button>}
            </>
          )}
          </>
        }
      />

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-1">
        <Card title="Profile">
          <div className="mb-4 flex items-center gap-3">
            <Avatar name={u.name} size="lg" />
            <div className="text-sm">
              <div>Started {fmtDate(u.startDate)}</div>
              <div className="text-slate-500">
                {isProfileComplete(u) ? `Profile completed ${fmtDate(u.profileCompletedAt)}` : 'Profile not yet completed'}
              </div>
            </div>
          </div>
          <dl className="space-y-2 text-sm">
            <Row k="Work email" v={u.email} />
            <Row k="Office phone" v={u.officePhone || 'None'} />
            <Row k="Mobile" v={u.phone || 'None'} />
            {u.role === 'pat' && <Row k="PAT Lead" v={db.users.find((x) => x.role === 'lead' && x.campusId === u.campusId && x.status === 'active')?.name ?? 'None'} />}
            {u.role === 'pat' && (
              <Row
                k="PAT level"
                v={manage ? (
                  <Select id="pat-level" value={u.level ?? ''} onChange={(e) => setPatLevel(u.id, e.target.value as PatLevel)} className="max-w-40 py-1">
                    {!u.level && <option value="">Not set</option>}
                    {PAT_LEVELS.map((l) => <option key={l} value={l}>{PAT_LEVEL_LABEL[l]}</option>)}
                  </Select>
                ) : <LevelBadge level={u.level} />}
              />
            )}
            <Row k="Emergency contact" v={u.emergencyContact ? `${u.emergencyContact.name} (${u.emergencyContact.relationship || 'n/a'}), ${u.emergencyContact.phone}` : '—'} />
            {u.bio && <Row k="Bio" v={u.bio} />}
          </dl>
        </Card>
        {hasWorkPattern(u) && <WorkPatternCard user={u} editable={can(me, 'schedules')} />}
        {u.role === 'admin' && <AccessCard user={u} editable={isTop(me.role)} />}
        {isTop(me.role) && u.id !== me.id && <StaffNotesCard user={u} />}
        </div>

        <div className="space-y-5 lg:col-span-2">
          {isTop(me.role) && hasProbation(u) && <ProbationCard user={u} />}
          {t && (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <Stat label="Training" value={`${t.percent}%`} hint={<Progress value={t.percent} />} />
                <Stat label="Overdue modules" value={t.overdue.length} tone={t.overdue.length ? 'bad' : 'good'} />
                <Stat label="Failed quiz attempts" value={t.failedAttempts} tone={t.failedAttempts ? 'warn' : 'default'} hint="Can flag topics needing a follow-up chat" />
              </div>
              <Card title="Training record">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs text-slate-500">
                      <tr className="border-b border-slate-100">
                        <th className="py-2 pr-3">Module</th>
                        <th className="py-2 pr-3">Due</th>
                        <th className="py-2 pr-3">Read</th>
                        <th className="py-2 pr-3">Quiz</th>
                        <th className="py-2 pr-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeModules(db).map((m) => {
                        const p = progressFor(db, u.id, m.id)
                        const st = moduleStatus(p)
                        const due = moduleDueDate(u, m)
                        return (
                          <tr key={m.id}>
                            <td className="py-2 pr-3 font-medium">{m.title}</td>
                            <td className="py-2 pr-3 text-slate-600">{fmtDate(due)}</td>
                            <td className="py-2 pr-3 text-slate-600">{p?.acknowledgedAt ? fmtDate(p.acknowledgedAt) : '—'}</td>
                            <td className="py-2 pr-3 text-slate-600">
                              {p?.attempts.length ? p.attempts.map((a) => `${a.score}%`).join(' → ') : m.quiz.length ? '—' : 'none'}
                            </td>
                            <td className="py-2 pr-3"><ModuleStatusBadge status={st} overdue={st !== 'completed' && due < now} /></td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}

          {u.role === 'pat' && u.status === 'active' && (() => {
            const s = patCommStats(db, u.id)
            return (
              <Card title="Call log" actions={<Link to={`/call-log?pat=${u.id}`} className="text-sm text-brand-600 hover:underline">Open call log</Link>}>
                <div className="grid gap-4 sm:grid-cols-4">
                  <Stat label={`Reached in ${CONTACT_GAP_DAYS} days`} value={`${s.coverage}%`} tone={s.coverage >= 70 ? 'good' : s.coverage >= 40 ? 'warn' : 'bad'} hint={`${s.reached30}/${s.students} students`} />
                  <Stat label="Contacts 7d" value={s.contacts7} />
                  <Stat label="Announcements" value={s.announcements30} hint={`last ${CONTACT_GAP_DAYS} days`} />
                  <Stat label="Overdue follow-ups" value={s.overdueFollowUps} tone={s.overdueFollowUps ? 'bad' : 'good'} />
                </div>
                {(() => {
                  const mine = visibleLsas(db, u)
                  const overdue = mine.filter((l) => lsaStatus(l) === 'follow_up_overdue').length
                  return mine.length ? (
                    <p className="mt-3 text-sm text-slate-600">
                      <Link to="/lsa" className="font-medium text-brand-600 hover:underline">LSAs</Link>: {mine.filter((l) => lsaStatus(l) !== 'ended').length} active,{' '}
                      <span className={overdue ? 'text-rose-600' : ''}>{overdue} follow-ups overdue</span>
                    </p>
                  ) : null
                })()}
                {openPeriods(db).map((p) => {
                  const prog = progress(visibleNonSubmissions(db, u, p.id), p)
                  return prog.total ? (
                    <p key={p.id} className="mt-3 text-sm text-slate-600">
                      <Link to={`/non-submissions?period=${p.id}`} className="font-medium text-brand-600 hover:underline">{p.name}</Link>: {prog.total} missed submissions,{' '}
                      {prog.followedUpPct}% followed up, <span className={prog.notContacted ? 'text-rose-600' : ''}>{prog.notContacted} not contacted</span>
                    </p>
                  ) : null
                })}
                {(() => {
                  const { atRisk } = riskRows(db, u)
                  return (
                    <p className="mt-4 border-t border-slate-100 pt-3 text-sm text-slate-600">
                      <Link to="/at-risk" className="font-medium text-brand-600 hover:underline">At risk</Link>: {atRisk.length} students below {RISK_THRESHOLD}%,{' '}
                      <span className={atRisk.some((r) => r.noRecentAction) ? 'text-rose-600' : ''}>{atRisk.filter((r) => r.noRecentAction).length} with no action in {NO_ACTION_DAYS} days</span>
                    </p>
                  )
                })()}
                {(() => {
                  const wb = compliance(db.wellbeingCases.filter((c) => casePatId(db, c) === u.id), db.wellbeingMeetings)
                  return (
                    <p className="mt-4 border-t border-slate-100 pt-3 text-sm text-slate-600">
                      <Link to="/wellbeing" className="font-medium text-brand-600 hover:underline">Wellbeing</Link>: {wb.activePlans} student{wb.activePlans === 1 ? '' : 's'} on a plan,{' '}
                      {wb.pastMeetings ? `${wb.percent}% of fortnightly meetings held and logged` : 'no meetings due yet'}, <span className={wb.overdueMeetings ? 'text-rose-600' : ''}>{wb.overdueMeetings} not held</span>, {wb.logsOutstanding} waiting to be logged
                    </p>
                  )
                })()}
              </Card>
            )
          })()}
          {u.role === 'pat' && can(me, 'allocation') && <AllocationSettings user={u} editable />}
          {u.role === 'pat' && (
            <Card title={`Groups: ${patStudentCount(db, u.id)} / ${PAT_STUDENT_CAP} students`}>
              {patGroups(db, u.id).length === 0 ? (
                <Empty>No groups allocated.</Empty>
              ) : (
                <ul className="divide-y divide-slate-100 text-sm">
                  {patGroups(db, u.id).map((g) => (
                    <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <Link to={`/groups/${g.id}`} className="font-mono font-medium text-brand-700 hover:underline">{g.code}</Link>
                      <span className="text-slate-500">{fmtSchedule(g)}, {groupStudents(db, g.id).length} students</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {u.role === 'pat' && <PatHistory user={u} />}
          <Card title="Activity history">
            {history.length === 0 ? (
              <Empty>No activity recorded in this demo session yet. Actions taken in the app appear here and will form the one-click audit export.</Empty>
            ) : (
              <ul className="space-y-2 text-sm">
                {history.map((e) => (
                  <li key={e.id} className="flex gap-3">
                    <span className="w-32 shrink-0 text-slate-400">{fmtDateTime(e.at)}</span>
                    <span>
                      {e.message} <span className="text-slate-400">by {nameOf(e.actorId)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}

/** Groups looked after for a while, and live training sessions attended. */
function PatHistory({ user }: { user: User }) {
  const { db } = useDb()
  const covers = db.tempCovers.filter((c) => c.coverPatId === user.id).sort((a, b) => b.fromDate.localeCompare(a.fromDate))
  const sessions = sessionsFor(db, user.id)
  const group = (id: string) => db.groups.find((g) => g.id === id)
  return (
    <>
      <Card title="Groups covered for other PATs">
        {covers.length === 0 ? <Empty>No temporary cover.</Empty> : (
          <ul className="divide-y divide-slate-100 text-sm">
            {covers.map((c) => <li key={c.id} className="flex flex-wrap justify-between gap-2 py-2"><Link to={`/groups/${c.groupId}`} className="font-medium text-brand-700 hover:underline">{group(c.groupId)?.code}</Link><span className="text-slate-600">{fmtDate(c.fromDate)} to {fmtDate(c.toDate)}, for {db.users.find((x) => x.id === group(c.groupId)?.patId)?.name ?? 'no PAT'}</span></li>)}
          </ul>
        )}
      </Card>
      <div data-tour="staff-sessions"><Card title="Training sessions" actions={<Link to="/sessions" className="text-sm text-brand-600 hover:underline">All sessions</Link>}>
        {sessions.length === 0 ? <Empty>No sessions yet.</Empty> : (
          <ul className="divide-y divide-slate-100 text-sm">
            {sessions.map((s) => <li key={s.id} className="flex flex-wrap justify-between gap-2 py-2"><span>{s.topic}</span><span className="text-slate-600">{fmtDate(s.date)}{s.attendedIds && (s.attendedIds.includes(user.id) ? ', attended' : ', missed')}. {SIGN_OFF_LABEL[signOffState(s, user.id)]}</span></li>)}
          </ul>
        )}
      </Card></div>
    </>
  )
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      <dt className="text-slate-500">{k}</dt>
      <dd className="col-span-2">{v}</dd>
    </div>
  )
}
