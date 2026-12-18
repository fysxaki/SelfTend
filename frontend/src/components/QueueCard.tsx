import { CheckOutlined, EditOutlined, PlusOutlined, RobotOutlined, SwapOutlined, UndoOutlined } from '@ant-design/icons'
import { Alert, App, Button, Dropdown, Empty, Input, Modal, Spin, Tag } from 'antd'
import dayjs from 'dayjs'
import { useCallback, useEffect, useState } from 'react'
import {
  completeQueueTask,
  generateQueueFallback,
  getQueueToday,
  noteQueueTask,
  requestQueueTask,
  skipQueueTask,
  undoQueueTask,
  type QueueTodayResp,
} from '@/api'
import SectionTitle from '@/components/SectionTitle'
import { useAppStore } from '@/stores/useAppStore'
import type { QueueDomain, QueueHeartbeat, QueueTask } from '@/types'

const SKIP_REASONS = ['太难', '没兴趣', '没时间']
const SKIP_OTHER = '其他'
const NOTE_MAX = 200

const SOURCE_LABEL: Record<QueueTask['source'], string> = {
  claude: 'Claude',
  deepseek: 'DeepSeek',
  template: '模板',
  manual: '手动',
}

const errMsg = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback

function heartbeatText(hb: QueueHeartbeat) {
  if (hb.days_since < 0) return 'Claude 还没有补过货'
  if (hb.days_since === 0) return `Claude 今天 ${dayjs(hb.last_heartbeat).format('HH:mm')} 补过货`
  return `Claude 上次补货是 ${hb.days_since} 天前`
}

// 待发任务：点「申请」才发一个，做不做随你，不派活、不扣分
export default function QueueCard({ domain }: { domain: QueueDomain }) {
  const { message, modal } = App.useApp()
  const { fetchStats } = useAppStore()
  const [data, setData] = useState<QueueTodayResp | null>(null)
  const [busy, setBusy] = useState<number | 'request' | 'fallback' | null>(null)
  const [emptyHint, setEmptyHint] = useState<QueueHeartbeat | null>(null)
  const [otherFor, setOtherFor] = useState<QueueTask | null>(null)
  const [otherText, setOtherText] = useState('')

  const load = useCallback(async () => {
    setData(await getQueueToday(domain))
  }, [domain])

  useEffect(() => { load() }, [load])

  const run = async (key: number | 'request' | 'fallback', fn: () => Promise<unknown>, okText?: string) => {
    setBusy(key)
    try {
      await fn()
      if (okText) message.success(okText)
      await Promise.all([load(), fetchStats()])
    } catch (e) {
      message.error(errMsg(e, '操作失败，请重试'))
    } finally {
      setBusy(null)
    }
  }

  const requestNext = async () => {
    const resp = await requestQueueTask(domain)
    setEmptyHint(resp.empty ? (resp.heartbeat ?? null) : null)
  }

  const handleRequest = () => run('request', requestNext)

  // 切到 DeepSeek 必须经过这个确认弹窗；后端也要求 confirm=true，且没有任何自动触发入口
  const confirmFallback = () => {
    modal.confirm({
      title: '用 DeepSeek 临时补 3 个任务？',
      icon: <RobotOutlined />,
      okText: '确认，用 DeepSeek 生成',
      cancelText: '再等等 Claude',
      width: 460,
      content: (
        <div style={{ fontSize: 13, lineHeight: 1.8 }}>
          <div>· 质量通常不如 Claude，会优先从模板库里挑选。</div>
          <div>· 会把你的档案、周总结、近 28 天任务记录{domain === 'job' ? '和投递记录' : ''}发给 DeepSeek（和 AI 助手用的是同一个服务）。</div>
          <div>· <strong>只补这一次，不会自动切换</strong>。Claude 恢复后照常补货。</div>
          <div>· 每天最多 2 次，生成大约需要半分钟。</div>
        </div>
      ),
      onOk: () => run('fallback', async () => {
        const r = await generateQueueFallback(domain)
        message.success(`DeepSeek 补了 ${r.inserted} 个任务`)
        await requestNext()
      }),
    })
  }

  const skip = (t: QueueTask, reason: string) => run(t.id, async () => {
    await skipQueueTask(t.id, reason)
    await requestNext()
  }, '已换一个，原因会用来调整之后的任务')

  const submitOther = () => {
    if (!otherFor) return
    const text = otherText.trim()
    skip(otherFor, text ? `其他：${text}` : SKIP_OTHER)
    setOtherFor(null)
    setOtherText('')
  }

  if (!data) return <div style={{ textAlign: 'center', padding: 24 }}><Spin /></div>

  const active = data.today.filter((t) => t.status === 'assigned' || t.status === 'done')
  const skipped = data.today.filter((t) => t.status === 'skipped')
  const doneCount = data.today.filter((t) => t.status === 'done').length

  return (
    <div>
      <SectionTitle
        cn="今天的任务"
        en="Today"
        count={doneCount ? `完成 ${doneCount}` : undefined}
        hint="想做的时候点一下，做不做随你"
      />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {active.length === 0 && (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没申请任务" style={{ margin: '8px 0' }} />
        )}
        {active.map((t) => (
          <TaskRow
            key={t.id}
            task={t}
            busy={busy === t.id}
            onComplete={() => run(t.id, () => completeQueueTask(t.id), `完成！+${t.exp} 积分`)}
            onSkip={(reason) => (reason === SKIP_OTHER ? setOtherFor(t) : skip(t, reason))}
            onNote={(note) => run(t.id, () => noteQueueTask(t.id, note), note ? '记下了，下次出题会参考' : '已清除')}
            onUndo={() => run(t.id, () => undoQueueTask(t.id), '已撤销，积分已退回')}
          />
        ))}
        {skipped.length > 0 && (
          <div style={{ fontSize: 12, color: '#9ca3af' }}>
            今天换掉了：{skipped.map((t) => `${t.title}${t.skip_reason ? `（${t.skip_reason}）` : ''}`).join('、')}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12, flexWrap: 'wrap' }}>
        <Button type="primary" icon={<PlusOutlined />} loading={busy === 'request'} onClick={handleRequest}>
          申请一个任务
        </Button>
        <span style={{ fontSize: 12, color: '#9ca3af' }}>
          队列里还有 {data.queued} 个 · {heartbeatText(data.heartbeat)}
        </span>
      </div>

      <Modal
        open={!!otherFor}
        title="为什么想换掉？"
        okText="换一个"
        cancelText="算了"
        onOk={submitOther}
        onCancel={() => { setOtherFor(null); setOtherText('') }}
        destroyOnHidden
      >
        <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 8 }}>
          一句话就行，比如「要先改完简历才能投」「这个方向不想做了」。Claude 下次出题会参考。
        </div>
        <Input.TextArea
          autoFocus
          value={otherText}
          onChange={(e) => setOtherText(e.target.value)}
          maxLength={90}
          showCount
          autoSize={{ minRows: 2, maxRows: 4 }}
          placeholder="可以不填，直接点「换一个」"
        />
      </Modal>

      {emptyHint && (
        <Alert
          style={{ marginTop: 12 }}
          type="info"
          showIcon
          closable
          onClose={() => setEmptyHint(null)}
          title="队列空了"
          description={
            <div>
              <div>
                {heartbeatText(emptyHint)}。
                {emptyHint.days_since < 0
                  ? '可以等 Mac 上的定时任务第一次运行；急用的话也可以手动用 DeepSeek 临时补几个。'
                  : emptyHint.stale
                    ? '看起来 Claude 最近没能运行（Mac 没开机或 Claude 不可用），可以手动用 DeepSeek 临时补几个。'
                    : 'Claude 最近运行过，一般等明早定时补货就行；急用的话也可以手动用 DeepSeek 临时补几个。'}
              </div>
              <Button
                size="small"
                icon={<RobotOutlined />}
                loading={busy === 'fallback'}
                onClick={confirmFallback}
                style={{ marginTop: 8 }}
              >
                用 DeepSeek 临时补货…
              </Button>
            </div>
          }
        />
      )}
    </div>
  )
}

function TaskRow({
  task, busy, onComplete, onSkip, onUndo, onNote,
}: {
  task: QueueTask
  busy: boolean
  onComplete: () => void
  onSkip: (reason: string) => void
  onUndo: () => void
  onNote: (note: string) => void
}) {
  const done = task.status === 'done'
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(task.note)
  const saveNote = () => {
    setEditing(false)
    if (draft.trim() !== task.note) onNote(draft.trim())
  }
  return (
    <div
      style={{
        background: done ? '#f4f9f7' : '#fff', border: '1px solid #c8dcd6', borderRadius: 14,
        padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
      }}
    >
      <div style={{ flex: 1, minWidth: 200 }}>
        <div style={{ color: '#1e1826', fontWeight: 500, textDecoration: done ? 'line-through' : 'none' }}>{task.title}</div>
        {task.detail && <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2, whiteSpace: 'pre-wrap' }}>{task.detail}</div>}
        <div style={{ fontSize: 12, color: '#9ca3af', marginTop: 4 }}>
          {task.minutes} 分钟 · +{done ? task.exp_awarded : task.exp} 积分
          {task.reason && ` · ${task.reason}`}
          <Tag bordered={false} style={{ marginLeft: 6, fontSize: 11 }}>{SOURCE_LABEL[task.source]}</Tag>
        </div>
      </div>
      {done ? (
        <Button size="small" icon={<UndoOutlined />} loading={busy} onClick={onUndo}>撤销</Button>
      ) : (
        <div style={{ display: 'flex', gap: 6 }}>
          <Dropdown
            trigger={['click']}
            menu={{
              items: [...SKIP_REASONS, SKIP_OTHER].map((r) => ({ key: r, label: r === SKIP_OTHER ? '其他（写一句）' : r })),
              onClick: ({ key }) => onSkip(key),
            }}
          >
            <Button size="small" icon={<SwapOutlined />} disabled={busy}>换一个</Button>
          </Dropdown>
          <Button type="primary" size="small" icon={<CheckOutlined />} loading={busy} onClick={onComplete}>完成</Button>
        </div>
      )}
      {done && (
        <div style={{ flexBasis: '100%', fontSize: 12 }}>
          {editing ? (
            <Input
              size="small"
              autoFocus
              value={draft}
              maxLength={NOTE_MAX}
              onChange={(e) => setDraft(e.target.value)}
              onPressEnter={saveNote}
              onBlur={saveNote}
              placeholder="效果如何？比如「投了 5 家，2 家已读」「卡在项目亮点写不出来」，回车保存"
            />
          ) : task.note ? (
            <span style={{ color: '#3d6d68', cursor: 'pointer' }} onClick={() => { setDraft(task.note); setEditing(true) }}>
              效果：{task.note} <EditOutlined style={{ color: '#9ca3af' }} />
            </span>
          ) : (
            <Button type="link" size="small" style={{ padding: 0, fontSize: 12 }} onClick={() => { setDraft(''); setEditing(true) }}>
              + 补一句效果如何（选填，Claude 会参考）
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
