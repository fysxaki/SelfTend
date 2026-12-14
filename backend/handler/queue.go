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
	queueHeartbeatKey     = "queue_heartbeat_claude" // Claude 最后一次补货运行时间（RFC3339）
	queueStaleDays        = 3                        // 超过这么多天没心跳，界面上提示可以手动切 DeepSeek（不自动切）
	queueVoidAfterDays    = 14                       // 排队这么久没人领就作废，情况已经变了
	queueDedupeDays       = 30                       // 30 天内做过的同名任务不再入队
	queueMaxImport        = 20
	queueProfileKeyPrefix = "profile_" // 个人档案（目标、方向、偏好）存在 UserConfig，不进代码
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

// GetQueueContext 给补货的 AI 看的上下文（X-Import-Secret 鉴权）。
// 统一由这里组装，Claude 和以后的 DeepSeek 兜底拿到的输入完全一样。
func GetQueueContext(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		domain, ok := queueDomain(c, c.Query("domain"))
		if !ok {
			return
		}
		expireQueueTasks(db)
		var profile model.UserConfig
		db.Where("key = ?", queueProfileKeyPrefix+domain).First(&profile)

		var queued []model.QueueTask
		db.Where("domain = ? AND status = ?", domain, "queued").Order("priority desc, id asc").Find(&queued)

		since := time.Now().In(cst).AddDate(0, 0, -27).Format("2006-01-02")
		var recent []model.QueueTask
		db.Where("domain = ? AND assigned_date >= ?", domain, since).Order("assigned_date asc, id asc").Find(&recent)

		out := gin.H{
			"today":     todayCSTDate(),
			"domain":    domain,
			"profile":   profile.Value,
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
		c.JSON(http.StatusOK, out)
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
	Source string           `json:"source"` // 默认 claude
	Tasks  []queueTaskInput `json:"tasks"`
}

// ImportQueueTasks 补货（X-Import-Secret 鉴权）：只追加，不动已有任务。
// 队列里已有的、或 30 天内做完的同名任务自动跳过，所以重复运行不会重复入队。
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
		if req.Source != "claude" && req.Source != "deepseek" && req.Source != "template" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "source 只能是 claude / deepseek / template"})
			return
		}
		if len(req.Tasks) == 0 || len(req.Tasks) > queueMaxImport {
			c.JSON(http.StatusBadRequest, gin.H{"error": "一次补货应有 1~20 个任务"})
			return
		}
		for i := range req.Tasks {
			t := &req.Tasks[i]
			t.Title, t.Detail, t.Reason = strings.TrimSpace(t.Title), strings.TrimSpace(t.Detail), strings.TrimSpace(t.Reason)
			if t.Title == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "第 " + strconv.Itoa(i+1) + " 个任务没有标题"})
				return
			}
			if t.Minutes < 5 || t.Minutes > 180 {
				c.JSON(http.StatusBadRequest, gin.H{"error": "第 " + strconv.Itoa(i+1) + " 个任务时长应在 5~180 分钟"})
				return
			}
			if t.Exp <= 0 {
				t.Exp = defaultQueueExp(domain, t.Minutes)
			}
		}

		dedupeSince := time.Now().In(cst).AddDate(0, 0, -queueDedupeDays).Format("2006-01-02")
		var inserted, skipped int
		err := db.Transaction(func(tx *gorm.DB) error {
			for _, t := range req.Tasks {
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
					Reason: t.Reason, Priority: t.Priority, Source: req.Source, Batch: req.Batch, Status: "queued",
				}
				if err := tx.Create(&task).Error; err != nil {
					return err
				}
				inserted++
			}
			return nil
		})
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
