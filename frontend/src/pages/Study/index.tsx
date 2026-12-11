import { CheckOutlined, DeleteOutlined, EditOutlined, PlusOutlined, ReadOutlined, UndoOutlined } from '@ant-design/icons'
import { App, Button, DatePicker, Empty, Form, Input, InputNumber, Modal, Popconfirm, Select, Spin, Tag } from 'antd'
import dayjs from 'dayjs'
import { useEffect, useState } from 'react'
import {
  completeStudyFallback,
  completeStudyTask,
  createStudyTask,
  deleteStudyTask,
  getStudyOverview,
  getStudyScores,
  undoStudyTask,
  updateStudyGoal,
  type StudyTaskInput,
} from '@/api'
import { FloatingDecorations } from '@/components/Decorations'
import SectionTitle from '@/components/SectionTitle'
import { useAppStore } from '@/stores/useAppStore'
import type { StudyGoal, StudyLanguage, StudyOverview, StudyScore, StudyTask } from '@/types'
import { LANGS, SKILLS, SKILL_LABEL, errMsg, langMeta } from './meta'
import ScoreSection from './ScoreSection'

const card: React.CSSProperties = {
  background: '#fff',
  border: '1px solid #c8dcd6',
  borderRadius: 14,
  padding: '12px 14px',
}

export default function StudyPage() {
  const { message } = App.useApp()
  const { fetchStats } = useAppStore()
  const [data, setData] = useState<StudyOverview | null>(null)
  const [scores, setScores] = useState<StudyScore[]>([])
  const [busyId, setBusyId] = useState<number | string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [editGoal, setEditGoal] = useState<StudyGoal | null>(null)

  const load = async () => {
    const [ov, sc] = await Promise.all([getStudyOverview(), getStudyScores()])
    setData(ov)
    setScores(sc)
  }

  useEffect(() => { load() }, [])

  // 返回是否成功，弹窗只在成功时关闭（失败时保留已填内容）
  const run = async (key: number | string, fn: () => Promise<unknown>, okText?: string) => {
    setBusyId(key)
    try {
      await fn()
      if (okText) message.success(okText)
      await Promise.all([load(), fetchStats()])
      return true
    } catch (e) {
      message.error(errMsg(e, '操作失败，请重试'))
      return false
    } finally {
      setBusyId(null)
    }
  }

  if (!data) {
    return <div style={{ textAlign: 'center', padding: 80 }}><Spin size="large" /></div>
  }

  const studiedToday = data.done_today.length > 0
  const fallbackDone = data.done_today.some((t) => t.origin === 'fallback')
  const batchTitles = [...new Set(data.pending.filter((t) => t.origin === 'plan').map((t) => t.batch_title))]

  return (
    <div style={{ padding: 24, maxWidth: 820, margin: '0 auto', position: 'relative', zIndex: 1 }}>
      <FloatingDecorations />

      <div style={{ marginBottom: 16, position: 'relative', zIndex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
          <span className="title-highlight" style={{ fontSize: 19, fontWeight: 700, color: '#2f5d59' }}>
            <ReadOutlined style={{ marginRight: 6, color: '#6ba39d' }} />学习
          </span>
          <span className="font-script" style={{ fontSize: 26, color: '#6ba39d' }}>Study</span>
        </div>
        <p style={{ fontSize: 13, color: '#6b7280', marginTop: 4 }}>
          挑一项做完就算今天学过，不用全做，没做的不会攒成欠账。<strong style={{ color: '#3d6d68' }}>只加分，不扣分。</strong>
        </p>
      </div>

      {/* 连续天数 */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 24, flexWrap: 'wrap' }}>
        <Stat label="连续学习" value={`${data.streak} 天`} highlight={studiedToday} />
        <Stat label="近 7 天" value={`${data.days_last_7} / 7 天`} />
        <Stat label="近 28 天" value={`${data.days_last_28} 天`} />
        <Stat label="今天" value={studiedToday ? `${data.today_minutes} 分钟 ✓` : '还没学'} highlight={studiedToday} />
      </div>

      {/* 今日任务 */}
      <SectionTitle
        cn="今日任务"
        en="Pick one"
        count={batchTitles.length ? batchTitles.join(' / ') : undefined}
        hint="选一项做完就算打卡"
      />

      <FallbackCard done={fallbackDone} busy={busyId === 'fallback'} onDone={(lang) =>
        run('fallback', () => completeStudyFallback(lang), '保底完成，今天算学过了 🌱')}
      />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
        {data.pending.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="这一轮的任务都做完了，下一轮会由每周计划自动排上"
            style={{ padding: '16px 0' }}
          />
        ) : (
          data.pending.map((t) => (
            <TaskRow
              key={t.id}
              task={t}
              busy={busyId === t.id}
              onComplete={() => run(t.id, () => completeStudyTask(t.id), `完成！+${t.exp} 积分`)}
              onDelete={() => run(t.id, () => deleteStudyTask(t.id))}
            />
          ))
        )}
        <Button type="dashed" icon={<PlusOutlined />} onClick={() => setAddOpen(true)} style={{ alignSelf: 'flex-start' }}>
          自己加一项
        </Button>
      </div>

      {data.done_today.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <SectionTitle cn="今天做完的" en="Done" count={`${data.done_today.length}`} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {data.done_today.map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                busy={busyId === t.id}
                onUndo={() => run(t.id, () => undoStudyTask(t.id), '已撤销，积分已退回')}
              />
            ))}
          </div>
        </div>
      )}

      {/* 目标 */}
      <div style={{ marginTop: 28 }}>
        <SectionTitle cn="目标" en="Goals" hint="每周排计划时会参考这里" />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          {data.goals.map((g) => <GoalCard key={g.id} goal={g} onEdit={() => setEditGoal(g)} />)}
        </div>
      </div>

      <ScoreSection scores={scores} onChanged={load} />

      <AddTaskModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onSubmit={(v) => run('add', () => createStudyTask(v), '已添加').then((ok) => ok && setAddOpen(false))}
      />
      <GoalModal
        goal={editGoal}
        onClose={() => setEditGoal(null)}
        onSubmit={(id, v) => run('goal', () => updateStudyGoal(id, v), '目标已更新').then((ok) => ok && setEditGoal(null))}
      />
    </div>
  )
}

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div
      style={{
        ...card,
        padding: '10px 16px',
        minWidth: 120,
        background: highlight ? 'linear-gradient(135deg, #e6f1ee 0%, #f4f9f7 100%)' : '#fff',
      }}
    >
      <div style={{ fontSize: 12, color: '#9ca3af' }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 700, color: '#2f5d59' }}>{value}</div>
    </div>
  )
}

function FallbackCard({ done, busy, onDone }: { done: boolean; busy: boolean; onDone: (lang: StudyLanguage) => void }) {
  return (
    <div
      style={{
        ...card,
        display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
        background: done ? '#f4f9f7' : 'linear-gradient(135deg, #fffbea 0%, #fff 100%)',
        borderStyle: 'dashed',
      }}
    >
      <span style={{ fontSize: 18 }}>🌱</span>
      <div style={{ flex: 1, minWidth: 180 }}>
        <div style={{ fontWeight: 600, color: '#1e1826' }}>保底：任意一门学 5 分钟</div>
        <div style={{ fontSize: 12, color: '#9ca3af' }}>状态差的日子做这个就够了，+2 积分，也算打卡</div>
      </div>
      {done ? (
        <Tag color="green" style={{ margin: 0 }}>今天已完成</Tag>
      ) : (
        <div style={{ display: 'flex', gap: 6 }}>
          {LANGS.map((l) => (
            <Button key={l.key} size="small" loading={busy} onClick={() => onDone(l.key)}>
              {l.flag} {l.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}

function TaskRow({
  task, busy, onComplete, onDelete, onUndo,
}: {
  task: StudyTask
  busy: boolean
  onComplete?: () => void
  onDelete?: () => void
  onUndo?: () => void
}) {
  const lang = langMeta(task.language)
  const sub = [task.source, task.note].filter(Boolean).join(' · ')
  return (
    <div style={{ ...card, display: 'flex', alignItems: 'center', gap: 10, opacity: task.done ? 0.75 : 1 }}>
      <span
        style={{
          fontSize: 12, padding: '2px 8px', borderRadius: 8, flexShrink: 0,
          color: lang.color, background: lang.bg, fontWeight: 600,
        }}
      >
        {lang.flag} {lang.label}·{SKILL_LABEL[task.skill] ?? task.skill}
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ color: '#1e1826', textDecoration: task.done ? 'line-through' : 'none' }}>{task.title}</div>
        {sub && <div style={{ fontSize: 12, color: '#9ca3af', marginTop: 2 }}>{sub}</div>}
      </div>
      <span style={{ fontSize: 12, color: '#6b7280', flexShrink: 0 }}>{task.minutes} 分钟</span>
      <span style={{ fontSize: 12, color: '#4a8a83', fontWeight: 600, flexShrink: 0, width: 44, textAlign: 'right' }}>
        +{task.done ? task.exp_awarded : task.exp}
      </span>
      {onComplete && (
        <Button type="primary" size="small" icon={<CheckOutlined />} loading={busy} onClick={onComplete}>完成</Button>
      )}
      {onDelete && task.origin === 'manual' && (
        <Popconfirm title="删除这个任务？" okText="删除" cancelText="取消" onConfirm={onDelete}>
          <Button type="text" size="small" icon={<DeleteOutlined />} style={{ color: '#9ca3af' }} />
        </Popconfirm>
      )}
      {onUndo && (
        <Button size="small" icon={<UndoOutlined />} loading={busy} onClick={onUndo}>撤销</Button>
      )}
    </div>
  )
}

function GoalCard({ goal, onEdit }: { goal: StudyGoal; onEdit: () => void }) {
  const lang = langMeta(goal.language)
  const daysLeft = goal.deadline ? dayjs(goal.deadline).diff(dayjs().startOf('day'), 'day') : null
  return (
    <div style={{ ...card, background: lang.bg, borderColor: 'transparent' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontWeight: 700, color: lang.color }}>{lang.flag} {lang.label}</span>
        <Button type="text" size="small" icon={<EditOutlined />} onClick={onEdit} style={{ color: lang.color }} />
      </div>
      <div style={{ fontSize: 14, color: '#1e1826', fontWeight: 600, margin: '4px 0' }}>{goal.target}</div>
      <div style={{ fontSize: 12, color: '#6b7280' }}>
        {daysLeft === null ? '未设截止日期' : daysLeft >= 0 ? `${goal.deadline} · 还有 ${daysLeft} 天` : `${goal.deadline} · 已过期`}
      </div>
      {goal.note && <div style={{ fontSize: 12, color: '#6b7280', marginTop: 6 }}>{goal.note}</div>}
    </div>
  )
}

function AddTaskModal({
  open, onClose, onSubmit,
}: {
  open: boolean
  onClose: () => void
  onSubmit: (v: StudyTaskInput) => Promise<unknown>
}) {
  const [form] = Form.useForm<StudyTaskInput>()
  const [saving, setSaving] = useState(false)
  const handleOk = async () => {
    const v = await form.validateFields()
    setSaving(true)
    await onSubmit(v).finally(() => setSaving(false))
  }
  return (
    <Modal
      title="自己加一项学习任务"
      open={open}
      onOk={handleOk}
      onCancel={onClose}
      okText="添加"
      cancelText="取消"
      confirmLoading={saving}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" requiredMark={false} initialValues={{ language: 'fr', skill: 'listening', minutes: 30 }}>
        <div style={{ display: 'flex', gap: 12 }}>
          <Form.Item name="language" label="语言" style={{ flex: 1 }}>
            <Select options={LANGS.map((l) => ({ value: l.key, label: `${l.flag} ${l.label}` }))} />
          </Form.Item>
          <Form.Item name="skill" label="技能" style={{ flex: 1 }}>
            <Select options={SKILLS.map((s) => ({ value: s, label: SKILL_LABEL[s] }))} />
          </Form.Item>
          <Form.Item name="minutes" label="分钟" rules={[{ required: true }]} style={{ width: 100 }}>
            <InputNumber min={5} max={120} step={5} style={{ width: '100%' }} />
          </Form.Item>
        </div>
        <Form.Item name="title" label="做什么" rules={[{ required: true, whitespace: true, message: '一句话说清做什么' }]}>
          <Input placeholder="如：TCF 听力真题一套，对答案" />
        </Form.Item>
        <Form.Item name="source" label="教材出处（可选）">
          <Input placeholder="如：Le Nouveau Taxi 1 第 3 课" />
        </Form.Item>
      </Form>
      <p style={{ fontSize: 12, color: '#9ca3af', margin: 0 }}>积分按时长折算：每 3 分钟 1 分（30 分钟 = 10 分）</p>
    </Modal>
  )
}

type GoalForm = { target: string; deadline?: dayjs.Dayjs | null; priority: number; note?: string }

function GoalModal({
  goal, onClose, onSubmit,
}: {
  goal: StudyGoal | null
  onClose: () => void
  onSubmit: (id: number, v: Pick<StudyGoal, 'target' | 'deadline' | 'priority' | 'note'>) => Promise<unknown>
}) {
  const [form] = Form.useForm<GoalForm>()
  const [saving, setSaving] = useState(false)
  const handleOk = async () => {
    if (!goal) return
    const v = await form.validateFields()
    setSaving(true)
    await onSubmit(goal.id, {
      target: v.target,
      deadline: v.deadline ? v.deadline.format('YYYY-MM-DD') : '',
      priority: v.priority,
      note: v.note ?? '',
    }).finally(() => setSaving(false))
  }
  return (
    <Modal
      title={goal ? `${langMeta(goal.language).label}目标` : ''}
      open={!!goal}
      onOk={handleOk}
      onCancel={onClose}
      okText="保存"
      cancelText="取消"
      confirmLoading={saving}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        requiredMark={false}
        initialValues={goal ? {
          target: goal.target,
          deadline: goal.deadline ? dayjs(goal.deadline) : null,
          priority: goal.priority,
          note: goal.note,
        } : undefined}
      >
        <Form.Item name="target" label="目标" rules={[{ required: true, whitespace: true }]}>
          <Input />
        </Form.Item>
        <div style={{ display: 'flex', gap: 12 }}>
          <Form.Item name="deadline" label="截止日期" style={{ flex: 1 }}>
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="priority" label="优先级（1 最高）" style={{ width: 140 }}>
            <InputNumber min={1} max={9} style={{ width: '100%' }} />
          </Form.Item>
        </div>
        <Form.Item name="note" label="备注（教材、节奏）">
          <Input.TextArea autoSize={{ minRows: 2, maxRows: 4 }} />
        </Form.Item>
      </Form>
    </Modal>
  )
}
