import { useState } from 'react'
import { useDb } from '../store/db'
import { Badge, Button, Input, Modal } from './ui'

/** Management chooses which factors count, and adds any that are missing. */
export function RiskFactorsModal({ onClose }: { onClose: () => void }) {
  const { db, saveRiskFactor } = useDb()
  const [label, setLabel] = useState('')
  const [description, setDescription] = useState('')
  const taken = db.riskFactors.some((f) => f.label.toLowerCase() === label.trim().toLowerCase())
  return (
    <Modal open wide title="Risk factors" onClose={onClose}>
      <p className="mb-3 text-sm text-slate-600">These are the 13 high-risk factors in the PAT KPIs. Any one of them puts a student on the list. A disability, a long-term condition or a survey answer is never a risk factor.</p>
      <ul className="divide-y divide-slate-100 text-sm">
        {db.riskFactors.map((f) => (
          <li key={f.id} className="flex items-center gap-4 py-2.5">
            <input type="checkbox" id={`factor-${f.id}`} checked={f.active} onChange={(e) => saveRiskFactor({ ...f, active: e.target.checked })} />
            <label htmlFor={`factor-${f.id}`} className="flex-1"><span className="font-medium">{f.no ? `${f.no}. ` : ''}{f.label}</span><span className="block text-slate-600">{f.description}</span></label>
            {f.confidential && <Badge tone="purple">Confidential</Badge>}
            <Badge tone={f.source === 'automatic' ? 'blue' : 'slate'}>{f.source === 'automatic' ? 'Added automatically' : 'Recorded by staff'}</Badge>
          </li>
        ))}
      </ul>
      <form
        className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (label.trim().length < 3 || taken) return
          saveRiskFactor({ id: `rfx-${Date.now()}`, label: label.trim(), description: description.trim(), source: 'recorded', active: true })
          setLabel('')
          setDescription('')
        }}
      >
        <Input aria-label="New risk factor" placeholder="New risk factor" value={label} onChange={(e) => setLabel(e.target.value)} className="max-w-52" />
        <Input aria-label="Description" placeholder="What it means" value={description} onChange={(e) => setDescription(e.target.value)} className="max-w-64" />
        <Button type="submit" disabled={label.trim().length < 3 || taken}>Add</Button>
        {taken && <span className="self-center text-sm text-rose-600">Already in the list</span>}
      </form>
    </Modal>
  )
}
