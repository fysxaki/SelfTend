#!/bin/bash
# ============================================================
# SelfTend 部署/更新脚本
# 用法：cd /opt/selftend && bash deploy/2_deploy.sh
# 每次代码更新后运行此脚本即可
# ============================================================
set -e

export PATH=$PATH:/usr/local/go/bin
APP_DIR=/opt/selftend

cd "$APP_DIR"

# bash 是边执行边读脚本文件的：git pull 改了本脚本后，后半段会按旧的字节位置读新文件，
# 新加的步骤可能被跳过或错位执行。所以拉完代码后用新版脚本重新执行一遍（只拉一次）。
if [ "${SELFTEND_DEPLOY_PULLED:-}" != "1" ]; then
  echo "📥 拉取最新代码..."
  git pull
  SELFTEND_DEPLOY_PULLED=1 exec bash "$APP_DIR/deploy/2_deploy.sh" "$@"
fi

# ── 构建前端 ────────────────────────────────────────────────
echo "🔨 构建前端..."
cd "$APP_DIR/frontend"
npm install --silent
npm run build
echo "✅ 前端构建完成 → frontend/dist/"

# ── 构建后端 ────────────────────────────────────────────────
echo "🔨 构建后端..."
cd "$APP_DIR/backend"
go build -o selftend .
echo "✅ 后端构建完成 → backend/selftend"

# ── 配置 Nginx ──────────────────────────────────────────────
echo "⚙️  更新 Nginx 配置..."
cp "$APP_DIR/deploy/nginx.conf" /etc/nginx/sites-available/selftend
ln -sf /etc/nginx/sites-available/selftend /etc/nginx/sites-enabled/selftend
# 删掉默认站点避免冲突
rm -f /etc/nginx/sites-enabled/default
nginx -t
# reload 失败（比如端口冲突）时 systemctl 也返回成功，nginx 会继续跑旧配置，问题被藏到下次重启才爆发。
# 所以 reload 后检查错误日志里新增的 [emerg]，有就立刻失败。
NGINX_ERR=/var/log/nginx/error.log
ERR_LINES_BEFORE=$(wc -l < "$NGINX_ERR" 2>/dev/null || echo 0)
systemctl reload nginx
sleep 1
if tail -n +"$((ERR_LINES_BEFORE + 1))" "$NGINX_ERR" 2>/dev/null | grep -q '\[emerg\]'; then
  echo "❌ Nginx 新配置没有生效（仍在跑旧配置），错误："
  tail -n +"$((ERR_LINES_BEFORE + 1))" "$NGINX_ERR" | grep '\[emerg\]' | tail -5
  exit 1
fi
echo "✅ Nginx 已更新"

# ── 配置并重启 systemd 服务 ────────────────────────────────
echo "⚙️  更新后端服务..."
cp "$APP_DIR/deploy/selftend.service" /etc/systemd/system/selftend.service
systemctl daemon-reload
systemctl enable selftend
systemctl restart selftend
sleep 1

if systemctl is-active --quiet selftend; then
  echo "✅ 后端服务运行中"
else
  echo "❌ 后端服务启动失败，查看日志："
  journalctl -u selftend -n 20
  exit 1
fi

# ── 数据库每日备份 ─────────────────────────────────────────
cp "$APP_DIR/deploy/selftend-backup.service" /etc/systemd/system/
cp "$APP_DIR/deploy/selftend-backup.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now selftend-backup.timer
echo "✅ 数据库每日备份已启用（03:30，每日留 30 天 + 每月 1 号留 12 个月 → /root/backups/selftend）"

# ── Garmin 睡眠自动同步（仅当 garmin/.env 已配置才安装）────────────────
if [ -f "$APP_DIR/garmin/.env" ]; then
  echo "⚙️  配置 Garmin 睡眠同步..."
  cd "$APP_DIR/garmin"
  # 老服务器可能没装 venv 支持（早期 1_setup.sh 未包含），缺了就自动补
  if ! python3 -c "import ensurepip" >/dev/null 2>&1; then
    echo "   python3-venv 缺失，自动安装..."
    PYVER=$(python3 -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")')
    apt update -qq && apt install -y "python${PYVER}-venv" python3-pip || apt install -y python3-venv python3-pip
  fi
  # 幂等：venv 不存在或损坏（缺 pip）就重建
  if [ ! -x .venv/bin/pip ]; then
    rm -rf .venv
    python3 -m venv .venv
  fi
  ./.venv/bin/pip install -q --upgrade pip
  ./.venv/bin/pip install -q -r requirements.txt
  # 注册 timer（service 由 timer 触发，无需 enable service 本身）
  cp "$APP_DIR/deploy/selftend-garmin-sync.service" /etc/systemd/system/
  cp "$APP_DIR/deploy/selftend-garmin-sync.timer" /etc/systemd/system/
  systemctl daemon-reload
  systemctl enable --now selftend-garmin-sync.timer
  echo "✅ Garmin 同步定时器已启用（工作日10:00 / 周末15:00 / 每天21:00）"
  echo "   首次需换 token：cd $APP_DIR/garmin && ./.venv/bin/python garmin_login.py"
  echo "   手动测试一次：  systemctl start selftend-garmin-sync && journalctl -u selftend-garmin-sync -n 20"
else
  echo "⏭️  未检测到 garmin/.env，跳过 Garmin 同步（如需启用见 garmin/README.md）"
fi

echo ""
echo "🎉 部署完成！"
echo "   访问地址：https://zzz.fysxq.lat"
echo ""
echo "💡 如果是第一次部署，还需要申请 SSL 证书："
echo "   certbot --nginx -d zzz.fysxq.lat"
