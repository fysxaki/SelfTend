# SelfTend 每周学习计划（Claude Code 定时任务的提示词）

在 /Users/mayue/SelfTend 下工作。目标：根据学习进度，给 SelfTend「学习」页排下一轮任务。

## 步骤

1. 运行 `scripts/study-plan.sh context`，读进度 JSON：
   - `goals`：每门语言的目标、截止日期、优先级、教材
   - `pending`：还没做的任务（`batch` / `batch_title` 是当前这一轮）
   - `done_last_28`：近 28 天做完的任务（`done_date`、`minutes`）
   - `scores`：模考成绩时间线；`streak` / `days_last_7` / `days_last_28`：学习天数
2. 判断要不要排新一轮：
   - 当前一轮的计划任务（origin = plan）还剩 3 项以上没做，且这一轮写入不满 14 天 → **不排**，只输出一句进度总结就结束。
   - 否则排新一轮。
3. 排新一轮时，写一个 JSON 到 `/tmp/selftend-study-plan.json`，然后运行 `scripts/study-plan.sh import /tmp/selftend-study-plan.json`。
   写入会替换所有没做的计划任务（不攒欠账），手动添加的任务和已完成记录不受影响。
4. 最后用中文输出：这一轮排了什么、为什么这样排（一两句即可）。

## JSON 格式

```json
{
  "batch": "2026-12-w51-fr",
  "batch_title": "法语入门 · 第 1 轮",
  "tasks": [
    { "language": "fr", "skill": "listening", "minutes": 30, "title": "一句话说清做什么", "source": "教材出处", "note": "可选提示" }
  ]
}
```

- `batch`：新的唯一 ID（年-月-周序号-主题），不要复用旧的
- `language`：fr / en / ja
- `skill`：listening / reading / writing / speaking / vocab / grammar / review / other
- `minutes`：5–120；不填 `exp` 时，积分按时长自动折算（每 3 分钟 1 分）

## 排任务的原则（用户本人定的，必须遵守）

- 每轮 6–10 项，每项 30–60 分钟正常难度（日语单词除外）；**一句话说清做什么，不要拆得过细**，太细会让人逆反。
- 不绑日期：用户哪天想做哪项都行，选一项做完就算当天打卡；页面上另有常驻的「保底 5 分钟」，不用排。
- 优先级：
  - **法语为主**，大约占一半以上。目标是加拿大 EE 法语类别 NCLC 7（不是 CLB 7）。
  - 英语先摸底，再针对弱项，目标 CLB 8（雅思 G 类 听 7.5 / 读 6.5 / 写 6.5 / 说 6.5）。
  - 日语优先级最低，每轮最多 2 项「10 分钟单词」。
- 教材：
  - 英语：剑雅 19，G 类阅读和写作在书后 Test A/B。
  - 法语：《你好法语》或《Le Nouveau Taxi》，加 TCF/TEF Canada 真题。
  - 日语：《新完全掌握 N1》。
  - 以 `goals` 里的备注为准；用户改过就按新的来。
- 看 `done_last_28` 和 `scores` 调整：
  - 哪门、哪项做得少或分低，就多排一点。
  - 近 7 天几乎没学，就把下一轮排轻，6 项、偏 30 分钟。
  - 某类任务总是剩下没做，就换个形式，不要原样重排。
- 做过的整套真题不要重复排。需要记成绩的任务，在 `note` 里提醒「做完记进成绩曲线」。
- 没有用户的明确要求，不要改目标和已完成的记录。
