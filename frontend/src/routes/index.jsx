import { Outlet, createBrowserRouter } from 'react-router-dom'
import { ROLES } from '../constants'
import { RedirectIfAuthenticated, RequireAuth } from './guards'
import { DashboardShell, RoleHomeRedirect } from './DashboardShell'
import { ToastContainer } from '../components/ui'
import { LoginPage } from '../features/auth/LoginPage'
import { RegisterPage } from '../features/auth/RegisterPage'
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage'
import { HodDashboard } from '../pages/HodDashboard'
import { FacultyDashboard } from '../pages/FacultyDashboard'
import { StudentDashboard } from '../pages/StudentDashboard'
import { NotFoundPage } from '../pages/NotFoundPage'
import PlaceholderPage from '../pages/PlaceholderPage'
import { DepartmentsPage } from '../features/departments/DepartmentsPage'
import { ExamsPage } from '../features/exams/ExamsPage'
import { QuestionsPage } from '../features/questions/QuestionsPage'
import { PaperPage } from '../features/papers/PaperPage'
import { StudentExamsPage } from '../features/attempts/StudentExamsPage'
import { ExamAttemptPage } from '../features/attempts/ExamAttemptPage'
import { StudentResultsPage } from '../features/results/StudentResultsPage'
import { ExamResultsPage } from '../features/results/ExamResultsPage'
import { MonitoringPage } from '../features/monitoring/MonitoringPage'
import { NotificationsInboxPage } from '../features/notifications/NotificationsInboxPage'
import { AuditLogsPage } from '../features/audit/AuditLogsPage'
import { StudentsPage } from '../features/students/StudentsPage'
import { MyStudentsPage } from '../features/students/MyStudentsPage'
import { FacultyPage } from '../features/faculty/FacultyPage'

/** Keeps navigation honest while later phases are still being built. */
const todo = (title, description, phase) => (
  <PlaceholderPage title={title} description={description} phase={phase} />
)

export const router = createBrowserRouter([
  {
    element: (
      <>
        <Outlet />
        <ToastContainer />
      </>
    ),
    children: [
      /* ---------------- Public ---------------- */
      {
        element: <RedirectIfAuthenticated />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/register', element: <RegisterPage /> },
          { path: '/forgot-password', element: <ForgotPasswordPage /> },
        ],
      },

      /* ---------------- Authenticated ---------------- */
      {
        element: <RequireAuth />,
        children: [
          {
            element: <DashboardShell />,
            children: [
              { index: true, element: <RoleHomeRedirect /> },
              {
                path: 'profile',
                element: todo('Profile', 'Update your contact details and password.', 'Phase 2'),
              },
              // Every role has an inbox — the backend scopes it to whoever is
              // signed in, and only students are ever fanned out to today.
              { path: 'notifications', element: <NotificationsInboxPage /> },

              /* ---- HOD only ---- */
              {
                element: <RequireAuth roles={[ROLES.HOD]} />,
                children: [
                  { path: 'hod', element: <HodDashboard /> },
                  { path: 'hod/students', element: <StudentsPage /> },
                  { path: 'hod/faculty', element: <FacultyPage /> },
                  {
                    path: 'hod/departments',
                    element: <DepartmentsPage />,
                  },
                  {
                    path: 'hod/exams',
                    element: <ExamsPage />,
                  },
                  {
                    path: 'hod/exams/:examId/paper',
                    element: <PaperPage />,
                  },
                  {
                    path: 'hod/questions',
                    element: <QuestionsPage />,
                  },
                  { path: 'hod/results', element: <ExamResultsPage /> },
                  { path: 'hod/results/:examId', element: <ExamResultsPage /> },
                  { path: 'hod/monitoring', element: <MonitoringPage /> },
                  { path: 'hod/monitoring/:examId', element: <MonitoringPage /> },
                  { path: 'hod/audit-logs', element: <AuditLogsPage /> },
                ],
              },

              /* ---- Faculty only ---- */
              {
                element: <RequireAuth roles={[ROLES.FACULTY]} />,
                children: [
                  { path: 'faculty', element: <FacultyDashboard /> },
                  {
                    path: 'faculty/exams',
                    element: <ExamsPage />,
                  },
                  {
                    path: 'faculty/exams/:examId/paper',
                    element: <PaperPage />,
                  },
                  {
                    path: 'faculty/questions',
                    element: <QuestionsPage />,
                  },
                  { path: 'faculty/results', element: <ExamResultsPage /> },
                  { path: 'faculty/results/:examId', element: <ExamResultsPage /> },
                  { path: 'faculty/monitoring', element: <MonitoringPage /> },
                  { path: 'faculty/monitoring/:examId', element: <MonitoringPage /> },
                  { path: 'faculty/students', element: <MyStudentsPage /> },
                ],
              },

              /* ---- Student only ---- */
              {
                element: <RequireAuth roles={[ROLES.STUDENT]} />,
                children: [
                  { path: 'student', element: <StudentDashboard /> },
                  { path: 'student/exams', element: <StudentExamsPage /> },
                  { path: 'student/results', element: <StudentResultsPage /> },
                  // Kept so old links and bookmarks still land somewhere real.
                  { path: 'student/notifications', element: <NotificationsInboxPage /> },
                ],
              },

              /* ---- Unknown signed-in path ---- */
              { path: '*', element: <NotFoundPage /> },
            ],
          },

          /*
           * The examination room deliberately sits OUTSIDE the dashboard
           * shell: no sidebar, no nav links, nothing to click away to while
           * the clock is running (PRD 8.9 — distraction-free environment).
           */
          {
            element: <RequireAuth roles={[ROLES.STUDENT]} />,
            children: [{ path: 'student/exams/:examId/attempt', element: <ExamAttemptPage /> }],
          },
        ],
      },

      /* ---- Signed-out unknown path ---- */
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])

export default router
