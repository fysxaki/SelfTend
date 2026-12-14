import { App as AntdApp, ConfigProvider, Spin, Layout, theme } from 'antd'
import { lazy, Suspense, useEffect } from 'react'
import {
  Navigate,
  Route,
  BrowserRouter as Router,
  Routes,
} from 'react-router-dom'
import { MobileNav, SideNav } from '@/components/AppNav'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useAppStore } from '@/stores/useAppStore'

const Dashboard    = lazy(() => import('@/pages/Dashboard'))
const Tasks        = lazy(() => import('@/pages/Tasks'))
const RewardsHub   = lazy(() => import('@/pages/RewardsHub'))
const JobsPage     = lazy(() => import('@/pages/Jobs'))
const SeasonPage   = lazy(() => import('@/pages/Season'))
const SleepPage    = lazy(() => import('@/pages/Sleep'))
const AnalyticsPage = lazy(() => import('@/pages/Analytics'))
const ReviewPage   = lazy(() => import('@/pages/Review'))
const AgentPage    = lazy(() => import('@/pages/Agent'))
const WorryPage    = lazy(() => import('@/pages/Worry'))
const Login        = lazy(() => import('@/pages/Login'))

const { Sider, Content } = Layout

function RequireAuth({ children }: { children: React.ReactNode }) {
  const code = localStorage.getItem('selftend_code')
  if (!code) return <Navigate to="/login" replace />
  return <>{children}</>
}

function AppLayout() {
  const { init, initialized } = useAppStore()
  const isMobile = useIsMobile()

  // 启动时加载赛季和用户数据，消除白屏
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { init() }, [])

  if (!initialized) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100svh', background: '#f4f9f7' }}>
        <Spin size="large" />
      </div>
    )
  }

  return (
    <Layout style={{ minHeight: '100svh' }}>
      {!isMobile && (
        <Sider
          width={200}
          style={{
            background: '#2c4d4a',
            borderRight: '1px solid #2f5d59',
            position: 'fixed',
            left: 0, top: 0, bottom: 0,
            overflowY: 'auto',
            zIndex: 100,
          }}
        >
          <div className="flex items-center h-14 px-5" style={{ borderBottom: '1px solid #2f5d59' }}>
            <span className="font-script" style={{ color: '#fde047', fontSize: 22, lineHeight: 1 }}>SelfTend</span>
          </div>
          <SideNav />
        </Sider>
      )}

      <Layout
        style={{
          marginLeft: isMobile ? 0 : 200,
          // 手机端给底部标签栏让位（约 56px + 刘海屏安全区）
          paddingBottom: isMobile ? 'calc(64px + env(safe-area-inset-bottom))' : 0,
          minWidth: 0, background: 'transparent', minHeight: '100vh',
        }}
      >
        <Content>
          <Suspense fallback={
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '80vh' }}>
              <Spin size="large" />
            </div>
          }>
            <Routes>
              <Route path="/"           element={<Dashboard />} />
              <Route path="/jobs"       element={<JobsPage />} />
              <Route path="/tasks"      element={<Tasks />} />
              <Route path="/rewards"    element={<RewardsHub />} />
              {/* 心愿并入奖励页，旧地址跳过去 */}
              <Route path="/wish"       element={<Navigate to="/rewards?tab=wish" replace />} />
              <Route path="/season"     element={<SeasonPage />} />
              <Route path="/sleep"      element={<SleepPage />} />
              <Route path="/worry"      element={<WorryPage />} />
              <Route path="/analytics"  element={<AnalyticsPage />} />
              <Route path="/review"     element={<ReviewPage />} />
              <Route path="/agent"      element={<AgentPage />} />
            </Routes>
          </Suspense>
        </Content>
      </Layout>
      {isMobile && <MobileNav />}
    </Layout>
  )
}

export default function App() {
  return (
    <ConfigProvider
      theme={{
        algorithm: theme.defaultAlgorithm,
        token: {
          colorPrimary: '#4a8a83',
          colorBgBase: '#ffffff',
          colorBgContainer: '#ffffff',
          colorText: '#1e1826',
          colorBorder: '#c8dcd6',
          borderRadius: 10,
          fontFamily: 'system-ui, -apple-system, sans-serif',
        },
        components: {
          Table: { headerBg: '#f7faf8', rowHoverBg: '#faf8ff' },
          Modal: { contentBg: '#ffffff', headerBg: '#ffffff' },
        },
      }}
    >
      <AntdApp>
        <Router>
          <Suspense fallback={
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100svh' }}>
              <Spin size="large" />
            </div>
          }>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route
                path="/*"
                element={
                  <RequireAuth>
                    <AppLayout />
                  </RequireAuth>
                }
              />
            </Routes>
          </Suspense>
        </Router>
      </AntdApp>
    </ConfigProvider>
  )
}
