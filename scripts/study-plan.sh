#!/usr/bin/env bash
# 学习计划读写：给 Mac 上每周排计划的 Claude Code 定时任务用。
# 通过 ssh 在服务器本机调接口，导入密钥只在服务器 .env 里读，不落到本机、不打印。
#
#   scripts/study-plan.sh context              # 打印进度汇总 JSON（目标、待做、近 28 天完成、成绩）
#   scripts/study-plan.sh import plan.json     # 写入新一轮计划，替换所有没做的计划任务
set -euo pipefail

HOST="${STUDY_PLAN_HOST:-racknerd}"
REMOTE_CURL='SECRET=$(grep "^SLEEP_IMPORT_SECRET=" /opt/selftend/backend/.env | cut -d= -f2-); curl -sS --fail-with-body -H "X-Import-Secret: $SECRET"'

case "${1:-}" in
  context)
    ssh "$HOST" "$REMOTE_CURL http://127.0.0.1:8080/api/study/plan/context"
    ;;
  import)
    file="${2:?用法: $0 import plan.json}"
    python3 -c 'import json,sys; json.load(open(sys.argv[1]))' "$file"
    ssh "$HOST" "$REMOTE_CURL -H 'Content-Type: application/json' --data-binary @- http://127.0.0.1:8080/api/study/plan/import" < "$file"
    ;;
  *)
    echo "用法: $0 context | import plan.json" >&2
    exit 2
    ;;
esac
echo
