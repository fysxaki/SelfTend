package handler

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"

	"selftend/model"
)

func newFallbackTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open("file::memory:"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&model.QueueTask{}, &model.UserConfig{}, &model.JobApplication{}); err != nil {
		t.Fatal(err)
	}
	return db
}

// fakeDeepSeek 返回固定的任务 JSON，并记下收到的请求体
func fakeDeepSeek(t *testing.T, content string, got *map[string]any) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(b, got)
		resp := map[string]any{"choices": []map[string]any{{"message": map[string]string{"role": "assistant", "content": content}}}}
		_ = json.NewEncoder(w).Encode(resp)
	}))
}

func postFallback(db *gorm.DB, body string) *httptest.ResponseRecorder {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.POST("/fallback", GenerateQueueFallback(db))
	w := httptest.NewRecorder()
	req := httptest.NewRequest("POST", "/fallback", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)
	return w
}

func TestFallbackRequiresConfirm(t *testing.T) {
	db := newFallbackTestDB(t)
	t.Setenv("DEEPSEEK_API_KEY", "test")
	if w := postFallback(db, `{"domain":"job"}`); w.Code != http.StatusBadRequest {
		t.Fatalf("没有 confirm 应该 400，实际 %d %s", w.Code, w.Body)
	}
	if w := postFallback(db, `{"domain":"job","confirm":false}`); w.Code != http.StatusBadRequest {
		t.Fatalf("confirm=false 应该 400，实际 %d", w.Code)
	}
}

func TestFallbackRejectsWhenQueueNotEmpty(t *testing.T) {
	db := newFallbackTestDB(t)
	t.Setenv("DEEPSEEK_API_KEY", "test")
	db.Create(&model.QueueTask{Domain: "job", Title: "已有任务", Minutes: 30, Status: "queued", Source: "claude", Batch: "b"})
	if w := postFallback(db, `{"domain":"job","confirm":true}`); w.Code != http.StatusConflict {
		t.Fatalf("队列非空应该 409，实际 %d %s", w.Code, w.Body)
	}
}

func TestFallbackGeneratesAndLimits(t *testing.T) {
	db := newFallbackTestDB(t)
	t.Setenv("DEEPSEEK_API_KEY", "test")
	db.Create(&model.UserConfig{Key: "profile_job", Value: "测试档案"})
	db.Create(&model.UserConfig{Key: "queue_heartbeat_claude", Value: "2026-01-01T00:00:00Z"})

	// 4 个任务（应截成 3 个），时长越界（应收敛到 10~60），exp 乱填（应按时长重算）
	content := `{"tasks":[
		{"title":"任务一","detail":"d","minutes":5,"reason":"r","priority":9,"exp":999},
		{"title":"任务二","minutes":200,"reason":"r"},
		{"title":"任务三","minutes":30,"reason":"r"},
		{"title":"任务四","minutes":30,"reason":"r"}]}`
	var got map[string]any
	srv := fakeDeepSeek(t, content, &got)
	defer srv.Close()
	old := fallbackEndpoint
	fallbackEndpoint = srv.URL
	defer func() { fallbackEndpoint = old }()

	w := postFallback(db, `{"domain":"job","confirm":true}`)
	if w.Code != http.StatusOK {
		t.Fatalf("应该 200，实际 %d %s", w.Code, w.Body)
	}
	var tasks []model.QueueTask
	db.Order("id").Find(&tasks)
	if len(tasks) != 3 {
		t.Fatalf("应该写入 3 个，实际 %d", len(tasks))
	}
	if tasks[0].Minutes != 10 || tasks[1].Minutes != 60 || tasks[0].Priority != 3 || tasks[0].Exp == 999 {
		t.Fatalf("越界值没有收敛：%+v %+v", tasks[0], tasks[1])
	}
	for _, task := range tasks {
		if task.Source != "deepseek" || task.Status != "queued" {
			t.Fatalf("来源/状态不对：%+v", task)
		}
	}
	// 发给 DeepSeek 的内容里要带档案，并要求 JSON 输出
	if rf, _ := got["response_format"].(map[string]any); rf["type"] != "json_object" {
		t.Fatalf("没有要求 JSON 输出：%v", got["response_format"])
	}
	msgs, _ := got["messages"].([]any)
	if len(msgs) != 2 || !strings.Contains(msgs[1].(map[string]any)["content"].(string), "测试档案") {
		t.Fatalf("上下文没带上档案")
	}
	// 不能碰 Claude 心跳
	if v := getConfig(db, "queue_heartbeat_claude", ""); v != "2026-01-01T00:00:00Z" {
		t.Fatalf("兜底不应该更新 Claude 心跳，现在是 %s", v)
	}

	// 清空队列后再来两次：第 2 次允许，第 3 次超过每天 2 次的上限
	db.Model(&model.QueueTask{}).Where("1 = 1").Update("status", "skipped")
	srv2Content := `{"tasks":[{"title":"第二批","minutes":20,"reason":"r"}]}`
	srv2 := fakeDeepSeek(t, srv2Content, &got)
	defer srv2.Close()
	fallbackEndpoint = srv2.URL
	if w := postFallback(db, `{"domain":"job","confirm":true}`); w.Code != http.StatusOK {
		t.Fatalf("第 2 次应该 200，实际 %d %s", w.Code, w.Body)
	}
	db.Model(&model.QueueTask{}).Where("1 = 1").Update("status", "skipped")
	if w := postFallback(db, `{"domain":"job","confirm":true}`); w.Code != http.StatusTooManyRequests {
		t.Fatalf("第 3 次应该 429，实际 %d %s", w.Code, w.Body)
	}
}

func TestImportRejectsDeepseekSource(t *testing.T) {
	db := newFallbackTestDB(t)
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.POST("/import", ImportQueueTasks(db))
	w := httptest.NewRecorder()
	req := httptest.NewRequest("POST", "/import", bytes.NewBufferString(
		`{"domain":"job","batch":"x","source":"deepseek","tasks":[{"title":"t","minutes":30}]}`))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("导入接口不应接受 deepseek 来源，实际 %d", w.Code)
	}
}
