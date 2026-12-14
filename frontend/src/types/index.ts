export type TaskCategory = 'health' | 'work' | 'life' | 'mood'
export type TaskType = 'daily' | 'weekly' | 'season' | 'once'
export type TaskDifficulty = 'easy' | 'normal' | 'hard'
export type PrizeCategory = 'camera' | 'watch' | 'phone' | 'other'

// 任务的「完成方式」选项。例如 洗脸 任务可以配 [早上 0.5, 晚上 0.5, 早晚 1.0]
export interface TaskVariant {
  label: string
  icon?: string
  exp: number
}

export interface Season {
  id: number
  name: string
  theme: string
  start_date: string
  end_date: string
  created_at: string
}

export interface Task {
  id: number
  season_id: number
  title: string
  description: string
  category: TaskCategory
  type: TaskType
  difficulty: TaskDifficulty
  exp_reward: number
  sort_order: number
  // 后端以 JSON 字符串存储；前端读写时序列化/反序列化
  variants?: string
  completed_today?: boolean
  completed_this_week?: boolean
  completed_in_season?: boolean
}

export interface TaskLog {
  id: number
  task_id: number
  completed_at: string
  note: string
  exp_awarded: number
}

export interface UserStats {
  id: number
  total_exp: number
  spendable_exp: number
  level: number
  current_streak: number
  longest_streak: number
  last_active_date: string
}

export interface Prize {
  id: number
  name: string
  description: string
  category: PrizeCategory
  cost: number
  redeemed: boolean
  redeemed_at: string | null
  active_wish_id?: number | null  // 被挣回中的心愿关联时非空：不能再用积分兑换
}

// AI Agent 写操作待确认方案（后端只提议，前端确认后调现有接口执行）
export interface AgentProposal {
  action_type: 'complete_task' | 'log_energy' | 'add_worry' | 'redeem_prize'
  params: Record<string, unknown>
  human_summary: string
}

export interface RedemptionLog {
  id: number
  prize_id: number
  prize_name: string
  prize_category: PrizeCategory
  cost: number
  redeemed_at: string
  source?: string  // 'wish' = 心愿还清自动兑换（不扣积分）
}

export interface SleepLog {
  id: number
  date: string        // YYYY-MM-DD
  sleep_time: string  // HH:MM
  wake_time: string   // HH:MM
  duration: number    // 小时
  penalized: boolean
  penalty_exp: number
  bonus_exp: number   // 正数=时长奖励，负数=不足6小时惩罚
  wake_bonus_exp: number  // 固定时间起床奖励
  asleep_minutes: number  // Garmin 实际睡着分钟数，0 = 无数据
  awake_minutes: number   // Garmin 夜间清醒分钟数
  source: string
  created_at: string
}

// 关灯打卡：night_date 是这一晚的日期（凌晨 6 点前算前一晚），对应次日起床那天的睡眠记录
export interface LightsOutLog {
  id: number
  night_date: string
  time: string        // HH:MM
}

export interface EnergyLog {
  id: number
  date: string        // YYYY-MM-DD
  energy_level: number // 1-4：1=差 2=一般 3=良好 4=优秀（对齐 Garmin 分级）
  sleep_score: number  // Garmin 原始睡眠分数 0-100，0 表示无（手动记录）
  note: string
  source?: string
  created_at: string
}

export interface AnalyticsItem {
  date: string
  sleep_time: string
  duration: number
  energy_level: number // 1-4，0 表示未记录
  sleep_score: number  // Garmin 原始睡眠分数 0-100，0 表示无
  penalized: boolean
  penalty_exp: number
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface ReviewLog {
  id: number
  date: string
  summary: string
  created_at: string
}

export interface WorryNote {
  id: number
  content: string
  handle_date: string      // YYYY-MM-DD 计划处理日期
  resolved: boolean
  resolved_at: string | null
  created_at: string
}

export interface Wish {
  id: number
  title: string
  reason: string
  price_yuan: number
  target_exp: number
  earned_exp: number
  status: 'active' | 'done'
  purchased_at: string
  done_at: string | null
  prize_id?: number | null  // 对应奖励商店里的奖品，还清时自动标记已兑换
  created_at: string
}

// 找工作
export type JobChannel = 'boss' | 'liepin' | 'maimai' | 'linkedin' | 'official' | 'referral' | 'other'
export type JobRegion = 'cn' | 'overseas'
export type JobDirection = 'fullstack' | 'fde' | 'data' | 'frontend' | 'other'
export type JobStatus = 'applied' | 'talking' | 'interview' | 'offer' | 'rejected' | 'closed'

export interface JobApplication {
  id: number
  company: string
  role: string
  channel: JobChannel
  region: JobRegion
  direction: JobDirection
  jd_url: string
  status: JobStatus
  applied_date: string
  next_step: string
  note: string
  created_at: string
  updated_at: string
}

// 待发任务队列（找工作 / 学习通用）
export type QueueDomain = 'job' | 'study'
export type QueueStatus = 'queued' | 'assigned' | 'done' | 'skipped' | 'expired' | 'void'

export interface QueueTask {
  id: number
  domain: QueueDomain
  title: string
  detail: string
  minutes: number
  exp: number
  reason: string
  source: 'claude' | 'deepseek' | 'template' | 'manual'
  priority: number
  batch: string
  status: QueueStatus
  assigned_date: string
  done_at: string | null
  skip_reason: string
  note: string
  exp_awarded: number
  created_at: string
}

export interface QueueHeartbeat {
  last_heartbeat: string
  days_since: number // -1 = 从没运行过
  stale: boolean
}
