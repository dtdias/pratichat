# Executar o PratiChat

Guia para executar o projeto localmente no Windows com PostgreSQL, Redis,
backend e frontend.

## Requisitos

- Node.js 20 ou superior
- npm
- Docker Desktop em execução
- Git

O projeto foi validado localmente com Node.js `24.18.1`, npm `10.5.0` e
Docker Desktop.

## 1. Iniciar PostgreSQL e Redis

Execute no PowerShell:

```powershell
docker run --name pratichat-postgres `
  -e POSTGRES_USER=user `
  -e POSTGRES_PASSWORD=senha `
  -e POSTGRES_DB=db_name `
  -p 5432:5432 `
  -d postgres:14

docker run --name pratichat-redis `
  -p 6379:6379 `
  -d redis:7 redis-server --requirepass 123456
```

Se os containers já existirem, use:

```powershell
docker start pratichat-postgres pratichat-redis
```

Validar serviços:

```powershell
docker exec pratichat-postgres pg_isready -U user -d db_name
docker exec pratichat-redis redis-cli -a 123456 ping
```

Respostas esperadas: `accepting connections` e `PONG`.

## 2. Configurar backend

Crie `backend/.env`:

```dotenv
NODE_ENV=development
BACKEND_URL=http://localhost:8081
FRONTEND_URL=http://localhost:3001
PORT=8081

DB_DIALECT=postgres
DB_HOST=localhost
DB_PORT=5432
DB_USER=user
DB_PASS=senha
DB_NAME=db_name

JWT_SECRET=local-jwt-secret-change-me
JWT_REFRESH_SECRET=local-jwt-refresh-secret-change-me

REDIS_URI=redis://:123456@127.0.0.1:6379
REDIS_OPT_LIMITER_MAX=1
REDIS_OPT_LIMITER_DURATION=3000

GERENCIANET_SANDBOX=true
GERENCIANET_CLIENT_ID=local-client-id
GERENCIANET_CLIENT_SECRET=local-client-secret
GERENCIANET_PIX_CERT=local
GERENCIANET_PIX_KEY=local-pix-key
```

Porta `8081` evita conflito com serviços que usam `8080`. Se `8080` estiver
livre, pode trocar `PORT` e `BACKEND_URL` para `8080`.

Instale dependências, compile e prepare banco:

```powershell
Set-Location backend
npm install --ignore-scripts
npm run build
npm run db:migrate
npm run db:seed
```

Execute backend em terminal aberto:

```powershell
npm run dev:server
```

Backend: `http://localhost:8081`.

## 3. Configurar frontend

Crie `frontend/.env`:

```dotenv
REACT_APP_BACKEND_URL=http://localhost:8081
REACT_APP_HOURS_CLOSE_TICKETS_AUTO=24
```

Instale dependências e gere build:

```powershell
Set-Location frontend
npm install --legacy-peer-deps --ignore-scripts
cmd /c "set NODE_OPTIONS=--openssl-legacy-provider&&set GENERATE_SOURCEMAP=false&&node_modules\.bin\react-scripts.cmd build"
```

Sirva o build em outro terminal:

```powershell
Set-Location frontend
node server.js
```

Frontend: `http://localhost:3001`.

## Executar com Docker Compose

Compose levanta frontend, backend, PostgreSQL e Redis:

```powershell
docker compose up --build
```

Acesse `http://localhost:3001`. Backend fica em `http://localhost:8081`.
Migrations e seeds rodam automaticamente na inicialização do backend.

Parar containers sem apagar dados:

```powershell
docker compose down
```

Para apagar também volumes e banco local, use com cuidado:

```powershell
docker compose down -v
```

Compose usa volumes `postgres-data`, `redis-data` e `backend-public` para
preservar banco, filas e arquivos enviados.

O script original de desenvolvimento usa sintaxe de variável de ambiente do
Linux. No Windows, o servidor Express acima é o caminho validado para servir o
build. Para tentar hot reload:

```powershell
$env:PORT="3001"
$env:NODE_OPTIONS="--openssl-legacy-provider"
npm exec -- react-scripts start
```

## Executar com F5 no VS Code

Depois de concluir o setup acima:

1. Abra a pasta raiz do projeto no VS Code.
2. Selecione `PratiChat (F5)` na aba **Run and Debug**.
3. Pressione `F5`.

O runner `.vscode/start-f5.js` inicia containers existentes, backend e
frontend. Ele não executa migrations nem seeds automaticamente. Use `Shift+F5`
para parar backend e frontend.

Na primeira execução, gere `frontend/build` conforme seção anterior. Se
PostgreSQL ou Redis ainda não existirem, crie-os com os comandos Docker deste
documento antes de pressionar `F5`.

## 4. Login inicial

As seeds criam usuário administrador:

```text
E-mail: admin@admin.com
Senha: 123456
```

Troque a senha depois do primeiro acesso.

## Comandos úteis

Backend:

```powershell
npm run build
npm run db:migrate
npx sequelize db:migrate:undo
npm test
```

Frontend:

```powershell
cmd /c "set NODE_OPTIONS=--openssl-legacy-provider&&set GENERATE_SOURCEMAP=false&&node_modules\.bin\react-scripts.cmd build"
```

Parar infraestrutura:

```powershell
docker stop pratichat-postgres pratichat-redis
```

## Problemas comuns

### `ECONNRESET` ou `EIDLETIMEOUT` no npm

Falha de rede no registry. Execute novamente o comando de instalação. As
opções `--fetch-retries` podem ser adicionadas se a rede estiver instável.

### Porta já ocupada

Confira portas:

```powershell
Get-NetTCPConnection -LocalPort 3001,5432,6379,8081 -ErrorAction SilentlyContinue
```

Se mudar a porta do backend, altere `PORT`, `BACKEND_URL` e
`REACT_APP_BACKEND_URL`.

### Migration falha em constraint duplicada

Compile antes de migrar:

```powershell
npm run build
npm run db:migrate
```

A migration de constraint de tickets foi corrigida para aguardar a remoção da
constraint anterior e tolerar banco parcialmente migrado.

### Seeds duplicadas

`npm run db:seed` deve ser executado apenas em banco novo. Não execute de novo
após os dados iniciais já existirem.
