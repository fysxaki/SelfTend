import { LockOutlined, SolutionOutlined } from '@ant-design/icons'
import { App, Button, Collapse, Input } from 'antd'
import { useEffect, useState } from 'react'
import { getUserConfig, setUserConfig } from '@/api'
import { FloatingDecorations } from '@/components/Decorations'
import QueueCard from '@/components/QueueCard'
import JobBoard from './JobBoard'
import { FEEDBACK_TIPS, PROFILE_TEMPLATE, PROFILE_TIPS } from './profileGuide'

// 求职档案只存数据库（UserConfig），不进代码仓库；Claude 补货时通过上下文接口读取
const PROFILE_KEY = 'profile_job'
const PROFILE_PLACEHOLDER = '写给 AI 看的，越具体出的任务越准。不知道写什么可以点右下角「填入模板」。'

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
                <LockOutlined style={{ marginRight: 4 }} />
                只存在你的数据库里，需要访问码才能看，AI 出任务时会读{saved ? '' : ' · 还没填'}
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
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                <Button
                  disabled={!!value.trim()}
                  onClick={() => setValue(PROFILE_TEMPLATE.replace('YYYY-MM-DD', new Date().toLocaleDateString('sv-SE')))}
                >
                  填入模板
                </Button>
                <Button type="primary" loading={saving} disabled={value === saved} onClick={save}>保存</Button>
              </div>
              <ProfileTips />
            </div>
          ),
        }]}
      />
    </div>
  )
}

function ProfileTips() {
  const h = { fontSize: 13, fontWeight: 600, color: '#2f5d59', margin: '16px 0 6px' } as const
  return (
    <div style={{ fontSize: 12, color: '#6b7280', lineHeight: 1.7 }}>
      <div style={h}>怎么写才有用</div>
      {PROFILE_TIPS.map((t) => (
        <div key={t.title}><strong style={{ color: '#3d6d68' }}>{t.title}</strong>：{t.body}</div>
      ))}
      <div style={h}>日常怎么喂数据</div>
      {FEEDBACK_TIPS.map((t) => <div key={t}>· {t}</div>)}
    </div>
  )
}
