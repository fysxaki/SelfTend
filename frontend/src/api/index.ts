import axios from 'axios'
import type { AnalyticsItem, ChatMessage, EnergyLog, JobApplication, LightsOutLog, QueueDomain, QueueHeartbeat, QueueTask, Prize, RedemptionLog, ReviewLog, Season, SleepLog, Task, TaskLog, UserStats, Wish, WorryNote } from '@/types'

export const http = axios.create({
  baseURL: '/api',
  timeout: 10000,
})

// 请求拦截：自动带上访问码
http.interceptors.request.use((config) => {
  const code = localStorage.getItem('selftend_code')
  if (code) {
    config.headers['X-Access-Code'] = code
  }
  return config
})

// 响应拦截：401（访问码错）或 503 未配置 ACCESS_CODE 都跳转登录，登录页会显示具体原因
http.interceptors.response.use(
  (res) => res.data,
  (err) => {
    const status = err.response?.status
    const accessCodeMissing = status === 503 && String(err.response?.data?.error ?? '').includes('ACCESS_CODE')
    if ((status === 401 || accessCodeMissing) && window.location.pathname !== '/login') {
      localStorage.removeItem('selftend_code')
      window.location.href = '/login'
    }
    return Promise.reject(err)
  },
)

// Auth
export const login = (code: string) =>
  axios.post<{ ok: boolean }, { ok: boolean }>('/api/auth/login', { code })

// Season
export const getSeason = (id: number) => http.get<Season, Season>(`/seasons/${id}`)
export const getSeasons = () => http.get<Season[], Season[]>('/seasons')
export const createSeason = (data: Omit<Season, 'id' | 'created_at'>) =>
  http.post<Season, Season>('/seasons', data)
export const updateSeason = (id: number, data: Partial<Season>) =>
  http.put<Season, Season>(`/seasons/${id}`, data)

// Tasks
export const getTasks = (seasonId: number, type?: string) =>
  http.get<Task[], Task[]>(`/seasons/${seasonId}/tasks`, { params: { type } })
export const getIncompleteSeasonTasks = (seasonId: number) =>
  http.get<Task[], Task[]>(`/seasons/${seasonId}/incomplete-tasks`)
export const inheritTasks = (newSeasonId: number, taskIds: number[]) =>
  http.post<{ created: number }, { created: number }>(`/seasons/${newSeasonId}/inherit-tasks`, { task_ids: taskIds })
export const createTask = (data: Omit<Task, 'id'>) =>
  http.post<Task, Task>('/tasks', data)
export const updateTask = (id: number, data: Partial<Task>) =>
  http.put<Task, Task>(`/tasks/${id}`, data)
export const deleteTask = (id: number) => http.delete(`/tasks/${id}`)

// TaskLog
export type CompleteTaskResult = { task_log: TaskLog }
export const completeTask = (taskId: number, note?: string, expOverride?: number) =>
  http.post<CompleteTaskResult, CompleteTaskResult>('/task-logs', {
    task_id: taskId,
    note,
    ...(expOverride !== undefined ? { exp_override: expOverride } : {}),
  })
export const undoTask = (taskId: number) =>
  http.delete(`/task-logs/undo/${taskId}`)
export const getTaskLogs = (taskId: number) =>
  http.get<TaskLog[], TaskLog[]>('/task-logs', { params: { task_id: taskId } })

// UserStats
export const getUserStats = () => http.get<UserStats, UserStats>('/stats')

// Prizes
export const getPrizes = () => http.get<Prize[], Prize[]>('/prizes')
export const createPrize = (data: Omit<Prize, 'id' | 'redeemed' | 'redeemed_at'>) =>
  http.post<Prize, Prize>('/prizes', data)
export const updatePrize = (id: number, data: Partial<Prize>) =>
  http.put<Prize, Prize>(`/prizes/${id}`, data)
export const deletePrize = (id: number) => http.delete(`/prizes/${id}`)
export const redeemPrize = (id: number) =>
  http.post<{ prize: Prize; stats: UserStats }, { prize: Prize; stats: UserStats }>(
    `/prizes/${id}/redeem`,
  )
export const getRedemptions = () =>
  http.get<RedemptionLog[], RedemptionLog[]>('/redemptions')

// SleepLogs
export const createSleepLog = (data: { date?: string; sleep_time: string; wake_time?: string }) =>
  http.post<SleepLog, SleepLog>('/sleep-logs', data)
export const getSleepLogs = (params?: { start_date?: string; end_date?: string }) =>
  http.get<SleepLog[], SleepLog[]>('/sleep-logs', { params })
export const updateSleepLog = (id: number, data: { sleep_time: string; wake_time?: string }) =>
  http.put<SleepLog, SleepLog>(`/sleep-logs/${id}`, data)
export const deleteSleepLog = (id: number) => http.delete(`/sleep-logs/${id}`)

// EnergyLogs
export const createEnergyLog = (data: { date?: string; energy_level: number; note?: string }) =>
  http.post<EnergyLog, EnergyLog>('/energy-logs', data)
export const getEnergyLogs = (params?: { start_date?: string; end_date?: string }) =>
  http.get<EnergyLog[], EnergyLog[]>('/energy-logs', { params })
export const updateEnergyLog = (id: number, data: { energy_level: number; note?: string }) =>
  http.put<EnergyLog, EnergyLog>(`/energy-logs/${id}`, data)
export const deleteEnergyLog = (id: number) => http.delete(`/energy-logs/${id}`)

// Analytics
export const getAnalytics = (params?: { start_date?: string; end_date?: string }) =>
  http.get<AnalyticsItem[], AnalyticsItem[]>('/analytics', { params })

// Review
export const chat = (messages: ChatMessage[], model?: string) =>
  http.post<{ reply: string }, { reply: string }>('/review/chat', { messages, model }, { timeout: 60000 })
export const saveReview = (summary: string) =>
  http.post<ReviewLog, ReviewLog>('/review/save', { summary })
export const getReviews = (limit = 30) =>
  http.get<ReviewLog[], ReviewLog[]>('/review/logs', { params: { limit } })

// 焦虑暂存箱
export const createWorry = (data: { content: string; handle_date?: string }) =>
  http.post<WorryNote, WorryNote>('/worries', data)
export const getWorries = (status?: 'due' | 'pending' | 'resolved') =>
  http.get<WorryNote[], WorryNote[]>('/worries', { params: status ? { status } : {} })
export const updateWorry = (id: number, data: { content?: string; handle_date?: string }) =>
  http.put<WorryNote, WorryNote>(`/worries/${id}`, data)
export const resolveWorry = (id: number, resolved: boolean) =>
  http.post<WorryNote, WorryNote>(`/worries/${id}/resolve`, { resolved })
export const deleteWorry = (id: number) => http.delete(`/worries/${id}`)

// 心愿（特殊礼物）
export type WishListResp = { wishes: Wish[]; price_cap_yuan: number; max_concurrent: number }
export const getWishes = () => http.get<WishListResp, WishListResp>('/wishes')
export const createWish = (data: { title: string; reason?: string; price_yuan: number; target_exp?: number; prize_id?: number | null }) =>
  http.post<Wish, Wish>('/wishes', data)
export const updateWish = (id: number, data: { title: string; reason?: string; price_yuan: number; prize_id?: number | null }) =>
  http.put<Wish, Wish>(`/wishes/${id}`, data)
export const deleteWish = (id: number) => http.delete(`/wishes/${id}`)
export const linkWishPrize = (id: number, prizeId: number) =>
  http.post<Wish, Wish>(`/wishes/${id}/link-prize`, { prize_id: prizeId })
export type ContributeWishResp = { wish: Wish; applied: number; spendable_exp: number }
export const contributeWish = (id: number, amount: number) =>
  http.post<ContributeWishResp, ContributeWishResp>(`/wishes/${id}/contribute`, { amount })

// 通用用户配置（key-value）
export const getUserConfig = (key: string) =>
  http.get<{ key: string; value: string }, { key: string; value: string }>(`/config/${key}`)
export const setUserConfig = (key: string, value: string) =>
  http.put<{ key: string; value: string }, { key: string; value: string }>(`/config/${key}`, { value })

// 睡前锚点打卡（night = 这一晚的日期，凌晨 6 点前算前一晚）
export type WindDownChecksResp = { keys: string[]; exp_delta?: number }
export const getWindDownChecks = (night: string) =>
  http.get<WindDownChecksResp, WindDownChecksResp>('/wind-down/checks', { params: { night } })
export const setWindDownCheck = (night: string, stepKey: string, checked: boolean) =>
  http.post<WindDownChecksResp, WindDownChecksResp>('/wind-down/checks', { night_date: night, step_key: stepKey, checked })

// 关灯打卡（测量入睡耗时，不发积分）
export const getLightsOut = (params: { start_date: string; end_date: string }) =>
  http.get<LightsOutLog[], LightsOutLog[]>('/lights-out', { params })
export const setLightsOut = (night: string, time: string) =>
  http.put<LightsOutLog, LightsOutLog>('/lights-out', { night_date: night, time })
export const deleteLightsOut = (night: string) => http.delete(`/lights-out/${night}`)

// 找工作：投递看板
export type JobInput = Omit<JobApplication, 'id' | 'created_at' | 'updated_at'>
export const getJobs = () => http.get<JobApplication[], JobApplication[]>('/jobs')
export const createJob = (data: Partial<JobInput>) => http.post<JobApplication, JobApplication>('/jobs', data)
export const updateJob = (id: number, data: JobInput) => http.put<JobApplication, JobApplication>(`/jobs/${id}`, data)
export const deleteJob = (id: number) => http.delete(`/jobs/${id}`)

// 待发任务队列：点按钮申请，不派活、不扣分
export type QueueTodayResp = { today: QueueTask[]; queued: number; heartbeat: QueueHeartbeat }
export type QueueRequestResp = { task: QueueTask | null; empty: boolean; heartbeat?: QueueHeartbeat }
export const getQueueToday = (domain: QueueDomain) =>
  http.get<QueueTodayResp, QueueTodayResp>('/queue/today', { params: { domain } })
export const requestQueueTask = (domain: QueueDomain) =>
  http.post<QueueRequestResp, QueueRequestResp>('/queue/request', { domain })
export const completeQueueTask = (id: number) => http.post<{ exp: number }, { exp: number }>(`/queue/tasks/${id}/complete`)
export const skipQueueTask = (id: number, reason: string) => http.post(`/queue/tasks/${id}/skip`, { reason })
export const undoQueueTask = (id: number) => http.post(`/queue/tasks/${id}/undo`)
// DeepSeek 兜底：只在用户点了确认弹窗后调用；生成要 10~60 秒，超时放宽
export type QueueFallbackResp = { inserted: number; skipped_duplicate: number; batch: string }
export const generateQueueFallback = (domain: QueueDomain) =>
  http.post<QueueFallbackResp, QueueFallbackResp>('/queue/fallback', { domain, confirm: true }, { timeout: 130000 })
export const noteQueueTask = (id: number, note: string) =>
  http.post<{ note: string }, { note: string }>(`/queue/tasks/${id}/note`, { note })
