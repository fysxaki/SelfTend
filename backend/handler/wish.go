package handler

import (
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"selftend/model"
)

const (
	// 单笔心愿价格上限（元）：护栏，超过必须走「先攒够再买」，防冲动大额下单
	wishPriceCapYuan = 1500.0
	// 同时进行中的心愿数：1——必须还清当前的才能启用下一个
	wishMaxConcurrent = 1
)

// contributeActiveWish 若有进行中的心愿，把新增可用积分 100% 优先注入其中，
// 返回注入到心愿的金额（调用方应从可用积分里扣掉这部分）。
// 只对「正向收益」调用；退款、惩罚不注入。
func contributeActiveWish(db *gorm.DB, gain float64) float64 {
	if gain <= 0 {
		return 0
	}
	var wish model.Wish
	if err := db.Where("status = ?", "active").Order("purchased_at asc").First(&wish).Error; err != nil {
		return 0 // 没有进行中的心愿
	}
	remaining := wish.TargetExp - wish.EarnedExp
	if remaining <= 0 {
		return 0
	}
	routed := gain
	if routed > remaining {
		routed = remaining // 只注入到填满为止，多余留给可用积分
	}
	wish.EarnedExp += routed
	if wish.EarnedExp >= wish.TargetExp {
		finishWish(db, &wish)
	}
	db.Save(&wish)
	return routed
}

// finishWish 把心愿标记为已还清（调用方负责 Save 心愿本身）。
// 关联了商店奖品的，同时把奖品标记为已兑换，并写一条来源为心愿的兑换流水：
// 不扣积分、Cost 记 0——这些积分已经在挣回心愿时付过了，商店里再扣就是同一样东西付两次。
func finishWish(tx *gorm.DB, wish *model.Wish) error {
	now := time.Now()
	wish.EarnedExp = wish.TargetExp
	wish.Status = "done"
	wish.DoneAt = &now
	if wish.PrizeID == nil {
		return nil
	}
	return redeemPrizeByWish(tx, *wish.PrizeID, now)
}

// redeemPrizeByWish 把商店奖品标记为已兑换（不扣积分，记一条 source=wish 的兑换记录）。
// 奖品已删除或已兑换时什么都不做。
func redeemPrizeByWish(tx *gorm.DB, prizeID uint, now time.Time) error {
	var prize model.Prize
	if err := tx.First(&prize, prizeID).Error; err != nil {
		return nil // 奖品已被删除：心愿照常还清，不报错
	}
	if prize.Redeemed {
		return nil
	}
	prize.Redeemed = true
	prize.RedeemedAt = &now
	if err := tx.Save(&prize).Error; err != nil {
		return err
	}
	return tx.Create(&model.RedemptionLog{
		PrizeID:       prize.ID,
		PrizeName:     prize.Name,
		PrizeCategory: prize.Category,
		Cost:          0,
		RedeemedAt:    now,
		Source:        "wish",
	}).Error
}

// validateWishPrize 校验心愿要关联的商店奖品：存在、未兑换、没被别的挣回中心愿占用。
// prizeID 为 nil 或 0 表示不关联，返回 nil。
func validateWishPrize(tx *gorm.DB, prizeID *uint, selfWishID uint) (*uint, error) {
	if prizeID == nil || *prizeID == 0 {
		return nil, nil
	}
	var prize model.Prize
	if err := tx.First(&prize, *prizeID).Error; err != nil {
		return nil, fmt.Errorf("关联的奖品不存在")
	}
	if prize.Redeemed {
		return nil, fmt.Errorf("「%s」已经兑换过了，不能再关联", prize.Name)
	}
	var count int64
	tx.Model(&model.Wish{}).Where("status = ? AND prize_id = ? AND id <> ?", "active", *prizeID, selfWishID).Count(&count)
	if count > 0 {
		return nil, fmt.Errorf("「%s」已关联到另一个挣回中的心愿", prize.Name)
	}
	return prizeID, nil
}

// deductExp 扣一笔分（惩罚 / 撤销奖励）：先扣可用积分，不够的部分从进行中的心愿进度扣，进度允许为负。
// 否则有心愿时新增积分全进了心愿、可用积分常年接近 0，惩罚和撤销都会被「扣到 0 为止」吞掉。
// 没有进行中的心愿时，可用积分扣到 0 为止。返回实际扣掉的分数（撤销时按它原样退还）。
func deductExp(db *gorm.DB, amount float64) float64 {
	if amount <= 0 {
		return 0
	}
	var stats model.UserStats
	db.First(&stats)
	actual := amount
	if shortfall := amount - stats.SpendableExp; shortfall > 0 {
		stats.SpendableExp = 0
		var wish model.Wish
		if err := db.Where("status = ?", "active").Order("purchased_at asc").First(&wish).Error; err == nil {
			wish.EarnedExp -= shortfall
			db.Save(&wish)
		} else {
			actual = amount - shortfall
		}
	} else {
		stats.SpendableExp -= amount
	}
	stats.TotalExp -= actual
	if stats.TotalExp < 0 {
		stats.TotalExp = 0
	}
	stats.Level = calcLevel(stats.TotalExp)
	db.Save(&stats)
	return actual
}

type CreateWishReq struct {
	Title     string  `json:"title"`
	Reason    string  `json:"reason"`
	PriceYuan float64 `json:"price_yuan"`
	TargetExp float64 `json:"target_exp"` // 可选，不填默认 = price_yuan（1 分 = 1 元）
	PrizeID   *uint   `json:"prize_id"`   // 可选，对应奖励商店里的奖品；null / 0 表示不关联
}

// CreateWish 登记一个心愿（B 模式：已用真钱买下，开始挣回）
func CreateWish(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var req CreateWishReq
		if err := c.ShouldBindJSON(&req); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		if req.Title == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "心愿名称不能为空"})
			return
		}
		if req.PriceYuan <= 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "价格必须大于 0"})
			return
		}
		// 护栏 1：单笔价格上限
		if req.PriceYuan > wishPriceCapYuan {
			c.JSON(http.StatusBadRequest, gin.H{
				"error": "超过单笔上限 ¥" + strconv.FormatFloat(wishPriceCapYuan, 'f', 0, 64) + "，这种大额心愿建议走「先攒够再买」",
			})
			return
		}
		// 护栏 2：同时只能有 wishMaxConcurrent 个进行中
		var activeCount int64
		db.Model(&model.Wish{}).Where("status = ?", "active").Count(&activeCount)
		if activeCount >= wishMaxConcurrent {
			c.JSON(http.StatusBadRequest, gin.H{"error": "已有进行中的心愿，先把它挣回来才能启用下一个"})
			return
		}

		target := req.TargetExp
		if target <= 0 {
			target = req.PriceYuan // 默认 1 分 = 1 元
		}
		prizeID, err := validateWishPrize(db, req.PrizeID, 0)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}

		wish := model.Wish{
			Title:       req.Title,
			Reason:      req.Reason,
			PriceYuan:   req.PriceYuan,
			TargetExp:   target,
			EarnedExp:   0,
			Status:      "active",
			PurchasedAt: time.Now(),
			PrizeID:     prizeID,
		}
		db.Create(&wish)
		c.JSON(http.StatusOK, wish)
	}
}

// UpdateWish 修改进行中的心愿（名称 / 理由 / 价格）。价格变了目标积分跟着变（1 分 = 1 元）；
// 降价后已挣回的超过新目标时，心愿直接还清，多出的部分退回可用积分。
func UpdateWish(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, _ := strconv.Atoi(c.Param("id"))
		var req CreateWishReq
		if err := c.ShouldBindJSON(&req); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		if req.Title == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "心愿名称不能为空"})
			return
		}
		if req.PriceYuan <= 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "价格必须大于 0"})
			return
		}
		if req.PriceYuan > wishPriceCapYuan {
			c.JSON(http.StatusBadRequest, gin.H{
				"error": "超过单笔上限 ¥" + strconv.FormatFloat(wishPriceCapYuan, 'f', 0, 64),
			})
			return
		}

		var wish model.Wish
		err := db.Transaction(func(tx *gorm.DB) error {
			if err := tx.First(&wish, id).Error; err != nil {
				return fmt.Errorf("心愿不存在")
			}
			if wish.Status != "active" {
				return fmt.Errorf("已还清的心愿不能修改")
			}
			prizeID, err := validateWishPrize(tx, req.PrizeID, wish.ID)
			if err != nil {
				return err
			}
			wish.Title = req.Title
			wish.Reason = req.Reason
			wish.PriceYuan = req.PriceYuan
			wish.TargetExp = req.PriceYuan
			wish.PrizeID = prizeID
			if surplus := wish.EarnedExp - wish.TargetExp; surplus >= 0 {
				if err := finishWish(tx, &wish); err != nil {
					return err
				}
				if surplus > 0 {
					var stats model.UserStats
					if err := tx.First(&stats).Error; err != nil {
						return err
					}
					stats.SpendableExp += surplus
					if err := tx.Save(&stats).Error; err != nil {
						return err
					}
				}
			}
			return tx.Save(&wish).Error
		})
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusOK, wish)
	}
}

// GetWishes 获取心愿列表（进行中在前，已还清在后）
func GetWishes(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var wishes []model.Wish
		// active 排前面，其余按购买时间倒序
		db.Order("CASE status WHEN 'active' THEN 0 ELSE 1 END, purchased_at desc").Find(&wishes)
		if wishes == nil {
			wishes = []model.Wish{}
		}
		c.JSON(http.StatusOK, gin.H{
			"wishes":         wishes,
			"price_cap_yuan": wishPriceCapYuan,
			"max_concurrent": wishMaxConcurrent,
		})
	}
}

type ContributeWishReq struct {
	Amount float64 `json:"amount"`
}

// ContributeWish 主动把现有可用积分填入进行中的心愿。
// 只动可用积分、不动总经验（这些分早已计入等级）；超过剩余目标的部分不扣。
func ContributeWish(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, _ := strconv.Atoi(c.Param("id"))
		var req ContributeWishReq
		if err := c.ShouldBindJSON(&req); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		if req.Amount <= 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "填入积分必须大于 0"})
			return
		}

		var wish model.Wish
		var stats model.UserStats
		var applied float64
		err := db.Transaction(func(tx *gorm.DB) error {
			if err := tx.First(&wish, id).Error; err != nil {
				return fmt.Errorf("心愿不存在")
			}
			if wish.Status != "active" {
				return fmt.Errorf("这个心愿已经还清了")
			}
			if err := tx.First(&stats).Error; err != nil {
				return err
			}
			if req.Amount > stats.SpendableExp+1e-9 {
				return fmt.Errorf("可用积分不足（当前 %.1f）", stats.SpendableExp)
			}
			applied = req.Amount
			if remaining := wish.TargetExp - wish.EarnedExp; applied > remaining {
				applied = remaining
			}
			stats.SpendableExp -= applied
			if stats.SpendableExp < 0 {
				stats.SpendableExp = 0
			}
			wish.EarnedExp += applied
			if wish.EarnedExp >= wish.TargetExp {
				if err := finishWish(tx, &wish); err != nil {
					return err
				}
			}
			if err := tx.Save(&stats).Error; err != nil {
				return err
			}
			return tx.Save(&wish).Error
		})
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusOK, gin.H{"wish": wish, "applied": applied, "spendable_exp": stats.SpendableExp})
	}
}

// DeleteWish 删除一个心愿（不影响已发放的积分/等级）
func DeleteWish(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, _ := strconv.Atoi(c.Param("id"))
		var wish model.Wish
		if err := db.First(&wish, id).Error; err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "记录不存在"})
			return
		}
		db.Delete(&wish)
		c.JSON(http.StatusOK, gin.H{"ok": true})
	}
}

type LinkWishPrizeReq struct {
	PrizeID uint `json:"prize_id"`
}

// LinkWishPrize 给已还清、还没关联奖品的心愿补关联商店奖品，奖品立即标记为已兑换（不扣积分）。
// 用于关联功能上线前就已还清的心愿；挣回中的心愿走 UpdateWish。
func LinkWishPrize(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, _ := strconv.Atoi(c.Param("id"))
		var req LinkWishPrizeReq
		if err := c.ShouldBindJSON(&req); err != nil || req.PrizeID == 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "请选择要关联的奖品"})
			return
		}
		var wish model.Wish
		err := db.Transaction(func(tx *gorm.DB) error {
			if err := tx.First(&wish, id).Error; err != nil {
				return fmt.Errorf("心愿不存在")
			}
			if wish.Status != "done" {
				return fmt.Errorf("挣回中的心愿请在「修改」里关联奖品")
			}
			if wish.PrizeID != nil {
				return fmt.Errorf("这个心愿已经关联过奖品了")
			}
			prizeID, err := validateWishPrize(tx, &req.PrizeID, wish.ID)
			if err != nil {
				return err
			}
			wish.PrizeID = prizeID
			if err := redeemPrizeByWish(tx, *prizeID, time.Now()); err != nil {
				return err
			}
			return tx.Save(&wish).Error
		})
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusOK, wish)
	}
}
