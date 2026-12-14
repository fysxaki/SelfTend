import type { JobChannel, JobDirection, JobRegion, JobStatus } from '@/types'

export const CHANNEL_LABEL: Record<JobChannel, string> = {
  boss: 'Boss 直聘',
  liepin: '猎聘',
  maimai: '脉脉',
  linkedin: 'LinkedIn',
  official: '官网',
  referral: '内推',
  other: '其他',
}

export const REGION_LABEL: Record<JobRegion, string> = { cn: '国内', overseas: '海外' }

export const DIRECTION_LABEL: Record<JobDirection, string> = {
  fullstack: '全栈',
  fde: 'FDE',
  data: '数据分析',
  frontend: '前端',
  other: '其他',
}

export const STATUS_META: Record<JobStatus, { label: string; color: string }> = {
  applied: { label: '已投递', color: 'default' },
  talking: { label: '沟通中', color: 'blue' },
  interview: { label: '面试中', color: 'orange' },
  offer: { label: 'Offer', color: 'green' },
  rejected: { label: '挂了', color: 'red' },
  closed: { label: '不考虑', color: 'default' },
}

// 看板筛选：进行中 = 还在等结果的
export const FILTERS = [
  { key: 'active', label: '进行中', statuses: ['applied', 'talking', 'interview'] as JobStatus[] },
  { key: 'offer', label: 'Offer', statuses: ['offer'] as JobStatus[] },
  { key: 'ended', label: '已结束', statuses: ['rejected', 'closed'] as JobStatus[] },
  { key: 'all', label: '全部', statuses: [] as JobStatus[] },
]

export const toOptions = <K extends string>(rec: Record<K, string>) =>
  (Object.keys(rec) as K[]).map((k) => ({ value: k, label: rec[k] }))
