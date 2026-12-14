import { DeleteOutlined, EditOutlined, LinkOutlined, PlusOutlined } from '@ant-design/icons'
import { App, Button, DatePicker, Empty, Form, Input, Modal, Popconfirm, Segmented, Select, Spin, Tag } from 'antd'
import dayjs from 'dayjs'
import { useEffect, useMemo, useState } from 'react'
import { createJob, deleteJob, getJobs, updateJob, type JobInput } from '@/api'
import SectionTitle from '@/components/SectionTitle'
import type { JobApplication, JobStatus } from '@/types'
import { CHANNEL_LABEL, DIRECTION_LABEL, FILTERS, REGION_LABEL, STATUS_META, toOptions } from './meta'

const errMsg = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback

const toInput = (a: JobApplication): JobInput => ({
  company: a.company, role: a.role, channel: a.channel, region: a.region, direction: a.direction,
  jd_url: a.jd_url, status: a.status, applied_date: a.applied_date, next_step: a.next_step, note: a.note,
})

export default function JobBoard() {
  const { message } = App.useApp()
  const [apps, setApps] = useState<JobApplication[] | null>(null)
  const [filter, setFilter] = useState('active')
  const [editing, setEditing] = useState<JobApplication | 'new' | null>(null)

  const load = async () => setApps(await getJobs())
  useEffect(() => { getJobs().then(setApps) }, [])

  const counts = useMemo(() => {
    const m: Record<string, number> = {}
    for (const f of FILTERS) {
      m[f.key] = (apps ?? []).filter((a) => f.statuses.length === 0 || f.statuses.includes(a.status)).length
    }
    return m
  }, [apps])

  if (!apps) return <div style={{ textAlign: 'center', padding: 24 }}><Spin /></div>

  const current = FILTERS.find((f) => f.key === filter) ?? FILTERS[0]
  const list = apps.filter((a) => current.statuses.length === 0 || current.statuses.includes(a.status))

  const changeStatus = async (a: JobApplication, status: JobStatus) => {
    try {
      await updateJob(a.id, { ...toInput(a), status })
      await load()
    } catch (e) {
      message.error(errMsg(e, '更新失败'))
    }
  }

  const handleDelete = async (id: number) => {
    await deleteJob(id)
    await load()
  }

  return (
    <div style={{ marginTop: 28 }}>
      <SectionTitle cn="投递看板" en="Applications" count={`${apps.length}`} />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <Segmented
          value={filter}
          onChange={(v) => setFilter(String(v))}
          options={FILTERS.map((f) => ({ value: f.key, label: `${f.label} ${counts[f.key]}` }))}
        />
        <Button icon={<PlusOutlined />} onClick={() => setEditing('new')}>记一条投递</Button>
      </div>

      {list.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="这里还没有记录" />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {list.map((a) => (
            <div key={a.id} style={{ background: '#fff', border: '1px solid #c8dcd6', borderRadius: 14, padding: '12px 14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 600, color: '#1e1826' }}>{a.company}</span>
                {a.role && <span style={{ color: '#4b5563' }}>{a.role}</span>}
                {a.jd_url && (
                  <a href={a.jd_url} target="_blank" rel="noreferrer noopener" style={{ color: '#4a8a83' }}><LinkOutlined /></a>
                )}
                <span style={{ flex: 1 }} />
                <Select
                  size="small"
                  value={a.status}
                  onChange={(v) => changeStatus(a, v)}
                  style={{ width: 96 }}
                  options={(Object.keys(STATUS_META) as JobStatus[]).map((k) => ({ value: k, label: STATUS_META[k].label }))}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 6, flexWrap: 'wrap', fontSize: 12 }}>
                <Tag bordered={false}>{CHANNEL_LABEL[a.channel]}</Tag>
                <Tag bordered={false}>{REGION_LABEL[a.region]}</Tag>
                <Tag bordered={false}>{DIRECTION_LABEL[a.direction]}</Tag>
                <span style={{ color: '#9ca3af' }}>{dayjs(a.applied_date).format('MM/DD')} 投递</span>
                <span style={{ flex: 1 }} />
                <Button type="text" size="small" icon={<EditOutlined />} onClick={() => setEditing(a)} style={{ color: '#9ca3af' }} />
                <Popconfirm title="删除这条投递记录？" okText="删除" cancelText="取消" onConfirm={() => handleDelete(a.id)}>
                  <Button type="text" size="small" icon={<DeleteOutlined />} style={{ color: '#9ca3af' }} />
                </Popconfirm>
              </div>
              {(a.next_step || a.note) && (
                <div style={{ fontSize: 12, color: '#6b7280', marginTop: 4 }}>
                  {a.next_step && <span>下一步：{a.next_step}</span>}
                  {a.next_step && a.note && ' · '}
                  {a.note}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <JobModal
        value={editing}
        onClose={() => setEditing(null)}
        onSaved={async () => { setEditing(null); await load() }}
      />
    </div>
  )
}

type FormValues = Omit<JobInput, 'applied_date'> & { applied_date: dayjs.Dayjs }

function JobModal({
  value, onClose, onSaved,
}: {
  value: JobApplication | 'new' | null
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const { message } = App.useApp()
  const [form] = Form.useForm<FormValues>()
  const [saving, setSaving] = useState(false)
  const isNew = value === 'new'
  const initial: Partial<FormValues> = value && value !== 'new'
    ? { ...toInput(value), applied_date: dayjs(value.applied_date) }
    : { channel: 'boss', region: 'cn', direction: 'fullstack', status: 'applied', applied_date: dayjs() }

  const handleOk = async () => {
    const v = await form.validateFields()
    const payload: JobInput = {
      company: v.company, role: v.role ?? '', channel: v.channel, region: v.region, direction: v.direction,
      jd_url: v.jd_url ?? '', status: v.status, applied_date: v.applied_date.format('YYYY-MM-DD'),
      next_step: v.next_step ?? '', note: v.note ?? '',
    }
    setSaving(true)
    try {
      if (value === 'new') await createJob(payload)
      else if (value) await updateJob(value.id, payload)
      message.success('已保存')
      await onSaved()
    } catch (e) {
      message.error(errMsg(e, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={isNew ? '记一条投递' : '编辑投递'}
      open={!!value}
      onOk={handleOk}
      onCancel={onClose}
      okText="保存"
      cancelText="取消"
      confirmLoading={saving}
      destroyOnHidden
    >
      {/* destroyOnHidden 每次打开都重建表单，initialValues 即可重置 */}
      <Form form={form} layout="vertical" requiredMark={false} initialValues={initial}>
        <div style={{ display: 'flex', gap: 12 }}>
          <Form.Item name="company" label="公司" rules={[{ required: true, whitespace: true, message: '填一下公司' }]} style={{ flex: 1 }}>
            <Input />
          </Form.Item>
          <Form.Item name="role" label="岗位" style={{ flex: 1 }}>
            <Input placeholder="如：全栈工程师" />
          </Form.Item>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <Form.Item name="channel" label="渠道" style={{ flex: 1, minWidth: 120 }}>
            <Select options={toOptions(CHANNEL_LABEL)} />
          </Form.Item>
          <Form.Item name="region" label="地区" style={{ width: 96 }}>
            <Select options={toOptions(REGION_LABEL)} />
          </Form.Item>
          <Form.Item name="direction" label="方向" style={{ width: 110 }}>
            <Select options={toOptions(DIRECTION_LABEL)} />
          </Form.Item>
        </div>
        <div style={{ display: 'flex', gap: 12 }}>
          <Form.Item name="status" label="状态" style={{ width: 120 }}>
            <Select options={(Object.keys(STATUS_META) as JobStatus[]).map((k) => ({ value: k, label: STATUS_META[k].label }))} />
          </Form.Item>
          <Form.Item name="applied_date" label="投递日期" style={{ flex: 1 }}>
            <DatePicker allowClear={false} style={{ width: '100%' }} />
          </Form.Item>
        </div>
        <Form.Item name="jd_url" label="JD 链接（可选）">
          <Input placeholder="https://..." />
        </Form.Item>
        <Form.Item name="next_step" label="下一步（可选）">
          <Input placeholder="如：周三二面 / 等 HR 回复" />
        </Form.Item>
        <Form.Item name="note" label="备注（可选）" extra="被拒或面试后写一句：问了什么、卡在哪。Claude 出题会参考">
          <Input.TextArea autoSize={{ minRows: 1, maxRows: 4 }} />
        </Form.Item>
      </Form>
    </Modal>
  )
}
