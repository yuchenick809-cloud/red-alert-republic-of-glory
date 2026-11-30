@echo off
chcp 65001 >nul
title 红色警戒2：共和国之辉 HD — 局域网联机启动器
echo ============================================================
echo   ★ 红色警戒2：共和国之辉 HD (Windows 一键启动器) ★
echo ============================================================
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

echo [3/3] 正在启动局域网跨机对战服务端 (Windows / Mac 互通)...
echo 提示：如果 Windows 防火墙弹窗，请勾选「专用网络」并点击「允许访问」！
echo.
start "" "http://localhost:3000"
call npm run start
pause
