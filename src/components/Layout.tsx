import { useEffect, useMemo, useState } from 'react'
import { tasksFor } from '../data/tasks'
import { needsManager, probationRows } from '../data/probation'
import { patContactList } from '../data/absence'
import { canSignWeek } from '../data/weekly'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { campusName, can, canViewStaff, isTop } from '../data/logic'
import { ROLE_LABEL } from '../data/types'
import { useDb } from '../store/db'
import { Avatar, cx } from './ui'

interface NavGroup {
  label: string
  items: NavItem[]
}

interface NavItem {
  to: string
  label: string
  icon: string
  show: boolean
  soon?: boolean
  badge?: number
}

export function Layout() {
  const { db, me, logout } = useDb()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  const urgent = useMemo(() => {
    if (!me) return 0
    const today = new Date().toISOString().slice(0, 10)
    return tasksFor(db, me).filter((t) => t.due && t.due <= today).length
  }, [db, me])
  const probationDue = useMemo(() => (me && isTop(me.role) ? probationRows(db).filter(needsManager).length : 0), [db, me])
  const toContact = useMemo(() => (me?.role === 'pat' ? patContactList(db, me).filter((r) => r.status !== 'due_next').length : 0), [db, me])
  const weekToSign = useMemo(() => (me ? db.weeklyReports.filter((r) => canSignWeek(db, r, me)).length : 0), [db, me])
  if (!me) return null

  const pat = me.role === 'pat'
  const staff = canViewStaff(me.role)
  const nav: NavGroup[] = [
    {
      label: 'Every day',
      items: [
        { to: '/', label: 'Dashboard', icon: '▦', show: true },
        { to: '/tasks', label: 'My tasks', icon: '☑', show: true, badge: urgent },
        { to: '/absent', label: pat ? 'Contact absent students' : 'Absent students', icon: '☏', show: true, badge: toContact },
        { to: '/call-log', label: pat ? 'Call log' : 'Call logs', icon: '☎', show: true },
        { to: '/kpis', label: 'KPI dashboard', icon: '◎', show: true },
      ],
    },
    {
      label: 'Students',
      items: [
        { to: '/students', label: pat ? 'My students' : 'All students', icon: '🎓', show: true },
        { to: '/groups', label: pat ? 'My groups' : 'Groups', icon: '▤', show: true },
        { to: '/at-risk', label: 'At-risk students', icon: '⚠', show: true },
        { to: '/stages', label: 'Attendance stages', icon: '≡', show: true },
        { to: '/checks', label: 'Checks and tutorials', icon: '✔', show: true },
        { to: '/support', label: 'Support and referrals', icon: '⚑', show: true },
        { to: '/wellbeing', label: 'Wellbeing', icon: '♥', show: true },
        { to: '/non-submissions', label: 'Non-submissions', icon: '✉', show: true },
        { to: '/lsa', label: 'LSAs', icon: '✍', show: true },
      ],
    },
    {
      label: pat ? 'Me' : 'PAT team',
      items: [
        { to: '/staff', label: 'Staff', icon: '👥', show: staff },
        { to: '/weekly', label: 'Weekly check', icon: '☷', show: staff, badge: weekToSign },
        { to: '/cover', label: 'Temporary cover', icon: '⇆', show: true },
        { to: '/leave', label: 'Leave', icon: '✈', show: true },
        { to: '/sessions', label: 'Training sessions', icon: '▷', show: true },
        { to: '/training', label: 'Training modules', icon: '✎', show: pat || me.role === 'lead' },
        { to: '/training-tracker', label: 'Training tracker', icon: '✓', show: staff },
        { to: '/probation', label: 'Probation', icon: '⏳', show: isTop(me.role), badge: probationDue },
        { to: '/profile', label: 'My profile', icon: '☺', show: true },
        { to: staff ? '/audit' : '/audit/me', label: staff ? 'Export PAT records' : 'My record', icon: '⤓', show: true },
      ],
    },
    {
      label: 'Set up',
      items: [
        { to: '/allocation', label: 'PAT allocation', icon: '⇄', show: can(me, 'allocation') },
        { to: '/intakes', label: 'Intakes', icon: '◷', show: staff },
        { to: '/import', label: 'Import data', icon: '⇪', show: can(me, 'academic') },
        { to: '/attendance', label: 'Attendance upload', icon: '▥', show: can(me, 'attendance') },
        { to: '/training-admin', label: 'Training content', icon: '⚙', show: can(me, 'training') },
        { to: '/settings', label: 'Settings', icon: '☰', show: can(me, 'settings') || isTop(me.role) },
      ],
    },
  ]

  return (
    <div className="min-h-screen lg:flex">
      <aside
        className={cx(
          'print:hidden',
          'fixed inset-y-0 left-0 z-40 w-64 transform overflow-y-auto border-r border-slate-200 bg-white transition lg:sticky lg:top-0 lg:h-screen lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-16 items-center gap-2 border-b border-slate-100 px-5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 font-bold text-white">P</span>
          <div>
            <div className="font-semibold leading-tight">PATops</div>
            <div className="text-xs text-slate-500">PAT team</div>
          </div>
        </div>
        <nav className="p-3">
          {nav.map((group) => ({ ...group, items: group.items.filter((n) => n.show) })).filter((group) => group.items.length).map((group) => (
          <div key={group.label} className="mb-4 space-y-0.5">
            <div className="px-3 pb-1 text-xs text-slate-500">{group.label}</div>
            {group.items.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.to === '/'}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  cx(
                    'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium',
                    isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100',
                  )
                }
              >
                <span className="w-4 text-center">{n.icon}</span>
                <span className="flex-1">{n.label}</span>
                {!!n.badge && <span className="rounded-full bg-rose-500 px-1.5 text-xs font-semibold text-white tabular-nums">{n.badge}</span>}
              </NavLink>
            ))}
          </div>
          ))}
        </nav>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden" onClick={() => setOpen(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="print:hidden flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
          <button className="rounded p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
            ☰
          </button>
          <div className="hidden text-sm text-slate-500 sm:block">
            Demo with made-up data, stored in this browser only
          </div>
          <div className="flex items-center gap-3">
            <Link to="/demo" className="hidden text-sm font-medium text-brand-600 hover:underline sm:block">Guided journeys</Link>
            <div className="text-right">
              <div className="text-sm font-medium">{me.name}</div>
              <div className="text-xs text-slate-500">
                {ROLE_LABEL[me.role]}, {campusName(db, me.campusId)}
              </div>
            </div>
            <Avatar name={me.name} />
            <button
              onClick={() => {
                logout()
                navigate('/')
              }}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
            >
              Switch user
            </button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
