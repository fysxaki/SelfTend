package middleware

import (
	"log"
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
)

// accessCodeMissingMsg 线上没配访问码时返回给前端的提示
const accessCodeMissingMsg = "服务器未设置 ACCESS_CODE，已拦截所有请求。请在 /opt/selftend/backend/.env 中添加 ACCESS_CODE=你的访问码，然后重启后端（systemctl restart selftend）"

// resolveAccessCode 读取 ACCESS_CODE。返回值：
//   - code 非空：正常校验
//   - code 为空且 devSkip=true：本地开发（非 release 模式）跳过校验
//   - code 为空且 devSkip=false：线上（GIN_MODE=release）没配访问码，必须拦截，
//     否则线上会以「开发模式」运行，任何人不输访问码都能读写数据
func resolveAccessCode() (code string, devSkip bool) {
	code = os.Getenv("ACCESS_CODE")
	if code == "" && gin.Mode() != gin.ReleaseMode {
		return "", true
	}
	return code, false
}

// rejectMissingAccessCode 线上未配置访问码：503 + 提示，并中断请求
func rejectMissingAccessCode(c *gin.Context) {
	c.JSON(http.StatusServiceUnavailable, gin.H{"error": accessCodeMissingMsg})
	c.Abort()
}

// AccessCode 读取环境变量 ACCESS_CODE，校验请求头 X-Access-Code
func AccessCode() gin.HandlerFunc {
	code, devSkip := resolveAccessCode()
	if code == "" && !devSkip {
		log.Println("⚠️  " + accessCodeMissingMsg)
	}

	return func(c *gin.Context) {
		if devSkip {
			c.Next()
			return
		}
		if code == "" {
			rejectMissingAccessCode(c)
			return
		}

		clientCode := c.GetHeader("X-Access-Code")
		if clientCode != code {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
			c.Abort()
			return
		}
		c.Next()
	}
}

// ImportSecret 给 iOS Shortcut / Health Auto Export 用的长期 token。
// 单独的 X-Import-Secret 头，与主 access code 分离，方便单独轮转。
// 未配置 SLEEP_IMPORT_SECRET 时本接口不可用（返回 503）。
func ImportSecret() gin.HandlerFunc {
	secret := os.Getenv("SLEEP_IMPORT_SECRET")
	return func(c *gin.Context) {
		if secret == "" {
			c.JSON(http.StatusServiceUnavailable, gin.H{"error": "import endpoint disabled: SLEEP_IMPORT_SECRET not configured"})
			c.Abort()
			return
		}
		clientSecret := c.GetHeader("X-Import-Secret")
		if clientSecret != secret {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid import secret"})
			c.Abort()
			return
		}
		c.Next()
	}
}

// CheckCode 用于前端验证访问码是否正确
func CheckCode() gin.HandlerFunc {
	return func(c *gin.Context) {
		code, devSkip := resolveAccessCode()
		if devSkip {
			c.JSON(http.StatusOK, gin.H{"ok": true})
			return
		}
		if code == "" {
			rejectMissingAccessCode(c)
			return
		}

		var req struct {
			Code string `json:"code"`
		}
		if err := c.ShouldBindJSON(&req); err != nil || req.Code != code {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "wrong code"})
			return
		}
		c.JSON(http.StatusOK, gin.H{"ok": true})
	}
}
