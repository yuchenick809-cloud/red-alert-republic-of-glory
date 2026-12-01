@echo off
cd /d "%~dp0"
chcp 65001 >nul
title 红色警戒2：共和国之辉 HD — 跨平台局域网联机版
echo ================================================================
echo   ★ 红色警戒2：共和国之辉 HD (Windows 独立应用窗口启动器) ★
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

echo [3/3] 正在启动局域网跨机服务端并以独立应用窗口打开游戏...
echo 提示：
echo   1. 游戏将以无地址栏的独立应用窗口打开，按 Alt+F 可进入独占全屏（边缘滚屏更顺手）。
echo   2. 首次进入点击「点此自动导入」将自动缓存原版素材与《共和国之辉》MOD。
echo   3. 同 Wi-Fi 下的 Windows / Mac 好友直接浏览器打开下方局域网地址即可零安装联机！
echo   4. 游戏运行期间请勿关闭本黑色终端窗口，关闭即停止服务。
echo.

set "APP_BROWSER="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "APP_BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined APP_BROWSER if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "APP_BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined APP_BROWSER if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" set "APP_BROWSER=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if not defined APP_BROWSER if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "APP_BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not defined APP_BROWSER if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "APP_BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"

if defined APP_BROWSER (
  start "" /b powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process -FilePath '%APP_BROWSER%' -ArgumentList '--app=http://localhost:4000','--window-size=1280,760'"
) else (
  start "" /b cmd /c "ping -n 3 127.0.0.1 >nul & start http://localhost:4000"
)

node server\lan-server.mjs
pause
