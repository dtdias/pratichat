<div align="center">

# PratiChat

### Central de atendimento para operações de WhatsApp

Gerencie conversas, tickets, filas, contatos e automações em uma única
plataforma, com comunicação em tempo real e arquitetura pronta para Docker.

<p>
  <a href="https://github.com/dtdias/pratichat"><img src="https://img.shields.io/badge/status-em%20desenvolvimento-6d28d9?style=flat-square" alt="Status: em desenvolvimento"></a>
  <a href="https://github.com/dtdias/pratichat/blob/dev/docker-compose.yml"><img src="https://img.shields.io/badge/Docker%20Compose-ready-2496ed?style=flat-square&logo=docker&logoColor=white" alt="Docker Compose"></a>
  <img src="https://img.shields.io/badge/Node.js-20%2B-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 20+">
  <img src="https://img.shields.io/badge/React-18-61dafb?style=flat-square&logo=react&logoColor=111827" alt="React 18">
  <img src="https://img.shields.io/badge/PostgreSQL-14-4169e1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL 14">
  <img src="https://img.shields.io/badge/Redis-7-dc382d?style=flat-square&logo=redis&logoColor=white" alt="Redis 7">
</p>

<p>
  <a href="#início-rápido">Início rápido</a> ·
  <a href="#recursos">Recursos</a> ·
  <a href="#arquitetura">Arquitetura</a> ·
  <a href="#desenvolvimento">Desenvolvimento</a>
</p>

</div>

## Visão geral

PratiChat é uma plataforma web para centralizar atendimento, acompanhar
conversas e organizar operações de suporte. O frontend React consome uma API
Express/TypeScript e recebe atualizações em tempo real via Socket.IO. PostgreSQL
mantém os dados transacionais e Redis sustenta cache e filas de processamento.

## Recursos

- Atendimento de conversas do WhatsApp em equipe.
- Tickets com status, transferência, avaliação e histórico.
- Filas, usuários, permissões, empresas e planos.
- Contatos, tags, notas, mensagens rápidas e arquivos.
- Campanhas, listas de contatos e agendamentos.
- Dashboard operacional e chat interno.
- Prompts e integrações com Typebot, N8N, Dialogflow e OpenAI.
- Notificações e eventos em tempo real com Socket.IO.
- Interface Pratichat responsiva, com tema claro/escuro e controles acessíveis.
- Integrações de e-mail, pagamentos e assinaturas.
- Persistência de sessões e dados em PostgreSQL.
- Filas e processamento assíncrono com Redis/Bull.

## Arquitetura

```mermaid
flowchart LR
    U["Navegador"] --> F["Frontend<br/>React + Material UI"]
    F -->|REST + Socket.IO| B["Backend<br/>Express + TypeScript"]
    B --> DB[(PostgreSQL)]
    B --> R[(Redis + Bull)]
    B --> W["WhatsApp Gateway<br/>WAHA GOWS / Baileys"]
    B --> X["Integrações<br/>Typebot · N8N · OpenAI · SMTP"]
```

| Camada | Tecnologia | Função |
| --- | --- | --- |
| Interface | React 18, Vite, Material UI, React Query | Aplicação web e experiência de atendimento |
| API | Node.js, Express, TypeScript | Regras de negócio, autenticação e REST |
| Tempo real | Socket.IO | Eventos de tickets, mensagens e sessões |
| Banco | PostgreSQL 14, Sequelize | Dados da aplicação e migrations |
| Filas | Redis 7, Bull | Cache, limites e processamento assíncrono |
| Mensageria | WAHA GOWS + Baileys legado | Sessões, webhooks e envio por provider |
| Deploy local | Docker Compose, Nginx | Execução integrada dos serviços |

## Início rápido

### Pré-requisitos

- Docker Desktop (Windows/macOS) ou Docker Engine com Compose v2 >= 2.20 (Linux).
- Git.
- Pelo menos 4 GB de memória disponíveis para o build do frontend.
- Node 18+ no host é opcional. Sem ele, o setup roda num container `node:20-alpine`
  (exige Docker).

### Configurar e subir (recomendado)

Na raiz do projeto:

```powershell
.\setup.cmd            # Windows
```

```bash
./setup.sh             # Linux/macOS
```

O setup:

1. Verifica Docker, Compose v2, o daemon e as portas 8081 (backend) e 3001 (frontend).
   Porta ocupada pelo próprio projeto é aceita.
2. Pergunta só o que falta: URLs públicas, banco embutido ou externo, horas para
   fechamento automático de tickets e, se quiser, SMTP e Gerencianet (s/N).
3. Gera segredos fortes (JWT, Redis, WAHA, senha do banco embutido). Nada é
   reaproveitado dos valores públicos antigos.
4. Grava `backend/.env`, `frontend/.env` e `.env` (raiz, só portas e perfil do
   Compose). Antes de sobrescrever, cria `<arquivo>.bak-<data>`. No Linux, 600.
5. Sobe os containers com `docker compose up --build -d`, espera o backend responder
   e roda o seed somente se o banco estiver vazio (nunca em banco com dados).

Se os `.env` já existirem completos, o setup mostra `configuração existente, pulando`
e oferece: manter e subir, editar ou sair.

Sem o setup, `docker compose up` não funciona: o Compose depende do `.env` da raiz.

### Flags

| Flag | Efeito |
| --- | --- |
| `--edit` | Altera variáveis já configuradas, com aviso de impacto e confirmação antes de cada uma |
| `--non-interactive` | Não pergunta: usa padrões e gera segredos. Falha se faltar obrigatória sem padrão. Valores podem vir de variáveis de ambiente com o mesmo nome (ex.: `DB_HOST=...`). Banco externo exige modo interativo |
| `--skip-up` | Só grava os `.env`; não sobe containers nem roda seed |
| `--create-admin` | Cria um administrador adicional numa instalação existente (ver "Usuário administrador") |
| `--rename-company` | Renomeia uma empresa existente, pelo id, com confirmação (ver "Renomear empresa") |
| `--help` | Mostra a ajuda |

Exemplo: `./setup.sh --non-interactive --skip-up`.

### Modo edição

```powershell
.\setup.cmd --edit
```

Lista as variáveis (segredos mascarados) e pede os números a alterar. Antes de
cada alteração com impacto, mostra um aviso e pede confirmação (s/N). Depois
grava com backup e oferece `docker compose up -d --build`. Principais impactos:

- **DB_USER / DB_PASS / DB_NAME**: com volume `postgres-data` existente, mudar aqui
  faz o backend perder o acesso ao banco. Para mudar de verdade, altere dentro do
  Postgres (`ALTER ROLE`/`ALTER DATABASE`) ou recrie o volume (apaga os dados).
- **JWT_SECRET / JWT_REFRESH_SECRET**: todos os usuários são deslogados.
- **REDIS_PASSWORD**: backend e Redis reiniciam juntos; se o volume for recriado,
  jobs de fila podem ser perdidos.
- **WAHA_API_KEY**: backend e WAHA reiniciam juntos.
- **WAHA_WEBHOOK_SECRET**: conexões WhatsApp já existentes mantêm o segredo antigo no
  WAHA. Os webhooks passam a ser rejeitados (401) até excluir e recriar a conexão.
- **DB_MODE**: os dados não são migrados entre o banco embutido e o externo. O volume
  embutido é mantido, mas o sistema passa a usar o outro banco.
- **FRONTEND_URL**: CORS e Socket.IO; se errada, o frontend fica bloqueado.
- **BACKEND_URL**: base dos links de mídia, inclusive os já salvos.
- **VITE_***, portas: exigem rebuild/recriação do frontend.

### Banco externo

Em `DB_MODE=external`, o PostgreSQL embutido não sobe. Dentro do container,
`localhost` aponta para o próprio container: para um banco na máquina host use
`host.docker.internal` (o compose já adiciona esse nome ao backend). O setup testa
alcance e login, pede confirmação antes das migrations (que alteram o schema) e
antes do seed. Ao trocar de embutido para externo, o setup para o postgres
embutido com `docker compose stop postgres`; o volume `postgres-data` é mantido e não
é apagado. O backend não suporta SSL para o banco hoje.

### Instalação anterior e segredos públicos

O compose antigo usava valores públicos (JWT, Redis `123456`, chaves do WAHA e
banco `user`/`senha`/`db_name`). Se o setup encontra esses valores, se o volume
`postgres-data` já existe sem `backend/.env`, ou se há segredos faltando nessa
instalação, ele mostra o impacto e pergunta:

- **(a) manter**: usa os valores legados. Funciona, mas os segredos continuam públicos.
  É o padrão quando há volume legado do banco embutido (há sessão WhatsApp a preservar).
  A escolha fica gravada em `backend/.env` como `LEGACY_SECRETS_ACCEPTED=true` (com
  comentário), e depois disso o setup só mostra um aviso de uma linha com o comando
  `./setup.sh --edit`.
- **(b) rotacionar**: gera segredos novos, após confirmação (s/N). É o padrão sem volume
  legado (ex.: `.env` copiado do exemplo antigo, ou modo externo). Com
  `--non-interactive` e sem volume, rotaciona automaticamente com aviso. Efeitos:
  - JWT novo: todos os usuários são deslogados.
  - Redis novo: backend e Redis reiniciam (jobs de fila podem ser perdidos se o volume for recriado).
  - WAHA novo: as sessões WhatsApp existentes mantêm o segredo antigo no WAHA; os webhooks
    dão 401 até excluir e recriar cada conexão no sistema.
  - Banco: não é rotacionado com volume existente. Troque com `ALTER ROLE` e `./setup.sh --edit`.

### Acessar

| Serviço | URL |
| --- | --- |
| Aplicação | [http://localhost:3001](http://localhost:3001) |
| Backend | [http://localhost:8081](http://localhost:8081) |
| WAHA | Serviço interno `waha:3000` |

Login: use o administrador criado no setup (o e-mail informado; a senha digitada não é
exibida em lugar nenhum). Se você optou pelo padrão, o usuário é `admin@admin.com`
com senha `123456`: essa senha é pública e precisa ser trocada no primeiro acesso.

### Verificar serviços

```powershell
docker compose ps
docker compose logs -f backend
```

### Usuário administrador

Em banco novo, o setup pergunta primeiro o nome da empresa (padrão `Empresa 1`). Essa
pergunta vale também se você não criar administrador. Depois pergunta se deve criar
agora o administrador inicial (padrão Sim). Se sim, pergunta nome, e-mail e senha
(oculta, digitada duas vezes, mínimo 8 caracteres, nunca `123456`). Se não, cria
`admin@admin.com` com senha `123456`, com aviso de senha pública.

Sem terminal interativo (`--non-interactive`), o setup lê `SETUP_COMPANY_NAME` (opcional,
usado mesmo sem administrador) e `SETUP_ADMIN_EMAIL` / `SETUP_ADMIN_PASSWORD` do ambiente
(opcionais: `SETUP_ADMIN_NAME`). Sem as duas últimas, usa `admin@admin.com` / `123456` com
aviso. Nenhuma senha é gerada aleatoriamente nem gravada em arquivo.

Para criar outro administrador numa instalação que já tem dados:

```powershell
.\setup.cmd --create-admin
```

Ele lista as empresas, pergunta nome, e-mail e senha, e pergunta se o novo usuário é
super administrador. Super acessa todas as empresas e gerencia planos, avisos, ajuda e
a lista de empresas; admin comum enxerga só a própria empresa. Recusa e-mail que já
existe, sem alterar nada.

Seed manual (banco novo apenas). Passe as variáveis por nome, para o valor não entrar
na linha de comando:

```powershell
$env:SEED_ADMIN_EMAIL = "voce@empresa.com"; $env:SEED_ADMIN_PASSWORD = "uma-senha-forte"
docker compose exec -e SEED_ADMIN_EMAIL -e SEED_ADMIN_PASSWORD backend npm run db:seed
```

Sem as variáveis, o seed cria `admin@admin.com` / `123456` (senha pública). Troque-a
imediatamente.

### Renomear empresa

```powershell
.\setup.cmd --rename-company
```

Lista as empresas (id e nome), pede o id (padrão 1), o novo nome (2 a 100 caracteres) e
mostra onde o nome aparece antes de confirmar (`s/N`, padrão não). Sem confirmação, nada é
gravado. O id, os usuários, os planos e os dados não mudam. O nome aparece na barra do topo
("Bem vindo a ..."), na lista de empresas do super administrador e nos relatórios do
dashboard. Id inexistente é recusado. Só interativo.

### Instalação legada (volume `pratichat_postgres-data` já existe)

Se o volume do banco embutido já existe e `backend/.env` não tem as credenciais, o setup
pergunta `(a) manter valores legados [padrão]  (b) rotacionar agora`. Enter escolhe (a): mantém
os valores públicos do compose antigo e grava `LEGACY_SECRETS_ACCEPTED=true` em
`backend/.env`. Rotacionar (b) não altera o banco com volume existente. Se o Docker estiver
parado ou inacessível, o setup para com erro explícito: nunca decide sobre segredos sem
consultar o Docker.

### Duplo clique (Windows)

Se você abrir o `setup.cmd` com duplo clique, a janela fica aberta no fim, com o código
de saída. A detecção usa o padrão exato do Explorer no `CMDCMDLINE` (`/c ""<caminho>" "`).
Em terminal (`cmd /c`, `.\setup.cmd`), não pausa. Variáveis:

- `SETUP_NO_PAUSE=1`: desliga a pausa no duplo clique.
- `SETUP_PAUSE=1`: força a pausa mesmo fora do duplo clique.
- `--non-interactive`: nunca pausa.

Os argumentos são validados numa whitelist antes de qualquer execução; opção desconhecida
sai com código 2 e o argumento não é exibido.

### Entrada de senha sem mascaramento

No modo container (sem Node 18+ no host), o wrapper roda o setup com `docker run -i`, sem
`-t`: a senha digitada fica visível na tela. O setup avisa antes do primeiro prompt de senha.
Para não expor a senha, instale o Node 18+ no host (o setup então mascara a digitação), ou
use as variáveis de ambiente `SETUP_ADMIN_*` com `--non-interactive`.

### Limitações

- No modo container, o setup não repassa variáveis de ambiente do host (só
  `COMPOSE_PROJECT_NAME`). Use os arquivos `.env`.
- O `.env` da raiz é derivado e fica com permissão 600 no Linux/macOS (no Windows, a
  permissão não se aplica). Ele guarda as credenciais que o compose injeta em
  postgres, redis e waha. Não edite à mão: use `./setup.sh --edit`, que o regenera.
  Só o backend lê `backend/.env` inteiro.
- `docker compose up` puro não funciona sem o setup antes: o compose exige o `.env` da raiz.
- A senha digitada no prompt (ex.: banco externo) aparece no terminal.
- Não há `setup.ps1`; use `setup.cmd` no PowerShell (`.\setup.cmd`).

### Parar aplicação

```powershell
docker compose down
```

O comando acima preserva os volumes. Para apagar banco, Redis e arquivos
persistidos, use com cuidado:

```powershell
docker compose down -v
```

## Desenvolvimento

Para setup manual no Windows, configure as variáveis de ambiente e execute os
comandos de backend e frontend descritos nesta seção.

### F5 no VS Code

1. Gere `frontend/build` na primeira execução.
2. Abra a raiz no VS Code.
3. Selecione `PratiChat (F5)` em **Run and Debug**.
4. Pressione `F5`.

O runner `.vscode/start-f5.js` inicia backend e frontend localmente. Ele não
executa migrations nem seeds.

### Interface e acessibilidade

O frontend usa Vite e React 18. A identidade Pratichat segue os tokens de
`DESIGN.md`, com azul de ação, superfícies claras/escuras, tipografia Manrope,
foco visível e espaçamento baseado em 4/8px. Controles de ícone usam o
`AccessibleIconButton`, que fornece nome acessível e tooltip por foco/hover.

### WhatsApp e WAHA

Novas conexões usam WAHA com engine GOWS. Conexões antigas continuam usando
Baileys até migração individual. Ao trocar uma conexão para WAHA, escaneie um
novo QR code; credenciais Baileys não são reutilizadas pelo WAHA.

O backend preserva REST e Socket.IO existentes. WAHA recebe eventos pelo
endpoint interno `/webhooks/waha`; a chave da API e o segredo do webhook ficam
somente no backend e no Compose.

Para produção, substitua `WAHA_API_KEY`, `WAHA_WEBHOOK_SECRET` e as credenciais
do dashboard por valores fortes. Não exponha a porta do WAHA diretamente à
internet.

Comandos locais:

```powershell
Set-Location frontend
npm start
npm test
npm run build
```

### Comandos úteis

```powershell
# Rebuild completo
docker compose up --build -d

# Logs de todos os serviços
docker compose logs -f

# Status dos containers
docker compose ps

# Parar sem apagar dados
docker compose down
```

## Variáveis principais

| Variável | Exemplo | Uso |
| --- | --- | --- |
| `PORT` | `8081` | Porta HTTP do backend |
| `FRONTEND_URL` | `http://localhost:3001` | Origem permitida pelo CORS |
| `DB_HOST` | `postgres` no Compose | Host do PostgreSQL |
| `DB_NAME` | `db_name` | Banco da aplicação |
| `REDIS_URI` | `redis://:senha@redis:6379` | Conexão com Redis |
| `JWT_SECRET` | valor secreto | Assinatura de tokens |
| `VITE_BACKEND_URL` | `http://localhost:8081` | URL da API no frontend |
| `VITE_HOURS_CLOSE_TICKETS_AUTO` | `24` | Prazo de encerramento automático |
| `WAHA_URL` | `http://waha:3000` | URL interna da API WAHA |
| `WAHA_API_KEY` | valor secreto | Autenticação da API WAHA |
| `WAHA_WEBHOOK_URL` | `http://backend:8081/webhooks/waha` | Callback de eventos WAHA |
| `WAHA_WEBHOOK_SECRET` | valor secreto | Autenticação dos webhooks WAHA |
| `WAHA_REQUEST_TIMEOUT_MS` | `30000` | Timeout das chamadas WAHA |

Valores de Compose são voltados para desenvolvimento local. Troque senhas,
segredos JWT, credenciais de e-mail e integrações antes de qualquer uso fora da
máquina local. Nunca publique arquivos `.env`.

## Estrutura do projeto

```text
.
├── backend/
│   ├── src/
│   │   ├── controllers/     # Entrada HTTP
│   │   ├── database/        # Migrations e seeds
│   │   ├── models/          # Modelos Sequelize
│   │   ├── routes/          # Rotas Express
│   │   └── services/        # Regras de negócio
│   ├── Dockerfile
│   └── package.json
├── frontend/
│   ├── public/
│   ├── src/
│   ├── index.html
│   ├── vite.config.js
│   ├── Dockerfile
│   └── package.json
├── .vscode/
├── docker-compose.yml
├── EXECUTAR.md
└── README.md
```

## Solução rápida de problemas

### Porta ocupada

Confira processos nas portas usadas:

```powershell
Get-NetTCPConnection -LocalPort 3001,5432,6379,8081 -ErrorAction SilentlyContinue
```

Pare containers da execução anterior ou altere as portas no Compose e nas URLs
do frontend/backend de forma consistente.

### Build frontend lento ou com avisos

O projeto usa dependências antigas e pode emitir avisos de depreciação. Avisos
de lint não impedem o build atual. Aguarde a conclusão antes de acessar a
aplicação.

### Migrations falharam

Veja o log do backend:

```powershell
docker compose logs backend
```

Em banco local descartável, recrie os volumes:

```powershell
docker compose down -v
docker compose up --build -d
```

## Status

PratiChat está em desenvolvimento ativo. Interfaces, integrações e regras de
negócio podem mudar entre versões.

## Licença

O projeto declara licença MIT no backend. Consulte a configuração legal do
projeto antes de redistribuir ou operar em produção.
