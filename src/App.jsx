import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './context/AuthContext.jsx'
import { Loading } from './components/Loading.jsx'
import { lazy, Suspense, useEffect } from 'react'
import DashboardLayout from './pages/DashboardLayout.jsx'

// Each page is its own chunk, so the first load only downloads what that page
// needs. After the first paint the console pages are preloaded in the
// background, so navigating between them stays instant.
const pages = {
  Home: () => import('./pages/public/Home.jsx'),
  PublicEvents: () => import('./pages/public/PublicEvents.jsx'),
  PublicEventDetail: () => import('./pages/public/PublicEventDetail.jsx'),
  RolePortal: () => import('./pages/public/RolePortal.jsx'),
  EventRegister: () => import('./pages/public/EventRegister.jsx'),
  PublicDraws: () => import('./pages/public/PublicDraws.jsx'),
  PublicBoxer: () => import('./pages/public/PublicBoxer.jsx'),
  Login: () => import('./pages/Login.jsx'),
  PromoterDashboard: () => import('./pages/promoter/Dashboard.jsx'),
  EventList: () => import('./pages/promoter/EventList.jsx'),
  EventCreate: () => import('./pages/promoter/EventCreate.jsx'),
  EventDetail: () => import('./pages/promoter/EventDetail.jsx'),
  Draws: () => import('./pages/promoter/Draws.jsx'),
  WeighIn: () => import('./pages/promoter/WeighIn.jsx'),
  Results: () => import('./pages/promoter/Results.jsx'),
  EventReport: () => import('./pages/promoter/EventReport.jsx'),
  Registrations: () => import('./pages/promoter/Registrations.jsx'),
  ProBoxersAdmin: () => import('./pages/promoter/ProBoxersAdmin.jsx'),
  Users: () => import('./pages/promoter/Users.jsx'),
  Settings: () => import('./pages/Settings.jsx'),
}

const Home = lazy(pages.Home)
const PublicEvents = lazy(pages.PublicEvents)
const PublicEventDetail = lazy(pages.PublicEventDetail)
const RolePortal = lazy(pages.RolePortal)
const EventRegister = lazy(pages.EventRegister)
const PublicDraws = lazy(pages.PublicDraws)
const PublicBoxer = lazy(pages.PublicBoxer)
const Login = lazy(pages.Login)
const PromoterDashboard = lazy(pages.PromoterDashboard)
const EventList = lazy(pages.EventList)
const EventCreate = lazy(pages.EventCreate)
const EventDetail = lazy(pages.EventDetail)
const Draws = lazy(pages.Draws)
const WeighIn = lazy(pages.WeighIn)
const Results = lazy(pages.Results)
const EventReport = lazy(pages.EventReport)
const Registrations = lazy(pages.Registrations)
const ProBoxersAdmin = lazy(pages.ProBoxersAdmin)
const Users = lazy(pages.Users)
const Settings = lazy(pages.Settings)

const CONSOLE_PAGES = ['EventList', 'EventDetail', 'Draws', 'WeighIn', 'Results', 'EventReport', 'PromoterDashboard', 'Registrations']

function usePreloadConsole(user) {
  useEffect(() => {
    if (!user) return
    const run = () => CONSOLE_PAGES.forEach((name) => pages[name]().catch(() => {}))
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1200))
    const handle = idle(run)
    return () => (window.cancelIdleCallback ? window.cancelIdleCallback(handle) : clearTimeout(handle))
  }, [user])
}

function ProtectedRoute({ children, roles }) {
  const { user, loading } = useAuth()
  if (loading) return <Loading />
  if (!user) return <Navigate to="/login" replace />
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />
  return children
}

function LoginRoute() {
  const { user, loading } = useAuth()
  if (loading) return <Loading />
  if (user) return <Navigate to="/app" replace />
  return <Login />
}

export default function App() {
  const { user } = useAuth()
  usePreloadConsole(user)
  return (
    <Suspense fallback={<Loading />}>
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/events" element={<PublicEvents />} />
      <Route path="/events/:id" element={<PublicEventDetail />} />
      <Route path="/boxer/:id" element={<PublicBoxer />} />
      <Route path="/draws/:token" element={<PublicDraws />} />
      <Route path="/portal/:token" element={<RolePortal />} />
      <Route path="/register/:token" element={<EventRegister />} />
      <Route path="/login" element={<LoginRoute />} />

      <Route
        path="/app"
        element={
          <ProtectedRoute>
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<RoleHome />} />

        <Route path="events" element={<EventList />} />
        <Route path="events/new" element={<ProtectedRoute roles={['promoter']}><EventCreate /></ProtectedRoute>} />
        <Route path="events/:id" element={<EventDetail />} />
        <Route path="events/:id/weigh-in" element={<WeighIn />} />
        <Route path="events/:id/draws" element={<ProtectedRoute roles={['promoter']}><Draws /></ProtectedRoute>} />
        <Route path="events/:id/results" element={<ProtectedRoute roles={['promoter']}><Results /></ProtectedRoute>} />
        <Route path="events/:id/report" element={<ProtectedRoute roles={['promoter']}><EventReport /></ProtectedRoute>} />

        <Route path="clubs/*" element={<Navigate to="/app/events" replace />} />
        <Route path="pro-boxers" element={<ProtectedRoute roles={['promoter']}><ProBoxersAdmin /></ProtectedRoute>} />

        <Route path="registrations" element={<ProtectedRoute roles={['promoter','official']}><Registrations /></ProtectedRoute>} />
        <Route path="users" element={<ProtectedRoute roles={['promoter']}><Users /></ProtectedRoute>} />

        <Route path="settings" element={<Settings />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
  )
}

function RoleHome() {
  const { user } = useAuth()
  if (user.role === 'promoter') return <PromoterDashboard />
  return <PromoterDashboard />
}
