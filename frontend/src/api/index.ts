import axios from 'axios'
import type { AnalyticsItem, ChatMessage, EnergyLog, LightsOutLog, Prize, RedemptionLog, ReviewLog, Season, SleepLog, StudyGoal, StudyLanguage, StudyOverview, StudyScore, StudySkill, StudyTask, Task, TaskLog, UserStats, Wish, WorryNote } from '@/types'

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

// 学习（完成只加分不扣分；计划由每周定时任务写入）
export type StudyTaskInput = {
  language: StudyLanguage
  skill: StudySkill
  title: string
  note?: string
  source?: string
  minutes: number
  exp?: number
}
export type StudyCompleteResp = { task: StudyTask; exp: number }
export const getStudyOverview = () => http.get<StudyOverview, StudyOverview>('/study/overview')
export const updateStudyGoal = (id: number, data: Pick<StudyGoal, 'target' | 'deadline' | 'priority' | 'note'>) =>
  http.put<StudyGoal, StudyGoal>(`/study/goals/${id}`, data)
export const createStudyTask = (data: StudyTaskInput) => http.post<StudyTask, StudyTask>('/study/tasks', data)
export const deleteStudyTask = (id: number) => http.delete(`/study/tasks/${id}`)
export const completeStudyTask = (id: number) =>
  http.post<StudyCompleteResp, StudyCompleteResp>(`/study/tasks/${id}/complete`)
export const undoStudyTask = (id: number) => http.post(`/study/tasks/${id}/undo`)
export const completeStudyFallback = (language: StudyLanguage) =>
  http.post<StudyCompleteResp, StudyCompleteResp>('/study/fallback', { language })
export const getStudyScores = () => http.get<StudyScore[], StudyScore[]>('/study/scores')
export const createStudyScore = (data: Omit<StudyScore, 'id' | 'created_at'>) =>
  http.post<StudyScore, StudyScore>('/study/scores', data)
export const deleteStudyScore = (id: number) => http.delete(`/study/scores/${id}`)
