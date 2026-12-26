import { HashRouter, Navigate, Route, Routes, useParams } from 'react-router-dom'
import { Layout } from './components/Layout'
import { can, canViewStaff, isTop } from './data/logic'
import { DashboardPage } from './pages/DashboardPage'
import { LoginPage } from './pages/LoginPage'
import { ModulePage } from './pages/ModulePage'
import { MyTrainingPage } from './pages/MyTrainingPage'
import { ProfilePage } from './pages/ProfilePage'
import { SettingsPage } from './pages/SettingsPage'
import { StaffDetailPage } from './pages/StaffDetailPage'
import { StaffPage } from './pages/StaffPage'
import { TrainingAdminPage } from './pages/TrainingAdminPage'
import { TrainingTrackerPage } from './pages/TrainingTrackerPage'
import { CallLogPage } from './pages/CallLogPage'
import { WellbeingPage } from './pages/WellbeingPage'
import { AtRiskPage } from './pages/AtRiskPage'
import { AttendancePage } from './pages/AttendancePage'
import { NonSubmissionsPage } from './pages/NonSubmissionsPage'
import { LsaPage } from './pages/LsaPage'
import { LeavePage } from './pages/LeavePage'
import { TasksPage } from './pages/TasksPage'
import { ProbationPage } from './pages/ProbationPage'
import { AuditIndexPage, AuditPackPage } from './pages/AuditPage'
import { AllocationBoardPage, AllocationPage } from './pages/AllocationPage'
import { GroupDetailPage } from './pages/GroupDetailPage'
import { GroupsPage } from './pages/GroupsPage'
import { ImportPage } from './pages/ImportPage'
import { IntakesPage } from './pages/IntakesPage'
import { StudentDetailPage } from './pages/StudentDetailPage'
import { StudentsPage } from './pages/StudentsPage'
import { AbsentPage } from './pages/AbsentPage'
import { CoverPage } from './pages/CoverPage'
import { JourneysPage } from './pages/JourneysPage'
import { KpiPage } from './pages/KpiPage'
import { WeeklyPage } from './pages/WeeklyPage'
import { SessionsPage } from './pages/SessionsPage'
import { StudentReportPage } from './pages/StudentReportPage'
import { StagesPage } from './pages/StagesPage'
import { ChecksPage } from './pages/ChecksPage'
import { SupportPage } from './pages/SupportPage'
import { JourneyProvider } from './demo/JourneyGuide'
import { DbProvider, useDb } from './store/db'

/** Remount the module page per module so quiz state resets between modules. */
function KeyedModulePage() {
  const { moduleId } = useParams()
  return <ModulePage key={moduleId} />
}

function AppRoutes() {
  const { me } = useDb()
  if (!me) return <Routes><Route path="demo" element={<JourneysPage standalone />} /><Route path="*" element={<LoginPage />} /></Routes>
  // Invited users are sent straight to profile setup on first sign-in.
  const firstRun = me.status === 'invited'
  const staff = canViewStaff(me.role)
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={firstRun ? <Navigate to="/profile" replace /> : <DashboardPage />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="training" element={<MyTrainingPage />} />
        <Route path="training/:moduleId" element={<KeyedModulePage />} />
        <Route path="groups" element={<GroupsPage />} />
        <Route path="groups/:id" element={<GroupDetailPage />} />
        <Route path="students" element={<StudentsPage />} />
        <Route path="call-log" element={<CallLogPage />} />
        <Route path="wellbeing" element={<WellbeingPage />} />
        <Route path="at-risk" element={<AtRiskPage />} />
        <Route path="non-submissions" element={<NonSubmissionsPage />} />
        <Route path="lsa" element={<LsaPage />} />
        <Route path="leave" element={<LeavePage />} />
        <Route path="tasks" element={<TasksPage />} />
        {isTop(me.role) && <Route path="probation" element={<ProbationPage />} />}
        {staff && <Route path="audit" element={<AuditIndexPage />} />}
        {can(me, 'allocation') && <Route path="allocation" element={<AllocationPage />} />}
        {can(me, 'allocation') && <Route path="allocation/:id" element={<AllocationBoardPage />} />}
        <Route path="audit/:id" element={<AuditPackPage />} />
        {can(me, 'attendance') && <Route path="attendance" element={<AttendancePage />} />}
        <Route path="absent" element={<AbsentPage />} />
        <Route path="stages" element={<StagesPage />} />
        <Route path="checks" element={<ChecksPage />} />
        <Route path="support" element={<SupportPage />} />
        <Route path="cover" element={<CoverPage />} />
        <Route path="kpis" element={<KpiPage />} />
        <Route path="weekly" element={<WeeklyPage />} />
        <Route path="sessions" element={<SessionsPage />} />
        <Route path="demo" element={<JourneysPage />} />
        <Route path="students/:id/report" element={<StudentReportPage />} />
        <Route path="students/:id" element={<StudentDetailPage />} />
        {staff && <Route path="intakes" element={<IntakesPage />} />}
        {can(me, 'academic') && <Route path="import" element={<ImportPage />} />}
        {staff && <Route path="staff" element={<StaffPage />} />}
        {staff && <Route path="staff/:id" element={<StaffDetailPage />} />}
        {staff && <Route path="staff/:id/edit" element={<ProfilePage />} />}
        {staff && <Route path="training-tracker" element={<TrainingTrackerPage />} />}
        {can(me, 'training') && <Route path="training-admin" element={<TrainingAdminPage />} />}
        {(can(me, 'settings') || isTop(me.role)) && <Route path="settings" element={<SettingsPage />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <DbProvider>
      <HashRouter>
        <JourneyProvider><AppRoutes /></JourneyProvider>
      </HashRouter>
    </DbProvider>
  )
}
