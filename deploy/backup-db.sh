#!/bin/bash
# SelfTend 数据库每日备份（由 selftend-backup.timer 每天 03:30 触发）
# 保留策略：每日备份留 30 天；每月 1 号的那份另存一份，留 12 个月。
# 数据库目前约 200K，压缩后几十 K，按这个策略总共不到 5MB。
set -euo pipefail

DB=/opt/selftend/backend/data.db
DIR=/root/backups/selftend
DAILY_KEEP_DAYS=30
MONTHLY_KEEP_DAYS=370

umask 077
mkdir -p "$DIR/daily" "$DIR/monthly"
TS=$(date +%Y%m%d-%H%M%S)
TMP="$DIR/daily/.tmp-$TS.db"

# 用 sqlite 的在线备份，而不是直接 cp：后端正在写的时候也能拿到一致的快照
sqlite3 "$DB" ".backup '$TMP'"
if [ "$(sqlite3 "$TMP" 'PRAGMA integrity_check;')" != "ok" ]; then
  echo "备份完整性检查失败" >&2
  rm -f "$TMP"
  exit 1
fi
gzip -c "$TMP" > "$DIR/daily/selftend-$TS.db.gz"
rm -f "$TMP"

if [ "$(date +%d)" = "01" ]; then
  cp "$DIR/daily/selftend-$TS.db.gz" "$DIR/monthly/"
fi

find "$DIR/daily"   -name 'selftend-*.db.gz' -mtime +"$DAILY_KEEP_DAYS"   -delete
find "$DIR/monthly" -name 'selftend-*.db.gz' -mtime +"$MONTHLY_KEEP_DAYS" -delete

echo "备份完成: $DIR/daily/selftend-$TS.db.gz ($(du -h "$DIR/daily/selftend-$TS.db.gz" | cut -f1))"
