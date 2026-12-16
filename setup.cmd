@echo off
rem Wrapper do setup.js para Windows.
rem Usa o Node do host (>= 18). Se nao houver, roda setup.js num container node:20-alpine
rem com o projeto montado e o Docker Desktop (socket /var/run/docker.sock).
rem Flags: so as conhecidas passam (whitelist, validada ANTES de qualquer outro passo; os argumentos nao sao reexpandidos).
rem Duplo clique (Explorer): a janela fica aberta no fim (pause), com o exit code.
rem   SETUP_NO_PAUSE=1 desliga; SETUP_PAUSE=1 forca; --non-interactive nunca pausa.
setlocal EnableDelayedExpansion
set "DIR=%~dp0"
set "DIR=%DIR:~0,-1%"
set "FLAGS="
set "NI_FLAG="
set "RC=0"
set "DBL=0"

rem ---- 1) whitelist: sem call e sem reexpandir os argumentos. Cada um e comparado e descartado com shift.
:parse
if "%~1"=="" goto after_parse
if /i "%~1"=="--edit" goto add_edit
if /i "%~1"=="--non-interactive" goto add_ni
if /i "%~1"=="--skip-up" goto add_skip
if /i "%~1"=="--create-admin" goto add_ca
if /i "%~1"=="--rename-company" goto add_rc
if /i "%~1"=="--help" goto add_help
if /i "%~1"=="-h" goto add_help
rem Nao ecoa o argumento: expandir %~1 num echo deixaria & executar comandos.
echo ERRO: opcao desconhecida ^(argumento nao exibido por seguranca^).
echo Opcoes validas: --edit --non-interactive --skip-up --create-admin --rename-company --help
set "RC=2"
goto finish

:add_edit
set "FLAGS=!FLAGS! --edit"
shift
goto parse

:add_ni
set "FLAGS=!FLAGS! --non-interactive"
set "NI_FLAG=1"
shift
goto parse

:add_skip
set "FLAGS=!FLAGS! --skip-up"
shift
goto parse

:add_ca
set "FLAGS=!FLAGS! --create-admin"
shift
goto parse

:add_rc
set "FLAGS=!FLAGS! --rename-company"
shift
goto parse

:add_help
set "FLAGS=!FLAGS! --help"
shift
goto parse

rem ---- 2) execucao: so com FLAGS validadas acima.
:after_parse
where node >nul 2>nul
if errorlevel 1 goto container
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 18 ? 0 : 1)" >nul 2>nul
if errorlevel 1 goto container
node "%DIR%\setup.js" !FLAGS!
set "RC=%errorlevel%"
goto finish

:container
echo Node 18+ nao encontrado no host: usando container node:20-alpine (requer Docker Desktop).
where docker >nul 2>nul
if errorlevel 1 (
  echo ERRO: Docker nao encontrado. Instale o Docker Desktop ou o Node 18+.
  set "RC=1"
  goto finish
)
rem Modo container usa docker -i sem -t: o host nao mascara a senha. Avisa antes do primeiro prompt de senha.
echo AVISO: modo container (sem mascaramento de senha): a senha digitada FICARA VISIVEL na tela.
rem -i (sem -t): os prompts sao de linha. SETUP_* e COMPOSE_PROJECT_NAME sao repassadas POR NOME
rem (o valor vem do ambiente do host e nao aparece na linha de comando).
docker run --rm -i ^
  -v "%DIR%:/app" -w /app ^
  -v /var/run/docker.sock:/var/run/docker.sock ^
  --add-host=host.docker.internal:host-gateway ^
  -e SETUP_ADMIN_NAME -e SETUP_ADMIN_EMAIL -e SETUP_ADMIN_PASSWORD -e SETUP_COMPANY_NAME -e SETUP_COMPANY_ID -e SETUP_ADMIN_SUPER ^
  -e SETUP_IN_CONTAINER=1 -e COMPOSE_PROJECT_NAME ^
  node:20-alpine sh -c "apk add --no-cache docker-cli docker-cli-compose docker-cli-buildx >/dev/null && exec node setup.js!FLAGS!"
set "RC=%errorlevel%"
goto finish

rem ---- 3) fim: pausa somente em duplo clique (nunca com --non-interactive).
:finish
if defined SETUP_NO_PAUSE set "DBL=0"
if not defined SETUP_NO_PAUSE if defined SETUP_PAUSE set "DBL=1"
if not defined SETUP_NO_PAUSE if not defined SETUP_PAUSE call :detect
if defined NI_FLAG set "DBL=0"
if "!DBL!"=="1" (
  echo.
  echo Codigo de saida: !RC!
  pause
)
exit /b !RC!

rem Padrao exato do Explorer no CMDCMDLINE: cmd.exe /c ""<caminho completo>" "
rem Terminal (cmd /c "<caminho>" --help) e PowerShell (/c ""<caminho>" --help") nao casam: o padrao termina em " ".
rem O teste e feito por powershell -EncodedCommand, com caminho e CMDCMDLINE vindos do ambiente (sem quoting do cmd).
:detect
set "SETUP_CL=!CMDCMDLINE!"
set "SETUP_SELF=%~f0"
for /f "usebackq delims=" %%R in (`%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NonInteractive -EncodedCommand JABjAD0AWwBzAHQAcgBpAG4AZwBdACQAZQBuAHYAOgBTAEUAVABVAFAAXwBDAEwAOwAgACQAbQA9ACcALwBjACAAIgAiACcAKwBbAHMAdAByAGkAbgBnAF0AJABlAG4AdgA6AFMARQBUAFUAUABfAFMARQBMAEYAKwAnACIAIAAiACcAOwAgAGkAZgAoACQAYwAuAEkAbgBkAGUAeABPAGYAKAAkAG0ALABbAFMAdAByAGkAbgBnAEMAbwBtAHAAYQByAGkAcwBvAG4AXQA6ADoATwByAGQAaQBuAGEAbABJAGcAbgBvAHIAZQBDAGEAcwBlACkAIAAtAGcAZQAgADAAKQB7ACcAMQAnAH0AZQBsAHMAZQB7ACcAMAAnAH0A`) do set "DBL=%%R"
exit /b 0
