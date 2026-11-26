@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Админка сайта КФФМ
where node >nul 2>nul
if errorlevel 1 (
  echo Не найден Node.js. Установите его с https://nodejs.org и запустите этот файл снова.
  pause
  exit /b 1
)
node admin\server.js
pause
