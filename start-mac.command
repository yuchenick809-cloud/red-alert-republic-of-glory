#!/bin/bash
cd "$(dirname "$0")"

# Ensure Homebrew (Apple Silicon & Intel), NVM, Volta, fnm Node paths are found when double-clicked from Finder
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$HOME/.fnm/current/bin:$PATH"
if [ -s "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1091
  . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
fi

echo "================================================================"
echo "  ★ 红色警戒2：共和国之辉 HD (macOS 独立应用窗口启动器) ★"
echo "================================================================"
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 未检测到 Node.js，请先安装 Node.js 18+："
  echo "       官网下载: https://nodejs.org/"
  echo "       或 Homebrew: brew install node"
  read -r -p "按回车退出..."
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "[1/3] 首次运行，正在安装依赖..."
  npm install || { read -r -p "依赖安装失败，按回车退出..."; exit 1; }
fi

if [ ! -f "dist/index.html" ]; then
  echo "[2/3] 正在构建高清客户端..."
  npm run build || { read -r -p "构建失败，按回车退出..."; exit 1; }
fi

launch_app_window() {
  sleep 2
  if [ -d "/Applications/Google Chrome.app" ]; then
    open -na "Google Chrome" --args --app="http://localhost:4000" --window-size=1280,760
  elif [ -d "/Applications/Microsoft Edge.app" ]; then
    open -na "Microsoft Edge" --args --app="http://localhost:4000" --window-size=1280,760
  else
    open "http://localhost:4000"
  fi
}

echo "[3/3] 正在启动局域网跨机服务端并以独立应用窗口打开游戏..."
echo "提示："
echo "  1. 游戏将以无地址栏的独立应用窗口打开，按 Alt+F 可进入全屏模式。"
echo "  2. 首次进入游戏点击「点此自动导入」将自动缓存原版素材与《共和国之辉》MOD。"
echo "  3. 同 Wi-Fi 下的 Mac / Windows 好友无需安装，直接浏览器打开下方局域网地址即可联机！"
echo "  4. 游戏运行期间请勿关闭本终端窗口，关闭即停止服务。"
echo ""

launch_app_window &
node server/lan-server.mjs
read -r -p "服务端已停止，按回车退出..."
