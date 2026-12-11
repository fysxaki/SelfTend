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
	studyFallbackBatch   = "fallback"
	studyFallbackMinutes = 5
	studyFallbackExp     = 2.0
	studyMinMinutes      = 5
	studyMaxMinutes      = 120
)

var studyLanguages = map[string]string{"fr": "法语", "en": "英语", "ja": "日语"}

var studySkills = map[string]bool{
	"listening": true, "reading": true, "writing": true, "speaking": true,
	"vocab": true, "grammar": true, "review": true, "other": true,
}

// defaultStudyExp 计划里没给分时按时长折算：3 分钟 1 分，30 分钟 = 10 分，60 分钟 = 20 分。
func defaultStudyExp(minutes int) float64 {
	return math.Max(2, math.Round(float64(minutes)/3))
}

func todayCSTDate() string {
	return time.Now().In(cst).Format("2006-01-02")
}

// SeedStudyGoals 目标表为空时写入三门语言的默认目标，之后以学习页里改的为准。
func SeedStudyGoals(db *gorm.DB) {
	var count int64
	db.Model(&model.StudyGoal{}).Count(&count)
	if count > 0 {
		return
	}
	db.Create(&[]model.StudyGoal{
		{Language: "fr", Target: "NCLC 7（加拿大 EE 法语类别）", Priority: 1, SortOrder: 1,
			Note: "主攻。教材：《你好法语》或《Le Nouveau Taxi》+ TCF/TEF Canada 真题"},
		{Language: "en", Target: "CLB 8 = 雅思 G 类 听 7.5 / 读 6.5 / 写 6.5 / 说 6.5", Priority: 2, SortOrder: 2,
			Note: "先摸底。教材：剑雅 19（G 类阅读、写作在书后 Test A/B）"},
		{Language: "ja", Target: "N1（只关联日本特定技能）", Priority: 3, SortOrder: 3,
			Note: "优先级最低，每天只 10 分钟单词。教材：《新完全掌握 N1》"},
	})
}

// studyStreak 连续学习天数：今天还没学时从昨天往前数，不让「今天还没开始」把连续天数显示成 0。
func studyStreak(db *gorm.DB) int {
	var dates []string
	db.Model(&model.StudyTask{}).Where("done = ? AND done_date <> ''", true).
		Distinct("done_date").Order("done_date desc").Limit(400).Pluck("done_date", &dates)
	if len(dates) == 0 {
		return 0
	}
	studied := make(map[string]bool, len(dates))
	for _, d := range dates {
		studied[d] = true
	}
	day := time.Now().In(cst)
	if !studied[day.Format("2006-01-02")] {
		day = day.AddDate(0, 0, -1)
	}
	streak := 0
	for studied[day.Format("2006-01-02")] {
		streak++
		day = day.AddDate(0, 0, -1)
	}
	return streak
}

func studyDaysSince(db *gorm.DB, days int) int64 {
	since := time.Now().In(cst).AddDate(0, 0, -(days - 1)).Format("2006-01-02")
	var n int64
	db.Model(&model.StudyTask{}).Where("done = ? AND done_date >= ?", true, since).
		Distinct("done_date").Count(&n)
	return n
}

// GetStudyOverview 学习页一次拿全：目标、待做任务（不分日期）、今天做完的、连续天数。
func GetStudyOverview(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		today := todayCSTDate()
		var goals []model.StudyGoal
		db.Order("sort_order asc, id asc").Find(&goals)

		var pending []model.StudyTask
		db.Where("done = ?", false).Order("sort_order asc, id asc").Find(&pending)

		var doneToday []model.StudyTask
		db.Where("done = ? AND done_date = ?", true, today).Order("id asc").Find(&doneToday)

		var todayMinutes int
		for _, t := range doneToday {
			todayMinutes += t.Minutes
		}

		c.JSON(http.StatusOK, gin.H{
			"today":         today,
			"goals":         goals,
			"pending":       pending,
			"done_today":    doneToday,
			"today_minutes": todayMinutes,
			"streak":        studyStreak(db),
			"days_last_7":   studyDaysSince(db, 7),
			"days_last_28":  studyDaysSince(db, 28),
		})
	}
}

type UpdateStudyGoalReq struct {
	Target   string `json:"target"`
	Deadline string `json:"deadline"`
	Priority int    `json:"priority"`
	Note     string `json:"note"`
}

func UpdateStudyGoal(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var goal model.StudyGoal
		if err := db.First(&goal, c.Param("id")).Error; err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "目标不存在"})
			return
		}
		var req UpdateStudyGoalReq
		if err := c.ShouldBindJSON(&req); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		req.Target = strings.TrimSpace(req.Target)
		if req.Target == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "目标不能为空"})
			return
		}
		if req.Deadline != "" {
			if _, err := time.Parse("2006-01-02", req.Deadline); err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": "截止日期格式应为 YYYY-MM-DD"})
				return
			}
		}
		goal.Target = req.Target
		goal.Deadline = req.Deadline
		if req.Priority > 0 {
			goal.Priority = req.Priority
		}
		goal.Note = strings.TrimSpace(req.Note)
		db.Save(&goal)
		c.JSON(http.StatusOK, goal)
	}
}

// StudyTaskInput 手动添加和计划写入共用的任务字段
type StudyTaskInput struct {
	Language string  `json:"language"`
	Skill    string  `json:"skill"`
	Title    string  `json:"title"`
	Note     string  `json:"note"`
	Source   string  `json:"source"`
	Minutes  int     `json:"minutes"`
	Exp      float64 `json:"exp"`
}

// normalize 校验并补默认值，返回中文错误信息（空串表示通过）
func (in *StudyTaskInput) normalize() string {
	in.Title = strings.TrimSpace(in.Title)
	in.Note = strings.TrimSpace(in.Note)
	in.Source = strings.TrimSpace(in.Source)
	if in.Title == "" {
		return "任务内容不能为空"
	}
	if _, ok := studyLanguages[in.Language]; !ok {
		return "语言只能是 fr / en / ja"
	}
	if in.Skill == "" {
		in.Skill = "other"
	}
	if !studySkills[in.Skill] {
		return "未知的技能类型：" + in.Skill
	}
	if in.Minutes < studyMinMinutes || in.Minutes > studyMaxMinutes {
		return "时长应在 5~120 分钟之间"
	}
	if in.Exp <= 0 {
		in.Exp = defaultStudyExp(in.Minutes)
	}
	return ""
}

func (in StudyTaskInput) toTask(batch, batchTitle, origin string, sortOrder int) model.StudyTask {
	return model.StudyTask{
		Batch: batch, BatchTitle: batchTitle, Origin: origin, SortOrder: sortOrder,
		Language: in.Language, Skill: in.Skill, Title: in.Title, Note: in.Note,
		Source: in.Source, Minutes: in.Minutes, Exp: in.Exp,
	}
}

func CreateStudyTask(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var in StudyTaskInput
		if err := c.ShouldBindJSON(&in); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		if msg := in.normalize(); msg != "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": msg})
			return
		}
		task := in.toTask("manual", "手动添加", "manual", 1000)
		db.Create(&task)
		c.JSON(http.StatusOK, task)
	}
}

// UpdateStudyTask 只能改没完成的任务；完成的改分会让积分账对不上。
func UpdateStudyTask(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var task model.StudyTask
		if err := db.First(&task, c.Param("id")).Error; err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "任务不存在"})
			return
		}
		if task.Done {
			c.JSON(http.StatusBadRequest, gin.H{"error": "已完成的任务不能修改，先撤销再改"})
			return
		}
		var in StudyTaskInput
		if err := c.ShouldBindJSON(&in); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		if msg := in.normalize(); msg != "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": msg})
			return
		}
		task.Language, task.Skill, task.Title, task.Note = in.Language, in.Skill, in.Title, in.Note
		task.Source, task.Minutes, task.Exp = in.Source, in.Minutes, in.Exp
		db.Save(&task)
		c.JSON(http.StatusOK, task)
	}
}

func DeleteStudyTask(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var task model.StudyTask
		if err := db.First(&task, c.Param("id")).Error; err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "任务不存在"})
			return
		}
		if task.Done {
			c.JSON(http.StatusBadRequest, gin.H{"error": "已完成的任务不能删除，先撤销"})
			return
		}
		db.Delete(&task)
		c.JSON(http.StatusOK, gin.H{"ok": true})
	}
}

// CompleteStudyTask 完成任务发分。用 done=false 条件更新防止连点重复发分。
func CompleteStudyTask(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var task model.StudyTask
		if err := db.First(&task, c.Param("id")).Error; err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "任务不存在"})
			return
		}
		today := todayCSTDate()
		res := db.Model(&model.StudyTask{}).Where("id = ? AND done = ?", task.ID, false).
			Updates(map[string]any{"done": true, "done_date": today, "exp_awarded": task.Exp})
		if res.RowsAffected == 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "这个任务已经完成过了"})
			return
		}
		updateUserStats(db, task.Exp)
		db.First(&task, task.ID)
		c.JSON(http.StatusOK, gin.H{"task": task, "exp": task.Exp})
	}
}

// UndoStudyTask 只能撤销今天完成的；保底任务撤销即删除。
func UndoStudyTask(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var task model.StudyTask
		if err := db.First(&task, c.Param("id")).Error; err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "任务不存在"})
			return
		}
		if !task.Done || task.DoneDate != todayCSTDate() {
			c.JSON(http.StatusBadRequest, gin.H{"error": "只能撤销今天完成的任务"})
			return
		}
		res := db.Model(&model.StudyTask{}).Where("id = ? AND done = ?", task.ID, true).
			Updates(map[string]any{"done": false, "done_date": "", "exp_awarded": 0})
		if res.RowsAffected == 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "这个任务已经撤销过了"})
			return
		}
		if task.Origin == "fallback" {
			db.Delete(&model.StudyTask{}, task.ID)
		}
		// 完成时的分可能已注入心愿，撤销连心愿进度一起扣回（同普通任务撤销）
		deductExp(db, task.ExpAwarded)
		c.JSON(http.StatusOK, gin.H{"ok": true})
	}
}

type StudyFallbackReq struct {
	Language string `json:"language"`
	Note     string `json:"note"`
}

// CompleteStudyFallback 保底：任意一门学 5 分钟就算今天学过，每天限一次。
func CompleteStudyFallback(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var req StudyFallbackReq
		if err := c.ShouldBindJSON(&req); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		name, ok := studyLanguages[req.Language]
		if !ok {
			c.JSON(http.StatusBadRequest, gin.H{"error": "请选择学了哪门语言"})
			return
		}
		today := todayCSTDate()
		var count int64
		db.Model(&model.StudyTask{}).Where("origin = ? AND done_date = ?", "fallback", today).Count(&count)
		if count > 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "今天的保底已经打过卡了"})
			return
		}
		task := model.StudyTask{
			Batch: studyFallbackBatch, BatchTitle: "保底", Origin: "fallback",
			Language: req.Language, Skill: "other", Title: "保底：" + name + "学 5 分钟",
			Note: strings.TrimSpace(req.Note), Minutes: studyFallbackMinutes, Exp: studyFallbackExp,
			Done: true, DoneDate: today, ExpAwarded: studyFallbackExp,
		}
		db.Create(&task)
		updateUserStats(db, task.Exp)
		c.JSON(http.StatusOK, gin.H{"task": task, "exp": task.Exp})
	}
}

func GetStudyScores(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var scores []model.StudyScore
		q := db.Order("date asc, id asc")
		if lang := c.Query("language"); lang != "" {
			q = q.Where("language = ?", lang)
		}
		q.Find(&scores)
		c.JSON(http.StatusOK, scores)
	}
}

func CreateStudyScore(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var s model.StudyScore
		if err := c.ShouldBindJSON(&s); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		s.ID = 0
		s.Exam = strings.TrimSpace(s.Exam)
		s.Note = strings.TrimSpace(s.Note)
		if _, ok := studyLanguages[s.Language]; !ok {
			c.JSON(http.StatusBadRequest, gin.H{"error": "语言只能是 fr / en / ja"})
			return
		}
		if _, err := time.Parse("2006-01-02", s.Date); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "日期格式应为 YYYY-MM-DD"})
			return
		}
		if s.Exam == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "请填写考试 / 模考名称"})
			return
		}
		for _, v := range []float64{s.Listening, s.Reading, s.Writing, s.Speaking, s.Overall} {
			if v < 0 || v > 1000 {
				c.JSON(http.StatusBadRequest, gin.H{"error": "分数超出范围"})
				return
			}
		}
		if s.Listening+s.Reading+s.Writing+s.Speaking+s.Overall == 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "至少填一项分数"})
			return
		}
		db.Create(&s)
		c.JSON(http.StatusOK, s)
	}
}

func DeleteStudyScore(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, _ := strconv.Atoi(c.Param("id"))
		res := db.Delete(&model.StudyScore{}, id)
		if res.RowsAffected == 0 {
			c.JSON(http.StatusNotFound, gin.H{"error": "成绩不存在"})
			return
		}
		c.JSON(http.StatusOK, gin.H{"ok": true})
	}
}

// GetStudyPlanContext 给每周排计划的定时任务看的进度汇总（X-Import-Secret 鉴权）。
// 不做 RAG：进度都是结构化数据，直接整理成 JSON 塞进提示词即可。
func GetStudyPlanContext(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var goals []model.StudyGoal
		db.Order("priority asc, sort_order asc").Find(&goals)

		var pending []model.StudyTask
		db.Where("done = ?", false).Order("sort_order asc, id asc").Find(&pending)

		since := time.Now().In(cst).AddDate(0, 0, -27).Format("2006-01-02")
		var recentDone []model.StudyTask
		db.Where("done = ? AND done_date >= ?", true, since).Order("done_date asc, id asc").Find(&recentDone)

		var scores []model.StudyScore
		db.Order("date asc, id asc").Find(&scores)

		c.JSON(http.StatusOK, gin.H{
			"today":            todayCSTDate(),
			"goals":            goals,
			"pending":          pending,
			"done_last_28":     recentDone,
			"scores":           scores,
			"streak":           studyStreak(db),
			"days_last_7":      studyDaysSince(db, 7),
			"days_last_28":     studyDaysSince(db, 28),
			"allowed_language": []string{"fr", "en", "ja"},
			"allowed_skill":    []string{"listening", "reading", "writing", "speaking", "vocab", "grammar", "review", "other"},
		})
	}
}

type ImportStudyPlanReq struct {
	Batch      string           `json:"batch"`
	BatchTitle string           `json:"batch_title"`
	Tasks      []StudyTaskInput `json:"tasks"`
}

// ImportStudyPlan 写入新一轮计划（X-Import-Secret 鉴权）。
// 新一轮替换所有没做的计划任务（不攒欠账）；手动添加的任务和已完成记录不动。
// 同一轮重复写入是幂等的：本轮已完成的同名任务不会再插一遍。
func ImportStudyPlan(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var req ImportStudyPlanReq
		if err := c.ShouldBindJSON(&req); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		req.Batch = strings.TrimSpace(req.Batch)
		req.BatchTitle = strings.TrimSpace(req.BatchTitle)
		if req.Batch == "" || req.Batch == studyFallbackBatch || req.Batch == "manual" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "batch 不能为空，也不能是 fallback / manual"})
			return
		}
		if req.BatchTitle == "" {
			req.BatchTitle = req.Batch
		}
		if len(req.Tasks) == 0 || len(req.Tasks) > 30 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "一轮计划应有 1~30 个任务"})
			return
		}
		for i := range req.Tasks {
			if msg := req.Tasks[i].normalize(); msg != "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "第 " + strconv.Itoa(i+1) + " 个任务：" + msg})
				return
			}
		}

		var inserted, replaced int64
		err := db.Transaction(func(tx *gorm.DB) error {
			res := tx.Where("origin = ? AND done = ?", "plan", false).Delete(&model.StudyTask{})
			if res.Error != nil {
				return res.Error
			}
			replaced = res.RowsAffected

			var doneTitles []string
			tx.Model(&model.StudyTask{}).Where("batch = ? AND done = ?", req.Batch, true).Pluck("title", &doneTitles)
			skip := make(map[string]bool, len(doneTitles))
			for _, t := range doneTitles {
				skip[t] = true
			}
			for i, in := range req.Tasks {
				if skip[in.Title] {
					continue
				}
				task := in.toTask(req.Batch, req.BatchTitle, "plan", i)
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
		c.JSON(http.StatusOK, gin.H{"batch": req.Batch, "inserted": inserted, "replaced_pending": replaced})
	}
}
