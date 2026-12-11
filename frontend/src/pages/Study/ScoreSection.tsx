import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import { App, Button, DatePicker, Empty, Form, Input, InputNumber, Modal, Popconfirm, Segmented } from 'antd'
import dayjs from 'dayjs'
import { useMemo, useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { createStudyScore, deleteStudyScore } from '@/api'
import SectionTitle from '@/components/SectionTitle'
import type { StudyLanguage, StudyScore } from '@/types'
import { LANGS, errMsg, langMeta } from './meta'

const SERIES = [
  { key: 'listening', label: '听', color: '#4a8a83' },
  { key: 'reading', label: '读', color: '#6d8fd6' },
  { key: 'writing', label: '写', color: '#d4935a' },
  { key: 'speaking', label: '说', color: '#b06fb5' },
  { key: 'overall', label: '总分', color: '#1e1826' },
] as const

// 各考试分制不同（雅思 0-9、TCF 每项 0-699、NCLC 1-12），所以只填原始分，图上按语言分开画
const SCORE_HINT: Record<StudyLanguage, string> = {
  en: '雅思按 0–9 分填；题数写进备注，如「听力 30/40」',
  fr: 'TCF/TEF 填原始分或换算后的 NCLC 等级，同一门前后保持一致',
  ja: 'N1 模考填各部分得分，总分 180',
}

type FormValues = {
  date: dayjs.Dayjs
  exam: string
  listening?: number
  reading?: number
  writing?: number
  speaking?: number
  overall?: number
  note?: string
}

export default function ScoreSection({ scores, onChanged }: { scores: StudyScore[]; onChanged: () => void }) {
  const { message } = App.useApp()
  const [lang, setLang] = useState<StudyLanguage>('en')
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form] = Form.useForm<FormValues>()

  const list = useMemo(() => scores.filter((s) => s.language === lang), [scores, lang])
  // 0 = 没考这一项，画成断点而不是掉到 0
  const chartData = list.map((s) => ({
    date: dayjs(s.date).format('MM/DD'),
    exam: s.exam,
    listening: s.listening || null,
    reading: s.reading || null,
    writing: s.writing || null,
    speaking: s.speaking || null,
    overall: s.overall || null,
  }))
  const activeSeries = SERIES.filter((se) => list.some((s) => s[se.key] > 0))

  const handleSave = async () => {
    const v = await form.validateFields()
    setSaving(true)
    try {
      await createStudyScore({
        date: v.date.format('YYYY-MM-DD'),
        language: lang,
        exam: v.exam,
        listening: v.listening ?? 0,
        reading: v.reading ?? 0,
        writing: v.writing ?? 0,
        speaking: v.speaking ?? 0,
        overall: v.overall ?? 0,
        note: v.note ?? '',
      })
      message.success('成绩已记下')
      setOpen(false)
      onChanged()
    } catch (e) {
      message.error(errMsg(e, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: number) => {
    await deleteStudyScore(id)
    onChanged()
  }

  return (
    <div style={{ marginTop: 28 }}>
      <SectionTitle cn="成绩曲线" en="Scores" hint="只记模考和正式考试" />
      <div style={{ background: '#fff', border: '1px solid #c8dcd6', borderRadius: 16, padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <Segmented
            value={lang}
            onChange={(v) => setLang(v as StudyLanguage)}
            options={LANGS.map((l) => ({ value: l.key, label: `${l.flag} ${l.label}` }))}
          />
          <Button
            icon={<PlusOutlined />}
            onClick={() => setOpen(true)}
          >
            记一次成绩
          </Button>
        </div>

        {list.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`还没有${langMeta(lang).label}成绩，做完一套模考就记一笔`} />
        ) : (
          <>
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={chartData} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e3eeeb" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#9ca3af' }} />
                <YAxis tick={{ fontSize: 11, fill: '#9ca3af' }} domain={lang === 'en' ? [0, 9] : ['auto', 'auto']} />
                <Tooltip labelFormatter={(_, p) => p?.[0]?.payload?.exam ?? ''} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {activeSeries.map((se) => (
                  <Line
                    key={se.key}
                    type="monotone"
                    dataKey={se.key}
                    name={se.label}
                    stroke={se.color}
                    strokeWidth={se.key === 'overall' ? 2.5 : 1.8}
                    dot={{ r: 3 }}
                    connectNulls
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
            <div style={{ marginTop: 8 }}>
              {[...list].reverse().map((s) => (
                <div
                  key={s.id}
                  style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderTop: '1px dashed #e3eeeb', fontSize: 13 }}
                >
                  <span style={{ color: '#9ca3af', width: 44 }}>{dayjs(s.date).format('MM/DD')}</span>
                  <span style={{ flex: 1, color: '#1e1826' }}>
                    {s.exam}
                    <span style={{ color: '#6b7280', marginLeft: 8 }}>
                      {SERIES.filter((se) => s[se.key] > 0).map((se) => `${se.label} ${s[se.key]}`).join(' · ')}
                    </span>
                    {s.note && <span style={{ color: '#9ca3af', marginLeft: 8 }}>{s.note}</span>}
                  </span>
                  <Popconfirm title="删除这条成绩？" okText="删除" cancelText="取消" onConfirm={() => handleDelete(s.id)}>
                    <Button type="text" size="small" icon={<DeleteOutlined />} style={{ color: '#9ca3af' }} />
                  </Popconfirm>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <Modal
        title={`记一次${langMeta(lang).label}成绩`}
        open={open}
        onOk={handleSave}
        onCancel={() => setOpen(false)}
        okText="保存"
        cancelText="取消"
        confirmLoading={saving}
        destroyOnHidden
      >
        <p style={{ fontSize: 12, color: '#9ca3af', marginTop: 0 }}>{SCORE_HINT[lang]}，没考的项留空。</p>
        {/* destroyOnHidden 每次打开都重建表单，initialValues 即可重置 */}
        <Form form={form} layout="vertical" requiredMark={false} initialValues={{ date: dayjs() }}>
          <div style={{ display: 'flex', gap: 12 }}>
            <Form.Item name="date" label="日期" rules={[{ required: true }]} style={{ width: 140 }}>
              <DatePicker allowClear={false} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="exam" label="考试 / 模考" rules={[{ required: true, message: '填一下是哪套题' }]} style={{ flex: 1 }}>
              <Input placeholder="如：剑雅 19 G 类 Test 1" />
            </Form.Item>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {SERIES.map((se) => (
              <Form.Item key={se.key} name={se.key} label={se.label} style={{ flex: 1 }}>
                <InputNumber min={0} max={1000} step={0.5} style={{ width: '100%' }} />
              </Form.Item>
            ))}
          </div>
          <Form.Item name="note" label="备注">
            <Input placeholder="如：听力 30/40、阅读 Section 3 时间不够" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
