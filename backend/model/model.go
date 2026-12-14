package model

import "time"

type Season struct {
	ID        uint      `json:"id" gorm:"primaryKey"`
	Name      string    `json:"name"`
	Theme     string    `json:"theme"`
	StartDate string    `json:"start_date"`
	EndDate   string    `json:"end_date"`
	CreatedAt time.Time `json:"created_at"`
}

type Task struct {
	ID          uint    `json:"id" gorm:"primaryKey"`
	SeasonID    uint    `json:"season_id"`
	Title       string  `json:"title"`
	Description string  `json:"description"`
	Category    string  `json:"category"`   // health / work / life / mood
	Type        string  `json:"type"`       // daily / weekly / season / once
	Difficulty  string  `json:"difficulty"` // easy / normal / hard
	ExpReward   float64 `json:"exp_reward"`
	SortOrder   int     `json:"sort_order"`
	// Variants 完成方式可选配置（JSON 字符串）。
	// 格式：[{"label":"早上","icon":"🌅","exp":0.5}, ...]
	// 留空或 [] 表示单击直接完成；非空则点击时弹窗选择。
	Variants string `json:"variants" gorm:"type:text;default:''"`
}

type TaskLog struct {
	ID          uint      `json:"id" gorm:"primaryKey"`
	TaskID      uint      `json:"task_id"`
	CompletedAt time.Time `json:"completed_at"`
	Note        string    `json:"note"`
	ExpAwarded  float64   `json:"exp_awarded"` // 实际发放的积分（早晚部分完成时可能与 task.ExpReward 不同）
}

type UserStats struct {
	ID             uint    `json:"id" gorm:"primaryKey"`
	TotalExp       float64 `json:"total_exp"`
	SpendableExp   float64 `json:"spendable_exp"`
	Level          int     `json:"level"`
	CurrentStreak  int     `json:"current_streak"`
	LongestStreak  int     `json:"longest_streak"`
	LastActiveDate string  `json:"last_active_date"`
}

type Prize struct {
	ID          uint       `json:"id" gorm:"primaryKey"`
	Name        string     `json:"name"`
	Description string     `json:"description"`
	Category    string     `json:"category"`
	Cost        float64    `json:"cost"`
	Redeemed    bool       `json:"redeemed"`
	RedeemedAt  *time.Time `json:"redeemed_at"`
	// ActiveWishID 关联到「挣回中」心愿时的心愿 ID（不落库，GetPrizes 时填充）；非空时商店里不能再用积分兑换
	ActiveWishID *uint `json:"active_wish_id" gorm:"-"`
}

// RedemptionLog 兑换流水（快照）。
// 奖品可被编辑/删除，所以这里不存外键关联而是快照当时的名称/分类/花费，
// 这样即使奖品行被删，历史兑换记录仍然完整可查。
type RedemptionLog struct {
	ID            uint      `json:"id" gorm:"primaryKey"`
	PrizeID       uint      `json:"prize_id"`       // 仅作参考，奖品可能已被删
	PrizeName     string    `json:"prize_name"`     // 兑换时的奖品名快照
	PrizeCategory string    `json:"prize_category"` // 兑换时的分类快照
	Cost          float64   `json:"cost"`           // 兑换时花费的积分快照（心愿来源为 0，积分已在挣回心愿时付过）
	RedeemedAt    time.Time `json:"redeemed_at"`    // 兑换时间
	Source        string    `json:"source"`         // 空 = 商店积分兑换；wish = 心愿还清自动兑换
}

// SleepLog 睡眠记录
type SleepLog struct {
	ID         uint    `json:"id" gorm:"primaryKey"`
	Date       string  `json:"date"`        // YYYY-MM-DD (CST)
	SleepTime  string  `json:"sleep_time"`  // HH:MM (CST)，入睡时间
	WakeTime   string  `json:"wake_time"`   // HH:MM (CST)，起床时间，默认 08:52
	Duration   float64 `json:"duration"`    // 睡眠时长（小时）
	Penalized  bool    `json:"penalized"`   // 是否触发晚睡惩罚
	PenaltyExp float64 `json:"penalty_exp"` // 晚睡扣除的积分
	BonusExp   float64 `json:"bonus_exp"`   // 时长奖励/惩罚：正数=奖励，负数=不足6小时惩罚
	// Source 记录来源：空 / "manual"=手动录入；"healthkit"=iOS 健康自动导入；
	// 手动记录优先级更高，自动导入不会覆盖
	Source string `json:"source" gorm:"default:'manual'"`
	// Garmin 同步的实际睡着 / 夜间清醒分钟数，0 表示无数据（手动记录且没被同步补全过）。
	// 睡眠效率 = asleep / (asleep + awake)。Garmin 的睡眠窗口从「检测到睡着」开始，
	// 不含躺下到睡着那段，所以这个效率只反映夜里醒来的情况，反映不了入睡困难。
	AsleepMinutes int `json:"asleep_minutes"`
	AwakeMinutes  int `json:"awake_minutes"`
	// WakeBonusExp 起床时间稳定奖励：与固定起床时间相差不超过 30 分钟时发放，编辑 / 删除时撤销
	WakeBonusExp float64   `json:"wake_bonus_exp"`
	CreatedAt    time.Time `json:"created_at"`
}

// LightsOutLog 关灯打卡：每晚一条，记录躺下关灯的时间，与 Garmin 的入睡时间相减得到「入睡耗时」。
// Garmin 只从检测到睡着才开始记录，看不到躺下到睡着这段，所以需要手动打卡补上。
// 不发积分：这是测量工具，发分会诱导「没躺下也先点」，数据就不准了。
type LightsOutLog struct {
	ID        uint      `json:"id" gorm:"primaryKey"`
	NightDate string    `json:"night_date" gorm:"uniqueIndex"` // 这一晚的日期，凌晨 6 点前算前一晚
	Time      string    `json:"time"`                          // HH:MM，以最后一次躺下为准
	UpdatedAt time.Time `json:"updated_at"`
}

// WindDownCheck 睡前锚点打卡。每晚每个锚点最多一条，取消打卡时撤销已发积分，
// 所以必须存后端（只存浏览器的话，来回勾选就能无限刷分）。
type WindDownCheck struct {
	ID         uint      `json:"id" gorm:"primaryKey"`
	NightDate  string    `json:"night_date" gorm:"uniqueIndex:idx_night_step"` // 这一晚的日期，凌晨 6 点前算前一晚
	StepKey    string    `json:"step_key" gorm:"uniqueIndex:idx_night_step"`
	ExpAwarded float64   `json:"exp_awarded"`
	CreatedAt  time.Time `json:"created_at"`
}

// EnergyLog 每日能量记录
type EnergyLog struct {
	ID          uint   `json:"id" gorm:"primaryKey"`
	Date        string `json:"date"`         // YYYY-MM-DD (CST)
	// EnergyLevel 睡眠质量分级，对齐 Garmin 原生四档：1=POOR 差 2=FAIR 一般 3=GOOD 良好 4=EXCELLENT 优秀
	EnergyLevel int `json:"energy_level"`
	// SleepScore Garmin 原始睡眠分数 0-100；手动记录时为 0（表示无原始分数）
	SleepScore int `json:"sleep_score"`
	Note        string `json:"note"`
	// Source 来源：空 / "manual"=手动录入；"garmin"=身体电量自动同步。
	// 注意：该字段晚于本表加入，历史记录为空值，判断手动记录时空值也按手动处理
	Source    string    `json:"source" gorm:"default:'manual'"`
	CreatedAt time.Time `json:"created_at"`
}

// ReviewLog 每日复盘总结
type ReviewLog struct {
	ID        uint      `json:"id" gorm:"primaryKey"`
	Date      string    `json:"date"`    // YYYY-MM-DD (CST)
	Summary   string    `json:"summary"` // AI 生成的总结
	CreatedAt time.Time `json:"created_at"`
}

// UserConfig 用户配置（key-value）
type UserConfig struct {
	ID    uint   `json:"id" gorm:"primaryKey"`
	Key   string `json:"key" gorm:"uniqueIndex"`
	Value string `json:"value"`
}

// Wish 心愿：独立于普通奖励商店的「特殊礼物」。B 模式——先用真钱买下，
// 之后新增积分 100% 优先注入，把「我纵容了自己」挣成「我应得的」。
// 同时只允许 1 个进行中，单笔价格有上限（护栏，防冲动）。
type Wish struct {
	ID          uint       `json:"id" gorm:"primaryKey"`
	Title       string     `json:"title"`        // 心愿名称
	Reason      string     `json:"reason"`       // 为什么想要（给自己的一句话）
	PriceYuan   float64    `json:"price_yuan"`   // 实际花的钱
	TargetExp   float64    `json:"target_exp"`   // 要挣回的积分目标
	EarnedExp   float64    `json:"earned_exp"`   // 已挣回的积分
	Status      string     `json:"status"`       // active（挣回中）/ done（已还清）
	PurchasedAt time.Time  `json:"purchased_at"` // 买下的时间
	DoneAt      *time.Time `json:"done_at"`      // 还清时间
	PrizeID     *uint      `json:"prize_id"`     // 可选：对应奖励商店里的奖品，心愿还清时自动标记为已兑换
	CreatedAt   time.Time  `json:"created_at"`
}

// WorryNote 焦虑暂存箱：深夜焦虑念头先记下，标一个「处理时间」，
// 到时间再由清醒的自己处理，拦截「凌晨疯狂搜攻略」的死循环。
type WorryNote struct {
	ID         uint       `json:"id" gorm:"primaryKey"`
	Content    string     `json:"content"`                      // 焦虑的念头
	HandleDate string     `json:"handle_date"`                  // YYYY-MM-DD，计划处理这件事的日期
	Resolved   bool       `json:"resolved"`                     // 是否已处理
	ResolvedAt *time.Time `json:"resolved_at"`                  // 处理时间
	CreatedAt  time.Time  `json:"created_at"`                   // 记下的时间
}

// JobApplication 投递记录（找工作看板）
type JobApplication struct {
	ID          uint      `json:"id" gorm:"primaryKey"`
	Company     string    `json:"company"`
	Role        string    `json:"role"`
	Channel     string    `json:"channel"`   // boss / liepin / maimai / linkedin / official / referral / other
	Region      string    `json:"region"`    // cn / overseas
	Direction   string    `json:"direction"` // fullstack / fde / data / frontend / other
	JDURL       string    `json:"jd_url"`
	Status      string    `json:"status" gorm:"index"` // applied / talking / interview / offer / rejected / closed
	AppliedDate string    `json:"applied_date"`        // YYYY-MM-DD
	NextStep    string    `json:"next_step"`
	Note        string    `json:"note"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

// QueueTask 待发任务队列（找工作 / 学习通用）。
// Claude 定时补货写入 queued；用户点「申请」才分配到当天，不派活、不扣分。
// 状态：queued 排队中 → assigned 今天已分配 → done 完成 / skipped 换掉 / expired 当天没做完；
// 排队太久没人领的标 void。所有状态都保留，作为之后出题的依据（不删记录）。
type QueueTask struct {
	ID           uint       `json:"id" gorm:"primaryKey"`
	Domain       string     `json:"domain" gorm:"index"` // job / study
	Title        string     `json:"title"`               // 一句话说清做什么
	Detail       string     `json:"detail"`              // 可选：步骤、链接、提示
	Minutes      int        `json:"minutes"`
	Exp          float64    `json:"exp"`
	Reason       string     `json:"reason"` // 为什么出这个任务
	Source       string     `json:"source"` // claude / deepseek / template / manual
	Priority     int        `json:"priority"`
	Batch        string     `json:"batch" gorm:"index"`
	Status       string     `json:"status" gorm:"index"`
	AssignedDate string     `json:"assigned_date" gorm:"index"` // YYYY-MM-DD (CST)
	DoneAt       *time.Time `json:"done_at"`
	SkipReason   string     `json:"skip_reason"`
	Note         string     `json:"note"` // 完成后一句话反馈：效果如何，给下次出题参考
	ExpAwarded   float64    `json:"exp_awarded"`
	CreatedAt    time.Time  `json:"created_at"`
}
