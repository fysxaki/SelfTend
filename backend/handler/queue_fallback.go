package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"selftend/model"
)

// DeepSeek 兜底补货：只在用户于界面上点了确认后才运行。
// 没有任何定时器、AI 助手工具或导入密钥能触发它——这是「不自动降级」的硬约束。
const (
	fallbackTaskCount     = 3 // 弱模型一次只出 3 个，减少低质量任务
	fallbackMaxBatchesDay = 2 // 每天最多手动兜底 2 次
	fallbackTimeout       = 120 * time.Second
)

const fallbackSystemPrompt = `你在帮用户给「%s」任务队列临时补货（平时由更强的模型负责，今天由你兜底）。
用户有劲时才会点「申请任务」，所以任务必须小、具体、做完有明确产出。

输入是 JSON 上下文：
- profile：用户手写的档案，最重要
- summary：最近一周的总结和下周重点
- templates：任务模板库（Markdown）
- recent_28：近 28 天领过的任务；status=done/skipped/expired，skip_reason 是换掉原因，note 是完成后写的效果
- applications：投递记录（仅找工作）

规则：
1. 优先从 templates 里挑合适的模板，把 {占位符} 换成上下文里的真实信息；没有合适模板时再按 summary 的「下周重点」自己写。
2. 只依据上下文，不编造公司、岗位、链接、数据。profile 为空时，第一个任务必须是「打开找工作页，点『填入模板』写求职档案」。
3. 被换掉的原因要避开：「太难」「没时间」就更小；「没兴趣」就换类型。不要和 recent_28 里的任务重名。
4. 每个任务：title 动词开头、30 字以内；detail 1~3 行步骤；minutes 10~60；reason 一句话引用上下文里的依据；priority 0~3。

只输出 JSON，格式：{"tasks":[{"title":"","detail":"","minutes":30,"reason":"","priority":1}]}，正好 %d 个任务。`

var fallbackDomainName = map[string]string{"job": "找工作", "study": "学习"}

// fallbackEndpoint 测试时替换成本地假服务
var fallbackEndpoint = deepseekEndpoint

type fallbackReq struct {
	Domain  string `json:"domain"`
	Confirm bool   `json:"confirm"` // 前端确认弹窗点了「确认」才会带 true
}

// GenerateQueueFallback 用户手动确认后，用 DeepSeek 生成少量任务补进队列。
// 只在队列为空时允许；不更新 Claude 心跳，Claude 恢复后照常补货。
func GenerateQueueFallback(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var req fallbackReq
		if err := c.ShouldBindJSON(&req); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "参数错误"})
			return
		}
		if !req.Confirm {
			c.JSON(http.StatusBadRequest, gin.H{"error": "需要在界面上确认后才能用 DeepSeek 补货"})
			return
		}
		domain, ok := queueDomain(c, req.Domain)
		if !ok {
			return
		}
		apiKey := os.Getenv("DEEPSEEK_API_KEY")
		if apiKey == "" {
			c.JSON(http.StatusServiceUnavailable, gin.H{"error": "服务器没有配置 DEEPSEEK_API_KEY"})
			return
		}

		ctxData := buildQueueContext(db, domain)
		if queued, _ := ctxData["queued"].([]model.QueueTask); len(queued) > 0 {
			c.JSON(http.StatusConflict, gin.H{"error": "队列里还有任务，直接申请就行，不需要兜底"})
			return
		}
		todayStart, _ := time.ParseInLocation("2006-01-02", todayCSTDate(), cst)
		var batches int64
		db.Model(&model.QueueTask{}).
			Where("domain = ? AND source = ? AND created_at >= ?", domain, "deepseek", todayStart).
			Distinct("batch").Count(&batches)
		if batches >= fallbackMaxBatchesDay {
			c.JSON(http.StatusTooManyRequests, gin.H{"error": fmt.Sprintf("今天已经用 DeepSeek 补过 %d 次了，明天再试，或者等 Claude 补货", fallbackMaxBatchesDay)})
			return
		}

		tasks, err := callDeepSeekForTasks(c.Request.Context(), apiKey, domain, compactFallbackContext(ctxData))
		if err != nil {
			c.JSON(http.StatusBadGateway, gin.H{"error": "DeepSeek 生成失败：" + err.Error()})
			return
		}
		if msg := validateQueueTasks(domain, tasks); msg != "" {
			c.JSON(http.StatusBadGateway, gin.H{"error": "DeepSeek 返回的任务格式不对：" + msg})
			return
		}
		// 精确到纳秒：批次号用来统计「今天兜底了几次」，不能撞号
		batch := "deepseek-" + time.Now().In(cst).Format("20060102-150405.000000000")
		inserted, skipped, err := insertQueueTasks(db, domain, batch, "deepseek", tasks)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
			return
		}
		if inserted == 0 {
			c.JSON(http.StatusBadGateway, gin.H{"error": "DeepSeek 生成的任务都和已有任务重复了，可以再试一次"})
			return
		}
		c.JSON(http.StatusOK, gin.H{"inserted": inserted, "skipped_duplicate": skipped, "batch": batch})
	}
}

// compactFallbackContext 只保留出题需要的字段，减少 token，也少发不必要的数据给第三方
func compactFallbackContext(ctxData gin.H) gin.H {
	out := gin.H{
		"today":     ctxData["today"],
		"profile":   ctxData["profile"],
		"summary":   ctxData["summary"],
		"templates": ctxData["templates"],
	}
	if recent, ok := ctxData["recent_28"].([]model.QueueTask); ok {
		rows := make([]gin.H, 0, len(recent))
		for _, t := range recent {
			rows = append(rows, gin.H{"date": t.AssignedDate, "title": t.Title, "minutes": t.Minutes,
				"status": t.Status, "skip_reason": t.SkipReason, "note": t.Note})
		}
		out["recent_28"] = rows
	}
	if apps, ok := ctxData["applications"].([]model.JobApplication); ok {
		rows := make([]gin.H, 0, len(apps))
		for _, a := range apps {
			rows = append(rows, gin.H{"company": a.Company, "role": a.Role, "channel": a.Channel, "region": a.Region,
				"direction": a.Direction, "status": a.Status, "applied_date": a.AppliedDate,
				"next_step": a.NextStep, "note": a.Note})
		}
		out["applications"] = rows
	}
	return out
}

func callDeepSeekForTasks(ctx context.Context, apiKey, domain string, ctxData gin.H) ([]queueTaskInput, error) {
	ctxJSON, _ := json.Marshal(ctxData)
	body, _ := json.Marshal(map[string]any{
		"model": deepseekDefaultModel,
		"messages": []DSMessage{
			{Role: "system", Content: fmt.Sprintf(fallbackSystemPrompt, fallbackDomainName[domain], fallbackTaskCount)},
			{Role: "user", Content: string(ctxJSON)},
		},
		"temperature":     0.4,
		"max_tokens":      aiMaxTokens,
		"stream":          false,
		"response_format": map[string]string{"type": "json_object"},
	})
	reqCtx, cancel := context.WithTimeout(ctx, fallbackTimeout)
	defer cancel()
	httpReq, err := http.NewRequestWithContext(reqCtx, "POST", fallbackEndpoint, bytes.NewBuffer(body))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Authorization", "Bearer "+apiKey)
	resp, err := http.DefaultClient.Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("请求失败：%v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 500))
		return nil, fmt.Errorf("HTTP %d：%s", resp.StatusCode, string(b))
	}
	var out DSResponse
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, fmt.Errorf("解析响应失败：%v", err)
	}
	if out.Error != nil {
		return nil, fmt.Errorf("%s", out.Error.Message)
	}
	if len(out.Choices) == 0 {
		return nil, fmt.Errorf("没有返回内容")
	}
	var parsed struct {
		Tasks []queueTaskInput `json:"tasks"`
	}
	content := strings.TrimSpace(out.Choices[0].Message.Content)
	if err := json.Unmarshal([]byte(content), &parsed); err != nil {
		return nil, fmt.Errorf("返回的不是合法 JSON")
	}
	tasks := parsed.Tasks
	if len(tasks) > fallbackTaskCount {
		tasks = tasks[:fallbackTaskCount]
	}
	// 弱模型的输出先收敛到合理范围再走统一校验
	for i := range tasks {
		t := &tasks[i]
		t.Title = clipRunes(t.Title, 60)
		t.Detail = clipRunes(t.Detail, 400)
		t.Reason = clipRunes(t.Reason, 120)
		t.Minutes = min(max(t.Minutes, 10), 60)
		t.Priority = min(max(t.Priority, 0), 3)
		t.Exp = 0 // 积分统一按时长算，不信任模型给的值
	}
	return tasks, nil
}
