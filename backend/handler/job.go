package handler

import (
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"selftend/model"
)

var (
	jobChannels   = map[string]bool{"boss": true, "liepin": true, "maimai": true, "linkedin": true, "official": true, "referral": true, "other": true}
	jobRegions    = map[string]bool{"cn": true, "overseas": true}
	jobDirections = map[string]bool{"fullstack": true, "fde": true, "data": true, "frontend": true, "other": true}
	jobStatuses   = map[string]bool{"applied": true, "talking": true, "interview": true, "offer": true, "rejected": true, "closed": true}
)

func todayCSTDate() string {
	return time.Now().In(cst).Format("2006-01-02")
}

type jobInput struct {
	Company     string `json:"company"`
	Role        string `json:"role"`
	Channel     string `json:"channel"`
	Region      string `json:"region"`
	Direction   string `json:"direction"`
	JDURL       string `json:"jd_url"`
	Status      string `json:"status"`
	AppliedDate string `json:"applied_date"`
	NextStep    string `json:"next_step"`
	Note        string `json:"note"`
}

// normalize 校验并补默认值，返回中文错误（空串 = 通过）
func (in *jobInput) normalize() string {
	in.Company = strings.TrimSpace(in.Company)
	in.Role = strings.TrimSpace(in.Role)
	in.JDURL = strings.TrimSpace(in.JDURL)
	in.NextStep = strings.TrimSpace(in.NextStep)
	in.Note = strings.TrimSpace(in.Note)
	if in.Company == "" {
		return "请填写公司"
	}
	if in.Channel == "" {
		in.Channel = "boss"
	}
	if in.Region == "" {
		in.Region = "cn"
	}
	if in.Direction == "" {
		in.Direction = "fullstack"
	}
	if in.Status == "" {
		in.Status = "applied"
	}
	if in.AppliedDate == "" {
		in.AppliedDate = todayCSTDate()
	}
	switch {
	case !jobChannels[in.Channel]:
		return "未知的投递渠道"
	case !jobRegions[in.Region]:
		return "地区只能是国内 / 海外"
	case !jobDirections[in.Direction]:
		return "未知的岗位方向"
	case !jobStatuses[in.Status]:
		return "未知的投递状态"
	}
	if _, err := time.Parse("2006-01-02", in.AppliedDate); err != nil {
		return "投递日期格式应为 YYYY-MM-DD"
	}
	if in.JDURL != "" && !strings.HasPrefix(in.JDURL, "http://") && !strings.HasPrefix(in.JDURL, "https://") {
		return "JD 链接要以 http:// 或 https:// 开头"
	}
	return ""
}

func (in jobInput) apply(a *model.JobApplication) {
	a.Company, a.Role, a.Channel, a.Region, a.Direction = in.Company, in.Role, in.Channel, in.Region, in.Direction
	a.JDURL, a.Status, a.AppliedDate, a.NextStep, a.Note = in.JDURL, in.Status, in.AppliedDate, in.NextStep, in.Note
}

func GetJobApplications(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var apps []model.JobApplication
		db.Order("updated_at desc").Find(&apps)
		c.JSON(http.StatusOK, apps)
	}
}

func CreateJobApplication(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var in jobInput
		if err := c.ShouldBindJSON(&in); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		if msg := in.normalize(); msg != "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": msg})
			return
		}
		var a model.JobApplication
		in.apply(&a)
		db.Create(&a)
		c.JSON(http.StatusOK, a)
	}
}

func UpdateJobApplication(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var a model.JobApplication
		if err := db.First(&a, c.Param("id")).Error; err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "投递记录不存在"})
			return
		}
		var in jobInput
		if err := c.ShouldBindJSON(&in); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		if msg := in.normalize(); msg != "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": msg})
			return
		}
		in.apply(&a)
		db.Save(&a)
		c.JSON(http.StatusOK, a)
	}
}

func DeleteJobApplication(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		res := db.Delete(&model.JobApplication{}, c.Param("id"))
		if res.RowsAffected == 0 {
			c.JSON(http.StatusNotFound, gin.H{"error": "投递记录不存在"})
			return
		}
		c.JSON(http.StatusOK, gin.H{"ok": true})
	}
}
