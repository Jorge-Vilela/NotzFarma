@echo off
setlocal
cd /d "%~dp0"
title NOTZFARMA
echo Preparando o ambiente local do NOTZFARMA...
where node >nul 2>&1 || goto falha
docker info >nul 2>&1
if errorlevel 1 (
  docker desktop start --timeout 150
  if errorlevel 1 goto falha
)
if not exist node_modules\.bin\next.cmd (
  call npm ci
  if errorlevel 1 goto falha
)
call npm run db:start
if errorlevel 1 goto falha
if not exist .next\BUILD_ID (
  call npm run build
  if errorlevel 1 goto falha
)
echo Abra http://127.0.0.1:3000 no navegador. Mantenha esta janela aberta.
call npm start
if errorlevel 1 goto falha
exit /b 0

:falha
echo Verifique as mensagens acima e se o Node.js e o Docker Desktop estao instalados.
pause
exit /b 1
