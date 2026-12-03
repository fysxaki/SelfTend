import {
  CheckCircleFilled,
  DeleteOutlined,
  EditOutlined,
  GiftOutlined,
  HeartOutlined,
  PlusOutlined,
} from '@ant-design/icons'
import { Button, Form, Input, InputNumber, Modal, Progress, Select, Space, Spin, message } from 'antd'
import { useEffect, useState } from 'react'
import { contributeWish, createWish, deleteWish, getPrizes, getWishes, linkWishPrize, updateWish } from '@/api'
import { FloatingDecorations } from '@/components/Decorations'
import { useAppStore } from '@/stores/useAppStore'
import type { Prize, Wish } from '@/types'
import { formatExp } from '@/utils/task'

export default function WishPage() {
  const { stats, fetchStats } = useAppStore()
  const [wishes, setWishes] = useState<Wish[]>([])
  const [priceCap, setPriceCap] = useState(1500)
  const [maxConcurrent, setMaxConcurrent] = useState(1)
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingWish, setEditingWish] = useState<Wish | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [form] = Form.useForm()
  const [fillWish, setFillWish] = useState<Wish | null>(null)
  const [fillAmount, setFillAmount] = useState<number>(0)
  const [filling, setFilling] = useState(false)
  const [prizes, setPrizes] = useState<Prize[]>([])
  const [linkWish, setLinkWish] = useState<Wish | null>(null)
  const [linkPrizeId, setLinkPrizeId] = useState<number>()
  const [linking, setLinking] = useState(false)
  const prizeName = (id?: number | null) => (id ? prizes.find((p) => p.id === id)?.name : undefined)

  const load = async () => {
    setLoading(true)
    try {
      const [resp, prizeList] = await Promise.all([getWishes(), getPrizes().catch(() => [] as Prize[])])
      setWishes(resp.wishes || [])
      setPrizes(prizeList)
      setPriceCap(resp.price_cap_yuan)
      setMaxConcurrent(resp.max_concurrent)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const active = wishes.filter((w) => w.status === 'active')
  const done = wishes.filter((w) => w.status === 'done')
  const canAdd = active.length < maxConcurrent

  const openCreate = () => {
    setEditingWish(null)
    form.resetFields()
    setModalOpen(true)
  }

  const openLink = (wish: Wish) => {
    setLinkWish(wish)
    setLinkPrizeId(undefined)
  }

  const handleLink = async () => {
    if (!linkWish || !linkPrizeId) return
    setLinking(true)
    try {
      await linkWishPrize(linkWish.id, linkPrizeId)
      message.success(`🎁 已关联，商店里的「${prizeName(linkPrizeId)}」标记为已兑换`)
      setLinkWish(null)
      load()
    } catch (e) {
      message.error((e as { response?: { data?: { error?: string } } })?.response?.data?.error || '关联失败')
    } finally {
      setLinking(false)
    }
  }

  const openEdit = (wish: Wish) => {
    setEditingWish(wish)
    form.setFieldsValue({ title: wish.title, reason: wish.reason, price_yuan: wish.price_yuan, prize_id: wish.prize_id ?? undefined })
    setModalOpen(true)
  }

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields()
      setSubmitting(true)
      // prize_id 传 0 表示不关联（编辑时清空选择即解除关联）
      const data = { title: values.title, reason: values.reason, price_yuan: values.price_yuan, prize_id: values.prize_id ?? 0 }
      if (editingWish) {
        const updated = await updateWish(editingWish.id, data)
        message.success(updated.status === 'done' ? '🎉 改价后已经挣够了，心愿还清！' : '已更新心愿')
      } else {
        await createWish(data)
        message.success('心愿已启用，从现在起每一分都在替你挣回它 🌱')
      }
      setModalOpen(false)
      await Promise.all([load(), fetchStats()])
    } catch (e) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error
      if (msg) message.error(msg)
    } finally {
      setSubmitting(false)
    }
  }

  const spendable = stats?.spendable_exp ?? 0
  const fillRemaining = fillWish ? Math.max(0, fillWish.target_exp - fillWish.earned_exp) : 0
  // 最多能填：可用积分和剩余目标取小；快捷档位按可用积分的比例算
  const fillMax = Math.min(spendable, fillRemaining)
  const quickAmount = (ratio: number) => Math.min(fillMax, Math.floor(spendable * ratio * 10) / 10)

  const openFill = (wish: Wish) => {
    setFillWish(wish)
    setFillAmount(0)
    fetchStats()
  }

  const handleFill = async () => {
    if (!fillWish || fillAmount <= 0) return
    setFilling(true)
    try {
      const res = await contributeWish(fillWish.id, fillAmount)
      message.success(
        res.wish.status === 'done'
          ? `🎉 填入 ${formatExp(res.applied)} 分，「${res.wish.title}」已经彻底是你的了！`
          : `🌱 已填入 ${formatExp(res.applied)} 分`,
      )
      setFillWish(null)
      await Promise.all([load(), fetchStats()])
    } catch (e) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error
      if (msg) message.error(msg)
    } finally {
      setFilling(false)
    }
  }

  const handleDelete = (wish: Wish) => {
    Modal.confirm({
      title: `删除「${wish.title}」？`,
      content: '删除不影响你已赚到的积分和等级，只是从心愿列表移除。',
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        await deleteWish(wish.id)
        await load()
      },
    })
  }

  return (
    <div style={{ padding: '24px', maxWidth: 720, margin: '0 auto', position: 'relative', zIndex: 1 }}>
      <FloatingDecorations />

      {/* 标题 */}
      <div style={{ marginBottom: 20, position: 'relative', zIndex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
          <span className="title-highlight" style={{ fontSize: 19, fontWeight: 700, color: '#2f5d59' }}>
            <HeartOutlined style={{ marginRight: 6, color: '#6ba39d' }} />心愿
          </span>
          <span className="font-script" style={{ fontSize: 26, color: '#6ba39d' }}>Wish</span>
        </div>
        <p style={{ fontSize: 13, color: '#6b7280', marginTop: 4 }}>
          真正想要的东西，<strong style={{ color: '#3d6d68' }}>先买下，别再犹豫</strong>。之后新赚的积分 100% 优先注入这里，用自律把它挣成你应得的。
        </p>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: 48 }}><Spin size="large" /></div>
      ) : (
        <>
          {/* 进行中的心愿 */}
          {active.map((w) => (
            <ActiveWishCard key={w.id} wish={w} prizeName={prizeName(w.prize_id)} onDelete={handleDelete} onFill={openFill} onEdit={openEdit} />
          ))}

          {/* 启用入口 / 已满提示 */}
          {canAdd ? (
            <button
              onClick={openCreate}
              style={{
                width: '100%', padding: '18px', borderRadius: 16, cursor: 'pointer',
                border: '1.5px dashed #c8dcd6', background: '#f7faf8', color: '#3d6d68',
                fontSize: 14, fontWeight: 500, display: 'flex', alignItems: 'center',
                justifyContent: 'center', gap: 8, marginBottom: 24, transition: 'all 0.15s',
              }}
            >
              <PlusOutlined /> 启用一个心愿（先买下，再挣回）
            </button>
          ) : (
            <div style={{
              padding: '14px 16px', borderRadius: 12, background: '#f7faf8',
              border: '1px solid #c8dcd6', color: '#6b7280', fontSize: 13, marginBottom: 24,
            }}>
              同时只能进行 {maxConcurrent} 个心愿——先把上面这个挣回来，才能启用下一个。
            </div>
          )}

          {/* 已挣回的（历史） */}
          {done.length > 0 && (
            <section>
              <div style={{ fontSize: 14, fontWeight: 600, color: '#4a8a83', marginBottom: 12 }}>
                你挣回来的 · {done.length}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {done.map((w) => (
                  <div
                    key={w.id}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      background: '#fff', border: '1.5px solid #c8dcd6',
                      borderLeft: '4px solid #4a8a83', borderRadius: 12, padding: '12px 14px',
                    }}
                  >
                    <CheckCircleFilled style={{ color: '#4a8a83', fontSize: 18 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 500, color: '#1e1826' }}>{w.title}</div>
                      {w.reason && <div style={{ fontSize: 12, color: '#9ca3af', marginTop: 2 }}>{w.reason}</div>}
                      {prizeName(w.prize_id) && (
                        <div style={{ fontSize: 12, color: '#4a8a83', marginTop: 2 }}>🎁 商店奖品「{prizeName(w.prize_id)}」已兑换</div>
                      )}
                    </div>
                    <span style={{ fontSize: 12, color: '#4a8a83', fontWeight: 600, flexShrink: 0 }}>
                      已还清 {formatExp(w.target_exp)}
                    </span>
                    {!w.prize_id && (
                      <Button size="small" type="text" icon={<GiftOutlined />} title="关联商店奖品" onClick={() => openLink(w)} style={{ color: '#4a8a83' }} />
                    )}
                    <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => handleDelete(w)} />
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {/* 用现有积分填入 */}
      <Modal
        title={fillWish ? `用现有积分填入「${fillWish.title}」` : ''}
        open={!!fillWish}
        onOk={handleFill}
        onCancel={() => setFillWish(null)}
        confirmLoading={filling}
        okText="填入"
        cancelText="取消"
        okButtonProps={{ disabled: fillAmount <= 0 }}
        destroyOnHidden
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#6b7280', margin: '8px 0 14px' }}>
          <span>可用积分 <strong style={{ color: '#3d6d68' }}>{formatExp(spendable)}</strong></span>
          <span>心愿还差 <strong style={{ color: '#3d6d68' }}>{formatExp(fillRemaining)}</strong></span>
        </div>
        <Space size={8} style={{ marginBottom: 12 }}>
          {[0, 0.5, 1].map((r) => (
            <Button
              key={r}
              type={fillAmount === quickAmount(r) ? 'primary' : 'default'}
              onClick={() => setFillAmount(quickAmount(r))}
            >
              {r === 0 ? '0' : `${r * 100}%`}
            </Button>
          ))}
        </Space>
        <InputNumber
          min={0}
          max={fillMax}
          step={1}
          precision={1}
          value={fillAmount}
          onChange={(v) => setFillAmount(Math.min(fillMax, v ?? 0))}
          addonAfter="分"
          style={{ width: '100%' }}
        />
        <div style={{ fontSize: 12, color: '#9ca3af', marginTop: 8 }}>
          50% / 100% 按可用积分计算，最多填到心愿还差的数。只扣可用积分，不影响总经验和等级。
        </div>
      </Modal>

      {/* 启用心愿弹窗 */}
      <Modal
        title={linkWish ? `「${linkWish.title}」关联商店奖品` : ''}
        open={!!linkWish}
        onCancel={() => setLinkWish(null)}
        onOk={handleLink}
        okText="关联并标记已兑换"
        cancelText="取消"
        okButtonProps={{ disabled: !linkPrizeId }}
        confirmLoading={linking}
        destroyOnHidden
      >
        <p style={{ color: '#6b7280', fontSize: 13, marginBottom: 12 }}>
          这个心愿已经还清，关联后商店里的奖品会立即标记为已兑换，不扣积分。关联后不能撤销。
        </p>
        <Select
          style={{ width: '100%' }}
          showSearch
          optionFilterProp="label"
          placeholder="选择商店里的奖品"
          value={linkPrizeId}
          onChange={setLinkPrizeId}
          options={prizes
            .filter((p) => !p.redeemed && !p.active_wish_id)
            .map((p) => ({ value: p.id, label: `${p.name}（${formatExp(p.cost)} 分）` }))}
        />
      </Modal>

      <Modal
        title={editingWish ? '修改心愿' : '启用一个心愿'}
        open={modalOpen}
        onOk={handleSubmit}
        onCancel={() => setModalOpen(false)}
        confirmLoading={submitting}
        okText={editingWish ? '保存' : '启用'}
        cancelText="取消"
      >
        <p style={{ color: '#6b7280', fontSize: 13, margin: '8px 0 16px' }}>
          {editingWish
            ? `价格改了，要挣回的积分跟着变；已挣回的 ${formatExp(editingWish.earned_exp)} 分保留。`
            : '先用真钱把它买下来（别再犹豫、别再丢），登记在这里，之后每一分都在替你挣回它。'}
        </p>
        <Form form={form} layout="vertical">
          <Form.Item name="title" label="想要什么" rules={[{ required: true, message: '填一下心愿名称' }]}>
            <Input placeholder="例：导弹英雄 + 狙击 账号" />
          </Form.Item>
          <Form.Item name="reason" label="为什么想要（给自己的一句话）">
            <Input.TextArea
              placeholder="例：初中就想要，省饭钱都没舍得买，这次不留遗憾了"
              autoSize={{ minRows: 2, maxRows: 4 }}
            />
          </Form.Item>
          <Form.Item
            name="price_yuan"
            label={`花了多少钱（单笔上限 ¥${priceCap}）`}
            rules={[{ required: true, message: '填一下价格' }]}
            extra={`要挣回的积分 = 价格数字（1 分 = 1 元）。超过 ¥${priceCap} 的大额心愿，建议走「先攒够再买」。`}
          >
            <InputNumber
              min={1}
              max={priceCap}
              step={1}
              addonBefore="¥"
              style={{ width: '100%' }}
              placeholder="498"
            />
          </Form.Item>
          <Form.Item
            name="prize_id"
            label="对应奖励商店里的奖品（可选）"
            extra="关联后，挣回期间商店里这个奖品不能再用积分兑换；心愿还清时自动标记为已兑换，不扣积分。"
          >
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="不关联"
              options={prizes
                .filter((p) => !p.redeemed && (!p.active_wish_id || p.active_wish_id === editingWish?.id))
                .map((p) => ({ value: p.id, label: `${p.name}（${formatExp(p.cost)} 分）` }))}
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}

function ActiveWishCard({ wish, prizeName, onDelete, onFill, onEdit }: {
  wish: Wish
  prizeName?: string
  onDelete: (w: Wish) => void
  onFill: (w: Wish) => void
  onEdit: (w: Wish) => void
}) {
  // 惩罚可能把进度扣成负数，进度条按 0 显示，数字照实展示
  const pct = wish.target_exp > 0 ? Math.max(0, Math.min(100, Math.round((wish.earned_exp / wish.target_exp) * 100))) : 0
  const remaining = Math.max(0, wish.target_exp - wish.earned_exp)

  return (
    <div
      style={{
        background: 'linear-gradient(135deg, #e6f1ee 0%, #f4f9f7 100%)',
        border: '1.5px solid #9bc9c3',
        borderRadius: 18,
        padding: '20px 22px',
        marginBottom: 20,
        position: 'relative',
        zIndex: 1,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 11, color: '#4a8a83', letterSpacing: 1, marginBottom: 2 }}>挣回中</div>
          <div style={{ fontSize: 20, fontWeight: 700, color: '#1e1826' }}>{wish.title}</div>
          {wish.reason && (
            <div style={{ fontSize: 13, color: '#6b7280', marginTop: 4, fontStyle: 'italic' }}>
              「{wish.reason}」
            </div>
          )}
          {prizeName && (
            <div style={{ fontSize: 12, color: '#4a8a83', marginTop: 4 }}>🎁 对应商店奖品「{prizeName}」，还清后自动兑换</div>
          )}
        </div>
        <div style={{ display: 'flex', flexShrink: 0 }}>
          <Button size="small" type="text" icon={<EditOutlined />} title="修改" onClick={() => onEdit(wish)} style={{ color: '#4a8a83' }} />
          <Button size="small" type="text" danger icon={<DeleteOutlined />} title="删除" onClick={() => onDelete(wish)} />
        </div>
      </div>

      <div style={{ marginTop: 16 }}>
        <Progress
          percent={pct}
          strokeColor={{ from: '#6ba39d', to: '#4a8a83' }}
          trailColor="#d1e8e4"
          format={(p) => <span style={{ color: '#3d6d68', fontWeight: 600 }}>{p}%</span>}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#6b7280', marginTop: 4 }}>
          <span>已挣回 <strong style={{ color: '#3d6d68' }}>{formatExp(wish.earned_exp)}</strong> / {formatExp(wish.target_exp)} 分</span>
          <span>还差 {formatExp(remaining)} 分</span>
        </div>
      </div>

      <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 220px', fontSize: 12, color: '#4a8a83', background: 'rgba(255,255,255,0.6)', borderRadius: 8, padding: '8px 12px' }}>
          🌱 新赚的积分正在 100% 自动注入这里。填满那天，它就彻底是你应得的了。
        </div>
        <Button onClick={() => onFill(wish)} style={{ color: '#3d6d68', borderColor: '#9bc9c3', flexShrink: 0 }}>
          用积分填入
        </Button>
      </div>
    </div>
  )
}
