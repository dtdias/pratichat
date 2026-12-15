@echo off
rem Wrapper do setup.js para Windows.
rem Usa o Node do host (>= 18). Se não houver, roda setup.js num container node:20-alpine
rem com o projeto montado e o Docker Desktop (socket /var/run/docker.sock).
rem Flags: só as conhecidas passam (whitelist); o resto é recusado. "if errorlevel 1" = ">= 1", por isso goto.
setlocal
set "DIR=%~dp0"
set "DIR=%DIR:~0,-1%"
set "FLAGS="

:parse
if "%~1"=="" goto check
if /i "%~1"=="--edit" goto add_edit
if /i "%~1"=="--non-interactive" goto add_ni
if /i "%~1"=="--skip-up" goto add_skip
if /i "%~1"=="--help" goto add_help
if /i "%~1"=="-h" goto add_help
rem Nao ecoa o argumento: expansao de %~1 dentro de echo deixa & executar comandos.
echo ERRO: opcao desconhecida ^(argumento nao exibido por seguranca^).
echo Opcoes validas: --edit --non-interactive --skip-up --help
exit /b 2

:add_edit
set "FLAGS=%FLAGS% --edit"
shift
goto parse

:add_ni
set "FLAGS=%FLAGS% --non-interactive"
shift
goto parse

:add_skip
set "FLAGS=%FLAGS% --skip-up"
shift
goto parse

:add_help
set "FLAGS=%FLAGS% --help"
shift
goto parse

:check
where node >nul 2>nul
if errorlevel 1 goto container
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 18 ? 0 : 1)" >nul 2>nul
if errorlevel 1 goto container
node "%DIR%\setup.js" %FLAGS%
exit /b %errorlevel%

:container
echo Node 18+ nao encontrado no host: usando container node:20-alpine (requer Docker Desktop).
where docker >nul 2>nul
if errorlevel 1 (
  echo ERRO: Docker nao encontrado. Instale o Docker Desktop ou o Node 18+.
  exit /b 1
)

rem -i (sem -t): os prompts são de linha; -t falha sem console. COMPOSE_PROJECT_NAME é repassado
rem para o compose do container não cair no projeto padrão (name: pratichat) por engano.
rem FLAGS contém só tokens da whitelist acima; nada de aspas ou metacaracteres chega ao sh.
docker run --rm -i ^
  -v "%DIR%:/app" -w /app ^
  -v /var/run/docker.sock:/var/run/docker.sock ^
  --add-host=host.docker.internal:host-gateway ^
  -e SETUP_IN_CONTAINER=1 -e COMPOSE_PROJECT_NAME ^
  node:20-alpine sh -c "apk add --no-cache docker-cli docker-cli-compose docker-cli-buildx >/dev/null && exec node setup.js%FLAGS%"
exit /b %errorlevel%
