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

- Docker Desktop com Compose.
- Git.
- Pelo menos 4 GB de memória disponíveis para o build frontend.

### Subir aplicação

Na raiz do projeto:

```powershell
docker compose up --build -d
```

O Compose inicia frontend, backend, PostgreSQL, Redis e WAHA. Backend executa
migrations automaticamente. Seeds devem ser executadas manualmente apenas na
configuração inicial do banco.

### Acessar

| Serviço | URL |
| --- | --- |
| Aplicação | [http://localhost:3001](http://localhost:3001) |
| Backend | [http://localhost:8081](http://localhost:8081) |
| WAHA | Serviço interno `waha:3000` |

Login inicial:

```text
E-mail: admin@admin.com
Senha: 123456
```

Troque a senha imediatamente em ambientes compartilhados.

### Verificar serviços

```powershell
docker compose ps
docker compose logs -f backend
```

### Criar dados iniciais

Após o primeiro `docker compose up`, execute seeds somente em banco novo:

```powershell
docker compose run --rm --entrypoint sh backend -c "npm run db:seed"
```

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

Para setup manual no Windows, variáveis de ambiente, migrations, seeds,
troubleshooting e execução pelo botão F5 do VS Code, consulte
[`EXECUTAR.md`](EXECUTAR.md).

### F5 no VS Code

1. Execute o setup inicial descrito em [`EXECUTAR.md`](EXECUTAR.md).
2. Gere `frontend/build` na primeira execução.
3. Abra a raiz no VS Code.
4. Selecione `PratiChat (F5)` em **Run and Debug**.
5. Pressione `F5`.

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
