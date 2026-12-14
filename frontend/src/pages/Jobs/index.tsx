import { SolutionOutlined } from '@ant-design/icons'
import { App, Button, Collapse, Input } from 'antd'
import { useEffect, useState } from 'react'
import { getUserConfig, setUserConfig } from '@/api'
import { FloatingDecorations } from '@/components/Decorations'
import QueueCard from '@/components/QueueCard'
import JobBoard from './JobBoard'

// 求职档案只存数据库（UserConfig），不进代码仓库；Claude 补货时通过上下文接口读取
const PROFILE_KEY = 'profile_job'
const PROFILE_PLACEHOLDER = `写给 AI 看的，越具体出的任务越准，比如：
· 目标：国内 + 海外都投；方向：全栈（前端 + 任意后端）、FDE、数据分析
· 优势：几年前端经验、React/TS、做过的项目……
· 短板：后端项目经验少、英文面试……
· 偏好：每个任务 30~60 分钟，一句话说清
· 不考虑：……`

export default function JobsPage() {
  return (
    <div style={{ padding: 24, maxWidth: 820, margin: '0 auto', position: 'relative', zIndex: 1 }}>
      <FloatingDecorations />
      <div style={{ marginBottom: 16, position: 'relative', zIndex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
          <span className="title-highlight" style={{ fontSize: 19, fontWeight: 700, color: '#2f5d59' }}>
            <SolutionOutlined style={{ marginRight: 6, color: '#6ba39d' }} />找工作
          </span>
          <span className="font-script" style={{ fontSize: 26, color: '#6ba39d' }}>Job Hunt</span>
        </div>
        <p style={{ fontSize: 13, color: '#6b7280', marginTop: 4 }}>
          有劲的时候申请一个任务，做完加分；没劲就不点。<strong style={{ color: '#3d6d68' }}>不派活，不扣分。</strong>
        </p>
      </div>

      <QueueCard domain="job" />
      <JobBoard />
      <ProfileCard />
    </div>
  )
}

function ProfileCard() {
  const { message } = App.useApp()
  const [value, setValue] = useState('')
  const [saved, setSaved] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    getUserConfig(PROFILE_KEY).then((r) => { setValue(r.value); setSaved(r.value) }).catch(() => {})
  }, [])

  const save = async () => {
    setSaving(true)
    try {
      await setUserConfig(PROFILE_KEY, value)
      setSaved(value)
      message.success('档案已保存')
    } catch {
      message.error('保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ marginTop: 28 }}>
      <Collapse
        bordered={false}
        style={{ background: '#fff', border: '1px solid #c8dcd6', borderRadius: 14 }}
        items={[{
          key: 'profile',
          label: (
            <span>
              <strong style={{ color: '#2f5d59' }}>求职档案</strong>
              <span style={{ fontSize: 12, color: '#9ca3af', marginLeft: 8 }}>
                只存在你的数据库里，AI 出任务时会读{saved ? '' : ' · 还没填'}
              </span>
            </span>
          ),
          children: (
            <div>
              <Input.TextArea
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={PROFILE_PLACEHOLDER}
                autoSize={{ minRows: 6, maxRows: 16 }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                <Button type="primary" loading={saving} disabled={value === saved} onClick={save}>保存</Button>
              </div>
            </div>
          ),
        }]}
      />
    </div>
  )
}
