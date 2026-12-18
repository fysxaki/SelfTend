package handler

import (
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"selftend/model"
)

const (
	queueHeartbeatKey      = "queue_heartbeat_claude" // Claude 最后一次补货运行时间（RFC3339）
	queueStaleDays         = 3                        // 超过这么多天没心跳，界面上提示可以手动切 DeepSeek（不自动切）
	queueVoidAfterDays     = 14                       // 排队这么久没人领就作废，情况已经变了
	queueDedupeDays        = 30                       // 30 天内做过的同名任务不再入队
	queueMaxImport         = 20
	queueProfileKeyPrefix  = "profile_"   // L2 个人档案（目标、方向、偏好）存在 UserConfig，不进代码
	queueSummaryKeyPrefix  = "summary_"   // L1 最新周总结
	queueTemplateKeyPrefix = "templates_" // L3 任务模板库
)

var queueDomains = map[string]bool{"job": true, "study": true}

// defaultQueueExp 没给分时按时长折算。找工作是当前第一优先级，比学习给得多。
func defaultQueueExp(domain string, minutes int) float64 {
	per := 3.0
	if domain == "job" {
		per = 2.0
	}
	return math.Max(2, math.Round(float64(minutes)/per))
}

func queueDomain(c *gin.Context, raw string) (string, bool) {
	if !queueDomains[raw] {
		c.JSON(http.StatusBadRequest, gin.H{"error": "domain 只能是 job / study"})
		return "", false
	}
	return raw, true
}

// expireQueueTasks 惰性收尾：昨天及以前分配了没做完的标过期（不顺延、不扣分），
// 排队太久的作废。每次读写队列前调用，不需要额外的定时器。
func expireQueueTasks(db *gorm.DB) {
	today := todayCSTDate()
	db.Model(&model.QueueTask{}).Where("status = ? AND assigned_date < ?", "assigned", today).
		Update("status", "expired")
	db.Model(&model.QueueTask{}).
		Where("status = ? AND created_at < ?", "queued", time.Now().AddDate(0, 0, -queueVoidAfterDays)).
		Update("status", "void")
}

type heartbeatInfo struct {
	LastHeartbeat string `json:"last_heartbeat"` // RFC3339，空 = 从没运行过
	DaysSince     int    `json:"days_since"`     // -1 = 从没运行过
	Stale         bool   `json:"stale"`
}

func readHeartbeat(db *gorm.DB) heartbeatInfo {
	var cfg model.UserConfig
	if err := db.Where("key = ?", queueHeartbeatKey).First(&cfg).Error; err != nil || cfg.Value == "" {
		return heartbeatInfo{DaysSince: -1, Stale: true}
	}
	t, err := time.Parse(time.RFC3339, cfg.Value)
	if err != nil {
		return heartbeatInfo{LastHeartbeat: cfg.Value, DaysSince: -1, Stale: true}
	}
	days := int(time.Since(t).Hours() / 24)
	return heartbeatInfo{LastHeartbeat: cfg.Value, DaysSince: days, Stale: days >= queueStaleDays}
}

func touchHeartbeat(db *gorm.DB) {
	upsertConfig(db, queueHeartbeatKey, time.Now().UTC().Format(time.RFC3339))
}

// GetQueueToday 页面数据：今天分配过的任务 + 队列余量 + Claude 心跳状态
func GetQueueToday(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		domain, ok := queueDomain(c, c.Query("domain"))
		if !ok {
			return
		}
		expireQueueTasks(db)
		var today []model.QueueTask
		db.Where("domain = ? AND assigned_date = ?", domain, todayCSTDate()).Order("id asc").Find(&today)
		var queued int64
		db.Model(&model.QueueTask{}).Where("domain = ? AND status = ?", domain, "queued").Count(&queued)
		c.JSON(http.StatusOK, gin.H{
			"today":     today,
			"queued":    queued,
			"heartbeat": readHeartbeat(db),
		})
	}
}

type queueDomainReq struct {
	Domain string `json:"domain"`
}

// RequestQueueTask 点「申请一个任务」：取优先级最高的排队任务分配到今天。
// 队列空了不自动降级，只返回 empty + 心跳状态，由界面让用户手动决定。
func RequestQueueTask(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var req queueDomainReq
		if err := c.ShouldBindJSON(&req); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		domain, ok := queueDomain(c, req.Domain)
		if !ok {
			return
		}
		expireQueueTasks(db)
		today := todayCSTDate()
		// 条件更新防并发：连点两次时第二次抢不到同一条，就取下一条
		for attempt := 0; attempt < 5; attempt++ {
			var next model.QueueTask
			if err := db.Where("domain = ? AND status = ?", domain, "queued").
				Order("priority desc, id asc").First(&next).Error; err != nil {
				c.JSON(http.StatusOK, gin.H{"task": nil, "empty": true, "heartbeat": readHeartbeat(db)})
				return
			}
			res := db.Model(&model.QueueTask{}).Where("id = ? AND status = ?", next.ID, "queued").
				Updates(map[string]any{"status": "assigned", "assigned_date": today})
			if res.RowsAffected == 1 {
				db.First(&next, next.ID)
				c.JSON(http.StatusOK, gin.H{"task": next, "empty": false})
				return
			}
		}
		c.JSON(http.StatusConflict, gin.H{"error": "申请太频繁，请重试"})
	}
}

func findTodayQueueTask(db *gorm.DB, c *gin.Context, wantStatus string) (*model.QueueTask, bool) {
	var task model.QueueTask
	if err := db.First(&task, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "任务不存在"})
		return nil, false
	}
	if task.AssignedDate != todayCSTDate() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "只能操作今天的任务"})
		return nil, false
	}
	if task.Status != wantStatus {
		c.JSON(http.StatusBadRequest, gin.H{"error": "任务状态已变化，请刷新页面"})
		return nil, false
	}
	return &task, true
}

func CompleteQueueTask(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		task, ok := findTodayQueueTask(db, c, "assigned")
		if !ok {
			return
		}
		now := time.Now().UTC()
		res := db.Model(&model.QueueTask{}).Where("id = ? AND status = ?", task.ID, "assigned").
			Updates(map[string]any{"status": "done", "done_at": now, "exp_awarded": task.Exp})
		if res.RowsAffected == 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "这个任务已经完成过了"})
			return
		}
		updateUserStats(db, task.Exp)
		c.JSON(http.StatusOK, gin.H{"exp": task.Exp})
	}
}

const (
	queueSkipReasonMax = 100
	queueNoteMax       = 200
)

// clipRunes 按字符（不是字节）截断，避免把中文截成乱码
func clipRunes(s string, max int) string {
	s = strings.TrimSpace(s)
	if r := []rune(s); len(r) > max {
		return string(r[:max])
	}
	return s
}

type skipQueueReq struct {
	Reason string `json:"reason"` // 太难 / 没兴趣 / 没时间 / 其他：自由填写，可空
}

// SkipQueueTask 「换一个」：记下原因（给下次出题参考），不扣分
func SkipQueueTask(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		task, ok := findTodayQueueTask(db, c, "assigned")
		if !ok {
			return
		}
		var req skipQueueReq
		_ = c.ShouldBindJSON(&req)
		db.Model(&model.QueueTask{}).Where("id = ?", task.ID).
			Updates(map[string]any{"status": "skipped", "skip_reason": clipRunes(req.Reason, queueSkipReasonMax)})
		c.JSON(http.StatusOK, gin.H{"ok": true})
	}
}

// UndoQueueTask 撤销今天的完成，退回积分（连心愿进度一起扣回）
func UndoQueueTask(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		task, ok := findTodayQueueTask(db, c, "done")
		if !ok {
			return
		}
		res := db.Model(&model.QueueTask{}).Where("id = ? AND status = ?", task.ID, "done").
			Updates(map[string]any{"status": "assigned", "done_at": nil, "exp_awarded": 0})
		if res.RowsAffected == 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "这个任务已经撤销过了"})
			return
		}
		deductExp(db, task.ExpAwarded)
		c.JSON(http.StatusOK, gin.H{"ok": true})
	}
}

type noteQueueReq struct {
	Note string `json:"note"`
}

// NoteQueueTask 给今天完成的任务补一句「效果如何」，可反复改；空字符串即清除
func NoteQueueTask(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		task, ok := findTodayQueueTask(db, c, "done")
		if !ok {
			return
		}
		var req noteQueueReq
		if err := c.ShouldBindJSON(&req); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "参数错误"})
			return
		}
		note := clipRunes(req.Note, queueNoteMax)
		db.Model(&model.QueueTask{}).Where("id = ?", task.ID).Update("note", note)
		c.JSON(http.StatusOK, gin.H{"note": note})
	}
}

// buildQueueContext 组装给补货 AI 看的上下文。
// Claude（经 /api/queue/context）和 DeepSeek 兜底（经 /api/queue/fallback）用的是同一份，保证输入一致。
func buildQueueContext(db *gorm.DB, domain string) gin.H {
	expireQueueTasks(db)
	var queued []model.QueueTask
	db.Where("domain = ? AND status = ?", domain, "queued").Order("priority desc, id asc").Find(&queued)

	since := time.Now().In(cst).AddDate(0, 0, -27).Format("2006-01-02")
	var recent []model.QueueTask
	db.Where("domain = ? AND assigned_date >= ?", domain, since).Order("assigned_date asc, id asc").Find(&recent)

	out := gin.H{
		"today":     todayCSTDate(),
		"domain":    domain,
		"profile":   getConfig(db, queueProfileKeyPrefix+domain, ""),  // L2 用户手写档案
		"summary":   getConfig(db, queueSummaryKeyPrefix+domain, ""),  // L1 最新周总结（Claude 周任务写入）
		"templates": getConfig(db, queueTemplateKeyPrefix+domain, ""), // L3 任务模板库（Claude 周任务写入）
		"queued":    queued,
		"recent_28": recent,
		"heartbeat": readHeartbeat(db),
	}
	if domain == "job" {
		var apps []model.JobApplication
		db.Order("updated_at desc").Limit(60).Find(&apps)
		counts := map[string]int{}
		for _, a := range apps {
			counts[a.Status]++
		}
		out["applications"] = apps
		out["application_counts"] = counts
	}
	return out
}

// GetQueueContext 给 Mac 上 Claude 定时任务读的上下文（X-Import-Secret 鉴权）
func GetQueueContext(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		domain, ok := queueDomain(c, c.Query("domain"))
		if !ok {
			return
		}
		c.JSON(http.StatusOK, buildQueueContext(db, domain))
	}
}

type queueTaskInput struct {
	Title    string  `json:"title"`
	Detail   string  `json:"detail"`
	Minutes  int     `json:"minutes"`
	Exp      float64 `json:"exp"`
	Reason   string  `json:"reason"`
	Priority int     `json:"priority"`
}

type importQueueReq struct {
	Domain string           `json:"domain"`
	Batch  string           `json:"batch"`
	Source string           `json:"source"` // claude（默认）/ template
	Tasks  []queueTaskInput `json:"tasks"`
}

// validateQueueTasks 清理并校验待写入的任务；返回给用户看的错误信息
func validateQueueTasks(domain string, tasks []queueTaskInput) string {
	if len(tasks) == 0 || len(tasks) > queueMaxImport {
		return "一次补货应有 1~20 个任务"
	}
	for i := range tasks {
		t := &tasks[i]
		t.Title, t.Detail, t.Reason = strings.TrimSpace(t.Title), strings.TrimSpace(t.Detail), strings.TrimSpace(t.Reason)
		if t.Title == "" {
			return "第 " + strconv.Itoa(i+1) + " 个任务没有标题"
		}
		if t.Minutes < 5 || t.Minutes > 180 {
			return "第 " + strconv.Itoa(i+1) + " 个任务时长应在 5~180 分钟"
		}
		if t.Exp <= 0 {
			t.Exp = defaultQueueExp(domain, t.Minutes)
		}
	}
	return ""
}

// insertQueueTasks 只追加：队列里已有的、或 30 天内做完的同名任务自动跳过
func insertQueueTasks(db *gorm.DB, domain, batch, source string, tasks []queueTaskInput) (inserted, skipped int, err error) {
	dedupeSince := time.Now().In(cst).AddDate(0, 0, -queueDedupeDays).Format("2006-01-02")
	err = db.Transaction(func(tx *gorm.DB) error {
		for _, t := range tasks {
			var n int64
			tx.Model(&model.QueueTask{}).Where(
				"domain = ? AND title = ? AND (status IN ? OR (status = ? AND assigned_date >= ?))",
				domain, t.Title, []string{"queued", "assigned"}, "done", dedupeSince,
			).Count(&n)
			if n > 0 {
				skipped++
				continue
			}
			task := model.QueueTask{
				Domain: domain, Title: t.Title, Detail: t.Detail, Minutes: t.Minutes, Exp: t.Exp,
				Reason: t.Reason, Priority: t.Priority, Source: source, Batch: batch, Status: "queued",
			}
			if err := tx.Create(&task).Error; err != nil {
				return err
			}
			inserted++
		}
		return nil
	})
	return
}

// ImportQueueTasks 补货（X-Import-Secret 鉴权，给 Mac 上的 Claude 定时任务用）。
// source 不接受 deepseek：DeepSeek 只能由用户在界面上手动确认后经 /api/queue/fallback 触发，
// 持有导入密钥的自动化程序无权以 DeepSeek 名义补货。
func ImportQueueTasks(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var req importQueueReq
		if err := c.ShouldBindJSON(&req); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		domain, ok := queueDomain(c, req.Domain)
		if !ok {
			return
		}
		req.Batch = strings.TrimSpace(req.Batch)
		if req.Batch == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "batch 不能为空"})
			return
		}
		if req.Source == "" {
			req.Source = "claude"
		}
		if req.Source != "claude" && req.Source != "template" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "source 只能是 claude / template；DeepSeek 兜底只能在界面上手动确认后触发"})
			return
		}
		if msg := validateQueueTasks(domain, req.Tasks); msg != "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": msg})
			return
		}
		inserted, skipped, err := insertQueueTasks(db, domain, req.Batch, req.Source, req.Tasks)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
			return
		}
		if req.Source == "claude" {
			touchHeartbeat(db)
		}
		c.JSON(http.StatusOK, gin.H{"inserted": inserted, "skipped_duplicate": skipped})
	}
}

// QueueHeartbeat Claude 定时任务每次运行都调用，哪怕这次不需要补货
func QueueHeartbeat(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		touchHeartbeat(db)
		c.JSON(http.StatusOK, readHeartbeat(db))
	}
}
