@echo off
cd /d "%~dp0"
chcp 65001 >nul
title 红色警戒2：共和国之辉 HD — 跨平台局域网联机版
echo ================================================================
echo   ★ 红色警戒2：共和国之辉 HD (Windows 一键启动器) ★
echo ================================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 18+：https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [1/3] 首次运行，正在安装依赖...
  call npm install
)

if not exist "dist\index.html" (
  echo [2/3] 正在构建高清客户端...
  call npm run build
)

echo [3/3] 正在启动局域网跨机服务端 (Windows / Mac 互通)...
echo 提示：
echo   1. 首次进入游戏点击「导入/下载资源包」将自动从本地代理缓存原版素材与《共和国之辉》MOD。
echo   2. 同 Wi-Fi 下的 Windows / Mac 好友无需安装，直接浏览器打开下方显示的局域网地址即可联机！
echo   3. 若 Windows 弹出防火墙提醒，请点击「允许访问」（放行 4000 端口）。
echo   4. 游戏运行期间请勿关闭本黑色终端窗口，关闭即停止服务。
echo.
start "" /b cmd /c "ping -n 3 127.0.0.1 >nul & start http://localhost:4000"
node server\lan-server.mjs
pause
