import { useState } from 'react'
import { Link } from 'react-router-dom'
import { EscalationTable } from '../components/Escalations'
import { SfeModal, SfeTable, SupportModal, SupportTable } from '../components/Support'
import { Badge, Button, Card, Empty, PageHeader, Select, Stat, Tabs } from '../components/ui'
import { localDate } from '../data/dates'
import { fmtDate, studentName, userName } from '../data/logic'
import { isEscalationOpen, isReferralOverdue, recipientLabel, visibleEscalations, visibleResults, visibleSfe, visibleSupport } from '../data/support'
import { RETENTION_OUTCOME_LABEL, SUPPORT_RECEIVED_LABEL, SUPPORT_TYPE_LABEL, type SupportType } from '../data/types'
import { downloadExcel } from '../lib/excel'
import { useDb } from '../store/db'

type Tab = 'support' | 'escalations' | 'sfe' | 'results'
type Show = 'open' | 'overdue' | 'all'

export function SupportPage() {
  const { db, me } = useDb()
  const [tab, setTab] = useState<Tab>('support')
  const [show, setShow] = useState<Show>('open')
  const [type, setType] = useState<SupportType | ''>('')
  const [adding, setAdding] = useState<'support' | 'referral' | 'sfe' | null>(null)
  if (!me) return null
  const support = visibleSupport(db, me)
  const sfe = visibleSfe(db, me)
  const results = visibleResults(db, me)
  const escalations = visibleEscalations(db, me)
  const referrals = support.filter((r) => r.type === 'referral')
  const overdue = support.filter((r) => isReferralOverdue(r))
  const sfeOpen = sfe.filter((r) => !r.resolvedOn)
  const rows = support.filter((r) => (!type || r.type === type) && (show === 'all' || (show === 'overdue' ? isReferralOverdue(r) : !r.completedOn)))
    .sort((a, b) => Number(isReferralOverdue(b)) - Number(isReferralOverdue(a)) || b.offeredOn.localeCompare(a.offeredOn))
  const name = (id: string) => { const s = db.students.find((x) => x.id === id); return s ? studentName(s) : '' }

  const exportAll = () => downloadExcel(`support-${localDate()}.xlsx`, [
    { name: 'Support and referrals', columns: ['Student', 'Type', 'Department', 'Offered', 'Status', 'Reason', 'Responsible', 'Due', 'Completed', 'Result'], rows: support.map((r) => [name(r.studentId), SUPPORT_TYPE_LABEL[r.type], r.department, r.offeredOn, SUPPORT_RECEIVED_LABEL[r.received], r.reason, r.personResponsible || userName(db, r.createdBy), r.dueDate, r.completedOn, r.result]) },
    { name: 'Escalations', columns: ['Student', 'Date', 'Escalated to', 'Reason', 'Decision needed by', 'Decision', 'Decided by', 'Decided on', 'Escalated by'], rows: escalations.map((e) => [name(e.studentId), e.escalatedOn, recipientLabel(db, e), e.reason, e.decisionDue, e.decision, e.decidedBy ? userName(db, e.decidedBy) : '', e.decidedAt ? localDate(e.decidedAt) : '', userName(db, e.createdBy)]) },
    { name: 'Student Finance', columns: ['Student', 'Outstanding', 'Last contact', 'Next action', 'Next action date', 'Completed'], rows: sfe.map((r) => [name(r.studentId), r.outstanding, r.lastContact, r.nextAction, r.nextActionDate, r.resolvedOn]) },
    { name: 'Retention results', columns: ['Student', 'Result', 'Date', 'Reason', 'Recorded by'], rows: results.map((r) => [name(r.studentId), RETENTION_OUTCOME_LABEL[r.outcome], r.date, r.reason, userName(db, r.recordedBy)]) },
  ])

  return (
    <div>
      <PageHeader
        title="Support and referrals"
        subtitle="What support was offered, whether the student received it, and what still needs chasing."
        actions={
          <>
            <Button variant="secondary" onClick={exportAll}>Export to Excel</Button>
            {tab === 'sfe' ? <Button onClick={() => setAdding('sfe')}>Add Student Finance follow-up</Button> : (
              <>
                <Button variant="secondary" onClick={() => setAdding('support')}>Record support</Button>
                <Button onClick={() => setAdding('referral')}>Refer a student</Button>
              </>
            )}
          </>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4" data-tour="support-stats">
        <Stat label="Open referrals" value={referrals.filter((r) => !r.completedOn).length} hint={`${referrals.length} in total`} />
        <Stat label="Overdue referrals" value={overdue.length} tone={overdue.length ? 'bad' : 'good'} />
        <Stat label="Student Finance to follow up" value={sfeOpen.length} tone={sfeOpen.some((r) => r.nextActionDate && r.nextActionDate < localDate()) ? 'warn' : 'default'} />
        <Stat label="Students retained" value={results.filter((r) => r.outcome === 'retained').length} tone="good" hint={`Of ${results.length} results recorded`} />
      </div>
      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Tabs value={tab} onChange={setTab} options={[{ value: 'support', label: 'Support and referrals' }, { value: 'escalations', label: `Escalations (${escalations.filter(isEscalationOpen).length} open)` }, { value: 'sfe', label: 'Student Finance' }, { value: 'results', label: 'Retention results' }]} />
          {tab === 'support' && (
            <>
              <Select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value as Show)} className="sm:w-auto!"><option value="open">Open</option><option value="overdue">Overdue referrals</option><option value="all">All</option></Select>
              <Select aria-label="Type" value={type} onChange={(e) => setType(e.target.value as SupportType | '')} className="sm:w-auto!"><option value="">All types</option>{(Object.keys(SUPPORT_TYPE_LABEL) as SupportType[]).map((t) => <option key={t} value={t}>{SUPPORT_TYPE_LABEL[t]}</option>)}</Select>
            </>
          )}
        </div>
        {tab === 'support' && <SupportTable rows={rows.slice(0, 60)} showStudent />}
        {tab === 'support' && rows.length > 60 && <p className="mt-3 text-sm text-slate-500">Showing 60 of {rows.length}. Export to Excel for the full list.</p>}
        {tab === 'escalations' && <EscalationTable rows={escalations.slice(0, 60)} showStudent />}
        {tab === 'sfe' && <SfeTable rows={sfeOpen} showStudent />}
        {tab === 'results' && (results.length === 0 ? <Empty>No results recorded yet.</Empty> : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500"><tr className="border-b border-slate-100"><th className="py-2 pr-4 font-medium">Student</th><th className="py-2 pr-4 font-medium">Result</th><th className="py-2 pr-4 font-medium">Date</th><th className="py-2 pr-4 font-medium">Reason</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {results.slice(0, 60).map((r) => (
                <tr key={r.id}><td className="py-2.5 pr-4"><Link to={`/students/${r.studentId}`} className="font-medium hover:text-brand-600">{name(r.studentId)}</Link></td><td className="py-2.5 pr-4"><Badge tone={r.outcome === 'retained' ? 'green' : r.outcome === 'withdrawn' ? 'red' : 'amber'}>{RETENTION_OUTCOME_LABEL[r.outcome]}</Badge></td><td className="py-2.5 pr-4 whitespace-nowrap">{fmtDate(r.date)}</td><td className="py-2.5 pr-4">{r.reason}</td></tr>
              ))}
            </tbody>
          </table>
        ))}
      </Card>
      {(adding === 'support' || adding === 'referral') && <SupportModal initialType={adding === 'referral' ? 'referral' : 'one_to_one'} onClose={() => setAdding(null)} />}
      {adding === 'sfe' && <SfeModal onClose={() => setAdding(null)} />}
    </div>
  )
}
