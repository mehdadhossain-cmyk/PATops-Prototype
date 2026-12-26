import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { fmtDay } from '../components/Absence'
import { Badge, Button, Card, ConfirmButton, Empty, Field, Input, PageHeader, Select } from '../components/ui'
import { isCoverActive, localDate, plusDays } from '../data/dates'
import { can, fmtSchedule, groupStudents, userName } from '../data/logic'
import { coverClashes } from '../data/cover'
import { leaveWithoutCover } from '../data/support'
import type { TempCover, User } from '../data/types'
import { useDb } from '../store/db'

export function CoverPage() {
  const { db, me, endTempCover } = useDb()
  const [params, setParams] = useSearchParams()
  if (!me) return null
  const arrange = me.role === 'lead' || can(me, 'allocation')
  const campusOf = (c: TempCover) => db.groups.find((g) => g.id === c.groupId)
  const covers = db.tempCovers
    .filter((c) => (me.role === 'pat' ? c.coverPatId === me.id || campusOf(c)?.patId === me.id : me.role !== 'lead' || campusOf(c)?.campusId === me.campusId))
    .sort((a, b) => b.fromDate.localeCompare(a.fromDate))
  const today = localDate()
  const uncovered = arrange ? leaveWithoutCover(db, me.role === 'lead' ? me.campusId : null) : []
  const state = (c: TempCover): [string, 'green' | 'blue' | 'slate'] => (isCoverActive(c, today) ? ['Active now', 'green'] : c.endedAt || c.toDate < today ? ['Ended', 'slate'] : ['Starts later', 'blue'])

  return (
    <div>
      <PageHeader title="Temporary cover" subtitle="Give a group to another PAT for set dates. They can see and update those students only between the dates, and absent students go to their list." />
      {uncovered.length > 0 && (
        <Card title="PATs on leave with classes not covered" className="mb-5">
          <ul className="divide-y divide-slate-100" data-tour="uncovered">
            {uncovered.map(({ leave, sessions }) => {
              const groups = [...new Set(sessions.map((s) => s.groupId))]
              return (
                <li key={leave.id} className="py-3 text-sm">
                  <div className="mb-2"><span className="font-medium">{userName(db, leave.requesterId)}</span> is away {fmtDay(leave.startDate)} to {fmtDay(leave.endDate)}</div>
                  <ul className="space-y-2">
                    {groups.map((id) => {
                      const g = db.groups.find((x) => x.id === id)!
                      const dates = sessions.filter((s) => s.groupId === id).map((s) => fmtDay(s.date))
                      return (
                        <li key={id} className="flex flex-wrap items-center gap-3">
                          <span className="w-44">{g.code}</span>
                          <span className="flex-1 text-slate-600">{dates.length} class{dates.length === 1 ? '' : 'es'}: {dates.join(', ')}</span>
                          <Button data-tour="arrange-cover" onClick={() => setParams({ group: id, from: leave.startDate < today ? today : leave.startDate, to: leave.endDate })}>Arrange cover</Button>
                        </li>
                      )
                    })}
                  </ul>
                </li>
              )
            })}
          </ul>
        </Card>
      )}
      {arrange && <CoverForm key={params.toString()} me={me} group={params.get('group') ?? ''} from={params.get('from') ?? today} to={params.get('to') ?? plusDays(today, 4)} onDone={() => setParams({})} />}
      <Card title={me.role === 'pat' ? 'Cover you are part of' : 'All temporary cover'} className="mt-5">
        {covers.length === 0 ? <Empty>No temporary cover yet.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-tour="cover-list">
              <thead className="text-left text-xs text-slate-500">
                <tr className="border-b border-slate-100"><th className="py-2 pr-4 font-medium">Group</th><th className="py-2 pr-4 font-medium">Usual PAT</th><th className="py-2 pr-4 font-medium">Covered by</th><th className="py-2 pr-4 font-medium">Dates</th><th className="py-2 pr-4 font-medium">Reason</th><th className="py-2 pr-4 font-medium">Access</th><th /></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {covers.map((c) => {
                  const g = campusOf(c)
                  const [label, tone] = state(c)
                  return (
                    <tr key={c.id}>
                      <td className="py-2.5 pr-4"><Link to={`/groups/${c.groupId}`} className="text-brand-700 hover:underline">{g?.code}</Link></td>
                      <td className="py-2.5 pr-4">{userName(db, g?.patId ?? null)}</td>
                      <td className="py-2.5 pr-4 font-medium">{userName(db, c.coverPatId)}</td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">{fmtDay(c.fromDate)} to {fmtDay(c.toDate)}</td>
                      <td className="py-2.5 pr-4">{c.reason}</td>
                      <td className="py-2.5 pr-4"><Badge tone={tone}>{label}</Badge></td>
                      <td className="py-2.5 text-right">{arrange && !c.endedAt && c.toDate >= today && <ConfirmButton link label="End cover" confirmLabel="End this cover now?" yesLabel="Yes, end it" onConfirm={() => endTempCover(c.id)} />}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

function CoverForm({ me, group, from, to, onDone }: { me: User; group: string; from: string; to: string; onDone: () => void }) {
  const { db, addTempCover } = useDb()
  const [groupId, setGroupId] = useState(group)
  const [patId, setPatId] = useState('')
  const [fromDate, setFrom] = useState(from)
  const [toDate, setTo] = useState(to)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const groups = db.groups.filter((g) => g.patId && (me.role !== 'lead' || g.campusId === me.campusId)).sort((a, b) => a.code.localeCompare(b.code))
  const g = db.groups.find((x) => x.id === groupId)
  const pats = g ? db.users.filter((u) => u.role === 'pat' && u.status === 'active' && u.campusId === g.campusId && u.id !== g.patId)
    .map((u) => ({ u, clashes: coverClashes(db, u.id, g, fromDate, toDate) })).sort((a, b) => a.clashes.length - b.clashes.length || a.u.name.localeCompare(b.u.name)) : []
  const chosen = pats.find((p) => p.u.id === patId)

  return (
    <Card title="Arrange cover">
      <form
        className="space-y-4"
        data-tour="cover-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!groupId) return setError('Choose a group')
          if (!patId) return setError('Choose the PAT who will cover')
          if (toDate < fromDate) return setError('The end date is before the start date')
          if (toDate < localDate()) return setError('The dates are in the past')
          if (db.tempCovers.some((c) => c.groupId === groupId && !c.endedAt && c.fromDate <= toDate && fromDate <= c.toDate)) return setError('This group already has cover on some of these dates')
          addTempCover({ groupId, coverPatId: patId, fromDate, toDate, reason: reason.trim() })
          setSaved(`${chosen?.u.name} now covers ${g?.code}. Access ends automatically after ${fmtDay(toDate)}.`)
          setError('')
          setPatId('')
          setGroupId('')
          setReason('')
          if (group) setTimeout(onDone, 6000)
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Group" hint={g ? `${userName(db, g.patId)}, ${groupStudents(db, g.id).length} students, ${fmtSchedule(g)}` : undefined}>
            <Select id="cover-group" value={groupId} onChange={(e) => { setGroupId(e.target.value); setPatId(''); setError(''); setSaved('') }}><option value="">Choose a group</option>{groups.map((x) => <option key={x.id} value={x.id}>{x.code}</option>)}</Select>
          </Field>
          <Field label="From"><Input type="date" value={fromDate} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><Input type="date" value={toDate} onChange={(e) => setTo(e.target.value)} /></Field>
          <Field label="Covering PAT">
            <Select id="cover-pat" value={patId} disabled={!g} onChange={(e) => { setPatId(e.target.value); setError('') }}>
              <option value="">Choose a PAT</option>
              {pats.map(({ u, clashes }) => <option key={u.id} value={u.id}>{u.name}{clashes.length ? ` (${clashes.length} clash${clashes.length === 1 ? '' : 'es'})` : ' (free)'}</option>)}
            </Select>
          </Field>
        </div>
        {!!chosen?.clashes.length && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{chosen.u.name}: {chosen.clashes.join('; ')}</p>}
        <Field label="Reason"><Input id="cover-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Sick leave" className="max-w-md" /></Field>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        {saved && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900" role="status">{saved}</p>}
        <Button type="submit" data-tour="save-cover">Save cover</Button>
      </form>
    </Card>
  )
}
