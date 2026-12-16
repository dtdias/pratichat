@echo off
rem Wrapper minimo do setup.js (Windows). Precisa de Node 18+ no PATH. Opcoes: node setup.js --help
where node >nul 2>nul
if errorlevel 1 (
  echo ERRO: Node 18+ nao encontrado no PATH. Instale em https://nodejs.org ou rode setup.sh pelo Git Bash ou WSL.
  exit /b 1
)
node "%~dp0setup.js" %*
exit /b %ERRORLEVEL%
