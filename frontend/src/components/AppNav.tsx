import {
  AppstoreOutlined,
  BarChartOutlined,
  BookOutlined,
  CloudOutlined,
  DownOutlined,
  EllipsisOutlined,
  GiftOutlined,
  MoonOutlined,
  RightOutlined,
  RobotOutlined,
  ScheduleOutlined,
  SolutionOutlined,
  TrophyOutlined,
} from '@ant-design/icons'
import { Drawer } from 'antd'
import { useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'

type NavItem = { path: string; icon: React.ReactNode; label: string }

// 常用：每天会点的，始终显示（学习上线后加在找工作后面）
const NAV_MAIN: NavItem[] = [
  { path: '/',      icon: <AppstoreOutlined />, label: '今日' },
  { path: '/jobs',  icon: <SolutionOutlined />, label: '找工作' },
  { path: '/sleep', icon: <MoonOutlined />,     label: '睡眠' },
  { path: '/agent', icon: <RobotOutlined />,    label: 'AI 助手' },
]

// 更多：一周用一两次的，默认收起
const NAV_MORE: NavItem[] = [
  { path: '/rewards',   icon: <GiftOutlined />,     label: '奖励 · 心愿' },
  { path: '/analytics', icon: <BarChartOutlined />, label: '数据分析' },
  { path: '/review',    icon: <BookOutlined />,     label: '每日复盘' },
  { path: '/season',    icon: <TrophyOutlined />,   label: '当前赛季' },
  { path: '/worry',     icon: <CloudOutlined />,    label: '焦虑暂存' },
  { path: '/tasks',     icon: <ScheduleOutlined />, label: '任务设置' },
]

const MORE_OPEN_KEY = 'selftend_nav_more_open'

const isMorePath = (pathname: string) => NAV_MORE.some((i) => i.path === pathname)

function SideLink({ item, active }: { item: NavItem; active: boolean }) {
  return (
    <NavLink
      to={item.path}
      style={{
        display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px',
        borderRadius: 10, fontSize: 13, fontWeight: active ? 600 : 400,
        textDecoration: 'none', transition: 'all 0.15s',
        background: active ? 'rgba(255,255,255,0.15)' : 'transparent',
        color: active ? '#ffffff' : '#b8d8d3',
      }}
    >
      <span style={{ fontSize: 16, flexShrink: 0 }}>{item.icon}</span>
      <span>{item.label}</span>
    </NavLink>
  )
}

export function SideNav() {
  const { pathname } = useLocation()
  const [moreOpen, setMoreOpen] = useState(() => localStorage.getItem(MORE_OPEN_KEY) === '1')
  // 当前页在「更多」里时强制展开，否则菜单里看不到自己在哪
  const expanded = moreOpen || isMorePath(pathname)

  const toggleMore = () => {
    const next = !expanded
    setMoreOpen(next)
    localStorage.setItem(MORE_OPEN_KEY, next ? '1' : '0')
  }

  return (
    <div className="flex flex-col gap-1 pt-3 px-3">
      {NAV_MAIN.map((item) => <SideLink key={item.path} item={item} active={pathname === item.path} />)}
      <button
        onClick={toggleMore}
        style={{
          display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', marginTop: 8,
          border: 'none', borderTop: '1px solid #2f5d59', background: 'transparent',
          color: '#8fb8b2', fontSize: 12, cursor: 'pointer', textAlign: 'left',
        }}
      >
        <span style={{ fontSize: 11 }}>{expanded ? <DownOutlined /> : <RightOutlined />}</span>
        <span>更多</span>
      </button>
      {expanded && NAV_MORE.map((item) => <SideLink key={item.path} item={item} active={pathname === item.path} />)}
    </div>
  )
}

export function MobileNav() {
  const { pathname } = useLocation()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const moreActive = isMorePath(pathname)

  const tabStyle = (active: boolean): React.CSSProperties => ({
    flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
    padding: '6px 0', fontSize: 11, textDecoration: 'none', border: 'none', background: 'transparent',
    color: active ? '#2f5d59' : '#8a9a97', fontWeight: active ? 600 : 400, cursor: 'pointer',
  })

  return (
    <>
      <nav
        style={{
          position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 100,
          display: 'flex', background: '#ffffff', borderTop: '1px solid #c8dcd6',
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        {NAV_MAIN.map((item) => (
          <NavLink key={item.path} to={item.path} style={tabStyle(pathname === item.path)}>
            <span style={{ fontSize: 20 }}>{item.icon}</span>
            <span>{item.label}</span>
          </NavLink>
        ))}
        <button onClick={() => setDrawerOpen(true)} style={tabStyle(moreActive)}>
          <span style={{ fontSize: 20 }}><EllipsisOutlined /></span>
          <span>更多</span>
        </button>
      </nav>
      <Drawer
        placement="bottom"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="更多"
        size="auto"
        styles={{ body: { paddingTop: 8 } }}
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, paddingBottom: 8 }}>
          {NAV_MORE.map((item) => {
            const active = pathname === item.path
            return (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={() => setDrawerOpen(false)}
                style={{
                  display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
                  padding: '14px 4px', borderRadius: 12, textDecoration: 'none', fontSize: 12,
                  background: active ? '#e6f1ee' : '#f7faf8',
                  color: active ? '#2f5d59' : '#4b5563', fontWeight: active ? 600 : 400,
                }}
              >
                <span style={{ fontSize: 22, color: '#4a8a83' }}>{item.icon}</span>
                <span>{item.label}</span>
              </NavLink>
            )
          })}
        </div>
      </Drawer>
    </>
  )
}
