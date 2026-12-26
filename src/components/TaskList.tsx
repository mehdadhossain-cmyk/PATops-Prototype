import { useState } from 'react'
import { Link } from 'react-router-dom'
import { fmtDate } from '../data/logic'
import { type Bucket, BUCKET_LABEL, bucketOf, canEditTask, SOURCE_LABEL, type Task, type TaskSource } from '../data/tasks'
import type { AssignedTask } from '../data/types'
import { useDb } from '../store/db'
import { TaskModal } from './TaskModal'
import { Badge, cx } from './ui'

const sourceTone: Record<TaskSource, 'slate' | 'blue' | 'green' | 'amber' | 'red' | 'purple'> = {
  absence: 'red',
  support: 'blue',
  training: 'purple', profile: 'purple', call_log: 'blue', wellbeing: 'green', at_risk: 'red', non_submission: 'amber', lsa: 'blue', leave: 'slate', assigned: 'purple', probation: 'red', team: 'slate', weekly: 'amber', escalation: 'red',
}

const bucketStyle: Record<Bucket, string> = {
  overdue: 'text-rose-600',
  today: 'text-amber-700',
  week: 'text-slate-700',
  later: 'text-slate-500',
  undated: 'text-slate-500',
}

/** Tasks grouped by when they're due. Assigned tasks can be ticked off here; others link to where the work is done. */
export function TaskList({ tasks, limit, compact }: { tasks: Task[]; limit?: number; compact?: boolean }) {
  const { db, me, toggleTaskDone } = useDb()
  const [editing, setEditing] = useState<AssignedTask | null>(null)
  const today = new Date().toISOString().slice(0, 10)
  const order: Bucket[] = ['overdue', 'today', 'week', 'later', 'undated']
  let shown = 0
  return (
    <div className="space-y-4">
      {order.map((b) => {
        const list = tasks.filter((t) => bucketOf(t, today) === b)
        if (list.length === 0 || (limit !== undefined && shown >= limit)) return null
        const visible = limit !== undefined ? list.slice(0, limit - shown) : list
        shown += visible.length
        return (
          <section key={b}>
            <h3 className={cx('mb-1 text-xs font-semibold', bucketStyle[b])}>
              {BUCKET_LABEL[b]} <span className="text-slate-400">({list.length})</span>
            </h3>
            <ul className="divide-y divide-slate-100">
              {visible.map((t) => (
                <li key={t.id} data-tour={t.id.startsWith('so-') ? 'task-sign-off' : undefined} className="flex items-start gap-3 py-2">
                  {t.assignedTaskId ? (
                    <input type="checkbox" aria-label={`Mark "${t.title}" done`} className="mt-1 h-4 w-4 shrink-0" onChange={() => toggleTaskDone(t.assignedTaskId!, true)} />
                  ) : (
                    <span className={cx('mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full', b === 'overdue' ? 'bg-rose-500' : b === 'today' ? 'bg-amber-400' : 'bg-slate-300')} />
                  )}
                  <div className="min-w-0 flex-1">
                    <Link to={t.link} className="text-sm font-medium text-slate-800 hover:text-brand-600">{t.title}</Link>
                    {!compact && t.detail && <div className="truncate text-xs text-slate-500">{t.detail}</div>}
                  </div>
                  {(() => {
                    const a = t.assignedTaskId ? db.assignedTasks.find((x) => x.id === t.assignedTaskId) : undefined
                    return a && me && canEditTask(me, a) ? <button type="button" onClick={() => setEditing(a)} className="text-xs text-brand-600 hover:underline">Edit</button> : null
                  })()}
                  <Badge tone={sourceTone[t.source]}>{t.detail === 'Personal reminder' ? 'Reminder' : SOURCE_LABEL[t.source]}</Badge>
                  <span className={cx('w-24 shrink-0 text-right text-xs tabular-nums', bucketStyle[b])}>{t.due ? fmtDate(t.due) : '—'}</span>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      {editing && <TaskModal key={editing.id} personal={editing.personal} task={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
