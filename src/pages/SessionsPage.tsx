import { useState } from 'react'
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Stat } from '../components/ui'
import { localDate, plusDays } from '../data/dates'
import { can, fmtDate, fmtDateTime, userName, visibleStaff } from '../data/logic'
import { canSignOff, sessionsFor, SIGN_OFF_LABEL, signOffState, visibleSessions, type SignOffState } from '../data/sessions'
import type { TrainingSession, User } from '../data/types'
import { useDb } from '../store/db'

const tone: Record<SignOffState, 'slate' | 'green' | 'amber' | 'red' | 'blue'> = { upcoming: 'blue', missed: 'amber', signed: 'green', due: 'amber', overdue: 'red' }
const isLink = (u: string) => /^https?:\/\/\S+$/.test(u)

export function SessionsPage() {
  const { me } = useDb()
  if (!me) return null
  return me.role === 'pat' ? <MySessions me={me} /> : <TeamSessions me={me} />
}

function Links({ s }: { s: TrainingSession }) {
  return (
    <span className="flex gap-4 text-sm">
      {isLink(s.recordingUrl) && <a href={s.recordingUrl} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">Watch the recording</a>}
      {isLink(s.materialsUrl) && <a href={s.materialsUrl} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">Open the materials</a>}
    </span>
  )
}

function MySessions({ me }: { me: User }) {
  const { db, signOffSession } = useDb()
  const [agreed, setAgreed] = useState<string[]>([])
  const sessions = sessionsFor(db, me.id)
  return (
    <div>
      <PageHeader title="Training sessions" subtitle="Sessions you were invited to. Sign off each one once you have attended or watched the recording." />
      <div className="space-y-4">
        {sessions.length === 0 && <Empty>No training sessions yet.</Empty>}
        {sessions.map((s) => {
          const st = signOffState(s, me.id)
          const signed = s.signOffs.find((x) => x.userId === me.id)
          return (
            <Card key={s.id} title={s.topic} actions={<Badge tone={tone[st]}>{SIGN_OFF_LABEL[st]}</Badge>}>
              <p className="mb-2 text-sm text-slate-600">{fmtDate(s.date)} at {s.startTime} with {s.trainer}. {s.attendedIds ? (s.attendedIds.includes(me.id) ? 'You attended.' : 'You did not attend.') : ''}</p>
              <Links s={s} />
              {signed && <p className="mt-3 text-sm text-emerald-700">You signed this off on {fmtDateTime(signed.at)}.</p>}
              {canSignOff(s, me.id) && (
                <div className="mt-4 rounded-lg bg-slate-50 p-3" data-tour="sign-off">
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-1" checked={agreed.includes(s.id)} onChange={(e) => setAgreed(e.target.checked ? [...agreed, s.id] : agreed.filter((x) => x !== s.id))} />
                    I have {s.attendedIds?.includes(me.id) ? 'attended this session' : 'watched the recording'} and understand what I need to do.
                  </label>
                  <div className="mt-3 flex items-center gap-3">
                    <Button disabled={!agreed.includes(s.id)} onClick={() => signOffSession(s.id)}>Sign off</Button>
                    <span className="text-sm text-slate-600">Due {fmtDate(s.signOffDue)}</span>
                  </div>
                </div>
              )}
            </Card>
          )
        })}
      </div>
    </div>
  )
}

function TeamSessions({ me }: { me: User }) {
  const { db } = useDb()
  const [editing, setEditing] = useState<TrainingSession | 'new' | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const manage = can(me, 'training')
  const staff = new Set(visibleStaff(db, me).map((u) => u.id))
  const sessions = visibleSessions(db, me)
  const people = (s: TrainingSession) => s.invitedIds.filter((id) => staff.has(id))
  const count = (states: SignOffState[]) => sessions.reduce((n, s) => n + people(s).filter((id) => states.includes(signOffState(s, id))).length, 0)

  return (
    <div>
      <PageHeader title="Training sessions" subtitle="Who was invited, who attended and who has signed off." actions={manage && <Button onClick={() => setEditing('new')}>Add a session</Button>} />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat label="Sessions" value={sessions.length} />
        <Stat label="Waiting for sign-off" value={count(['due', 'missed'])} tone="warn" />
        <Stat label="Sign-off overdue" value={count(['overdue'])} tone={count(['overdue']) ? 'bad' : 'good'} hint="Each PAT has this on their task list" />
      </div>
      <div className="space-y-4">
        {sessions.map((s) => {
          const list = people(s)
          const signed = list.filter((id) => signOffState(s, id) === 'signed').length
          return (
            <Card key={s.id} title={s.topic} actions={
              <div className="flex gap-2">
                {manage && <Button variant="secondary" onClick={() => setEditing(s)}>{s.attendedIds ? 'Edit' : s.date <= localDate() ? 'Take attendance' : 'Edit'}</Button>}
                <Button variant="secondary" aria-expanded={open === s.id} data-tour="session-people" onClick={() => setOpen(open === s.id ? null : s.id)}>{open === s.id ? 'Hide people' : 'Show people'}</Button>
              </div>
            }>
              <div className="flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
                <span>{fmtDate(s.date)} at {s.startTime} with {s.trainer}</span>
                <span>{list.length} invited</span>
                {s.attendedIds && <span>{list.filter((id) => s.attendedIds!.includes(id)).length} attended</span>}
                {s.attendedIds && <span>{signed} signed off</span>}
                <Links s={s} />
              </div>
              {open === s.id && (
                <ul className="mt-4 grid gap-x-8 border-t border-slate-100 pt-3 text-sm sm:grid-cols-2">
                  {list.map((id) => {
                    const st = signOffState(s, id)
                    const at = s.signOffs.find((x) => x.userId === id)?.at
                    return <li key={id} className="flex items-center gap-3 py-1.5"><span className="flex-1">{userName(db, id)}</span>{at && <span className="text-xs text-slate-500">{fmtDateTime(at)}</span>}<Badge tone={tone[st]}>{SIGN_OFF_LABEL[st]}</Badge></li>
                  })}
                </ul>
              )}
            </Card>
          )
        })}
      </div>
      {editing && <SessionModal me={me} existing={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function SessionModal({ me, existing, onClose }: { me: User; existing: TrainingSession | null; onClose: () => void }) {
  const { db, saveTrainingSession } = useDb()
  const pats = db.users.filter((u) => u.role === 'pat' && (u.status === 'active' || u.status === 'onboarding'))
  const [f, setF] = useState<TrainingSession>(existing ?? {
    id: `ts-${Date.now()}`, topic: '', date: plusDays(localDate(), 7), startTime: '14:00', trainer: me.name, invitedIds: pats.map((u) => u.id), recordingUrl: '', materialsUrl: '', attendedIds: null, signOffs: [], signOffDue: plusDays(localDate(), 14), createdBy: me.id,
  })
  const [error, setError] = useState('')
  const set = (patch: Partial<TrainingSession>) => { setF((x) => ({ ...x, ...patch })); setError('') }
  const held = f.date <= localDate()
  return (
    <Modal open wide title={existing ? 'Edit training session' : 'Add a training session'} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault()
        if (!f.topic.trim() || !f.trainer.trim()) return setError('Add the topic and the trainer')
        if (!f.invitedIds.length) return setError('Invite at least one PAT')
        if (f.signOffDue < f.date) return setError('The sign-off date is before the session')
        if ([f.recordingUrl, f.materialsUrl].some((u) => u.trim() && !isLink(u.trim()))) return setError('Links start with https://')
        saveTrainingSession({ ...f, topic: f.topic.trim(), trainer: f.trainer.trim(), recordingUrl: f.recordingUrl.trim(), materialsUrl: f.materialsUrl.trim(), attendedIds: f.attendedIds?.filter((id) => f.invitedIds.includes(id)) ?? null })
        onClose()
      }}>
        <Field label="Topic"><Input id="session-topic" value={f.topic} onChange={(e) => set({ topic: e.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Date"><Input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} /></Field>
          <Field label="Time"><Input type="time" value={f.startTime} onChange={(e) => set({ startTime: e.target.value })} /></Field>
          <Field label="Trainer"><Input value={f.trainer} onChange={(e) => set({ trainer: e.target.value })} /></Field>
          <Field label="Sign off by"><Input type="date" value={f.signOffDue} onChange={(e) => set({ signOffDue: e.target.value })} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Recording link"><Input value={f.recordingUrl} onChange={(e) => set({ recordingUrl: e.target.value })} placeholder="https://" /></Field>
          <Field label="Materials link"><Input value={f.materialsUrl} onChange={(e) => set({ materialsUrl: e.target.value })} placeholder="https://" /></Field>
        </div>
        {held && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.attendedIds} onChange={(e) => set({ attendedIds: e.target.checked ? f.invitedIds : null })} /> Attendance has been taken</label>}
        <Field label="PATs" group>
          <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white text-left text-xs text-slate-500"><tr><th className="px-3 py-2 font-medium">Name</th><th className="px-3 py-2 font-medium">Invited</th>{f.attendedIds && <th className="px-3 py-2 font-medium">Attended</th>}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {pats.map((u) => (
                  <tr key={u.id}>
                    <td className="px-3 py-1.5">{u.name}</td>
                    <td className="px-3 py-1.5"><input type="checkbox" aria-label={`Invite ${u.name}`} checked={f.invitedIds.includes(u.id)} onChange={(e) => set({ invitedIds: e.target.checked ? [...f.invitedIds, u.id] : f.invitedIds.filter((x) => x !== u.id) })} /></td>
                    {f.attendedIds && <td className="px-3 py-1.5"><input type="checkbox" aria-label={`${u.name} attended`} disabled={!f.invitedIds.includes(u.id)} checked={f.attendedIds.includes(u.id)} onChange={(e) => set({ attendedIds: e.target.checked ? [...f.attendedIds!, u.id] : f.attendedIds!.filter((x) => x !== u.id) })} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Field>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit">Save session</Button></div>
      </form>
    </Modal>
  )
}
