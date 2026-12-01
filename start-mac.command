#!/bin/bash
cd "$(dirname "$0")"
echo "================================================================"
echo "  ★ 红色警戒2：共和国之辉 HD (macOS 一键启动器) ★"
echo "================================================================"
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 未检测到 Node.js，请先安装 Node.js 18+：https://nodejs.org/"
  read -p "按回车退出..."
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "[1/3] 首次运行，正在安装依赖..."
  npm install
fi

if [ ! -f "dist/index.html" ]; then
  echo "[2/3] 正在构建高清客户端..."
  npm run build
fi

echo "[3/3] 正在启动局域网跨机服务端 (Mac / Windows 互通)..."
echo "提示：同 Wi-Fi 下的 Mac / Windows 好友在浏览器访问下方显示的局域网地址即可零安装跨机联机！"
(sleep 2 && open "http://localhost:4000") &
npm run start
