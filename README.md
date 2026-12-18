<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg">
  <img src="docs/assets/banner.svg" alt="PratiChat: central de atendimento para operações de WhatsApp" width="100%">
</picture>

<p>
  <a href="https://github.com/dtdias/pratichat"><img src="https://img.shields.io/badge/status-em%20desenvolvimento-6d28d9?style=flat-square" alt="Status: em desenvolvimento"></a>
  <a href="https://github.com/dtdias/pratichat/blob/dev/docker-compose.yml"><img src="https://img.shields.io/badge/Docker%20Compose-ready-2496ed?style=flat-square&logo=docker&logoColor=white" alt="Docker Compose"></a>
  <img src="https://img.shields.io/badge/Node.js-20%2B-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 20+">
  <img src="https://img.shields.io/badge/React-18-61dafb?style=flat-square&logo=react&logoColor=111827" alt="React 18">
  <img src="https://img.shields.io/badge/PostgreSQL-14-4169e1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL 14">
  <img src="https://img.shields.io/badge/Redis-7-dc382d?style=flat-square&logo=redis&logoColor=white" alt="Redis 7">
  <img src="https://img.shields.io/badge/licen%C3%A7a-MIT%20(backend)-blue?style=flat-square" alt="Licença MIT (backend)">
</p>

<p>
  <a href="#início-rápido">Início rápido</a> ·
  <a href="#recursos">Recursos</a> ·
  <a href="#telas">Telas</a> ·
  <a href="#arquitetura">Arquitetura</a> ·
  <a href="#variáveis-de-ambiente">Variáveis</a> ·
  <a href="#operação">Operação</a> ·
  <a href="#desenvolvimento-sem-docker">Desenvolvimento</a> ·
  <a href="#testes">Testes</a> ·
  <a href="#solução-de-problemas">Problemas</a>
</p>

<img src="docs/images/gifs/demo-login-atendimentos.gif" alt="Demonstração do PratiChat com dados fictícios: login, lista de atendimentos e abertura de uma conversa" width="960"><br>
<sub><a href="docs/images/videos/tour-completo.mp4">Ver o tour completo em vídeo</a></sub>

</div>

## Visão geral

O PratiChat centraliza o atendimento de WhatsApp em uma plataforma web: conversas, tickets,
filas, contatos, campanhas e automações, com atualizações em tempo real.

O frontend React (Vite) consome uma API Express/TypeScript. O backend recebe os eventos das
sessões WhatsApp (via WAHA, com Baileys legado) e os publica por Socket.IO. PostgreSQL guarda os
dados e Redis sustenta o cache e as filas (Bull).

Para rodar, a forma recomendada é o **setup** da raiz do projeto, que configura tudo e sobe os
containers com Docker Compose. Veja [Início rápido](#início-rápido).

## Recursos

- Atendimento de conversas do WhatsApp em equipe, com tickets (status, transferência,
  avaliação e notas).
- Filas, usuários, perfis, empresas e planos.
- Contatos, listas de contatos, tags, mensagens rápidas e arquivos.
- Campanhas com agendamento e agendamentos de mensagens.
- Dashboard operacional e chat interno.
- Integrações de automação: Typebot e N8N (ou webhook), e OpenAI no fluxo de mensagens.
- Recuperação de senha por e-mail (SMTP, opcional), cobranças Pix e assinaturas via Gerencianet
  (opcional).
- Eventos em tempo real com Socket.IO.
- Tema claro e escuro, com controles de ícone acessíveis (nome e tooltip).

## Telas

> As telas usam **dados fictícios** (empresa "Café Aurora", atendentes, contatos com telefones
> `+55 11 90000-0xxx` e conversas inventadas). Nenhum dado real aparece.

<table>
  <tr>
    <td width="50%"><img src="docs/images/screenshots/login-claro.png" alt="Tela de login"><br><sub><b>Login</b>: acesso com e-mail e senha.</sub></td>
    <td width="50%"><img src="docs/images/screenshots/atendimentos-claro.png" alt="Atendimentos"><br><sub><b>Atendimentos</b>: tickets abertos, aguardando e a conversa aberta.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/screenshots/dashboard-claro.png" alt="Dashboard"><br><sub><b>Dashboard</b>: indicadores do atendimento e desempenho por atendente.</sub></td>
    <td width="50%"><img src="docs/images/screenshots/contatos-claro.png" alt="Contatos"><br><sub><b>Contatos</b>: lista de contatos com número do WhatsApp.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/screenshots/filas-claro.png" alt="Filas"><br><sub><b>Filas</b>: setores com cor e mensagem de saudação.</sub></td>
    <td width="50%"><img src="docs/images/screenshots/conexoes-claro.png" alt="Conexões"><br><sub><b>Conexões</b>: sessões do WhatsApp e estado de cada uma.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/screenshots/atendimentos-escuro.png" alt="Atendimentos no tema escuro"><br><sub><b>Tema escuro</b>: a mesma tela de atendimentos no modo escuro.</sub></td>
    <td width="50%"><img src="docs/images/gifs/demo-login-atendimentos.gif" alt="Demonstração: login, lista de atendimentos e abertura de uma conversa"><br><sub><b>Demonstração</b> (GIF, 1,84 MB): login, lista de atendimentos e abertura de conversas.</sub></td>
  </tr>
</table>

Catálogo completo (screenshots extras, GIFs e vídeos, com tamanhos e SHA-256): [docs/images/README.md](docs/images/README.md).
Tour de ~75 s em vídeo (MP4, 999 KB): [docs/images/videos/tour-completo.mp4](docs/images/videos/tour-completo.mp4).

## Arquitetura

```mermaid
flowchart LR
    U["Navegador"] --> F["Frontend<br/>React + Vite (nginx na imagem)"]
    F -->|REST + Socket.IO| B["Backend<br/>Express + TypeScript"]
    B --> DB[(PostgreSQL 14)]
    B --> R[(Redis 7 + Bull)]
    B --> W["WhatsApp<br/>WAHA GOWS / Baileys legado"]
    B --> X["Integrações<br/>Typebot · N8N · OpenAI · SMTP · Gerencianet"]
```

| Camada | Tecnologia | Função |
| --- | --- | --- |
| Interface | React 18, Vite, Material UI, React Query | Aplicação web e tela de atendimento |
| API | Node.js 20 (imagem), Express, TypeScript | Regras de negócio, autenticação e REST |
| Tempo real | Socket.IO | Eventos de tickets, mensagens e sessões |
| Banco | PostgreSQL 14, Sequelize | Dados da aplicação e migrations |
| Filas e cache | Redis 7, Bull, ioredis | Filas assíncronas e cache |
| WhatsApp | WAHA (engine GOWS) e Baileys (legado) | Sessões, webhooks e envio de mensagens |
| Deploy local | Docker Compose v2, nginx | Execução integrada dos serviços |

Observação: a interface usa Material UI v4 (`@material-ui/core`) e v5 (`@mui/material`) no mesmo projeto.

## Início rápido

### Pré-requisitos

| Item | Windows | Linux |
| --- | --- | --- |
| Docker | Docker Desktop **em execução** (engine "Running") | Docker Engine com plugin Compose v2 >= 2.20 |
| Permissão | Usuário comum | Usuário no grupo `docker` (o setup não usa `sudo`) |
| Git | Git para Windows | Git |
| Node | **Obrigatório (>= 18) no PATH.** Sem ele, o `setup.cmd` para com mensagem. Alternativa: `setup.sh` pelo Git Bash ou WSL | Opcional (>= 18). Sem Node, o `setup.sh` roda o setup num container `node:20-alpine` |
| Memória | Sem mínimo medido pelo projeto. A primeira subida (build do frontend e migrations) é a mais pesada | Idem |

Portas usadas no host: **8081** (backend) e **3001** (frontend). Postgres, Redis e WAHA não
publicam porta: ficam só na rede do Compose.

### Windows

1. Abra o Docker Desktop e espere o engine ficar "Running".
2. Clone o repositório e entre na pasta.
3. No **PowerShell** ou no **cmd**, na raiz do projeto:

   ```powershell
   .\setup.cmd
   ```

4. Responda às perguntas. Ao final, acesse http://localhost:3001.

Duplo clique em `setup.cmd` também funciona: sem argumentos, num terminal, o setup espera Enter no
fim, para a janela não fechar antes da mensagem. Não rode o `.cmd` no Git Bash: use `./setup.sh` lá.

`setup.cmd` é só um atalho para `node setup.js`: não tem lógica própria. Os argumentos são repassados
ao `setup.js`, que aceita só as opções listadas abaixo e recusa as demais.

### Linux

1. Confirme que o Docker responde (`docker info`) e que seu usuário está no grupo `docker`.
2. Clone o repositório e entre na pasta.
3. Na raiz do projeto:

   ```bash
   ./setup.sh
   ```

   O `setup.sh` já tem permissão de execução no Git (`100755`). Se ela tiver sido perdida,
   rode `chmod +x setup.sh`. Não use `sudo`.

4. Responda às perguntas. Ao final, acesse http://localhost:3001.

### O que o setup faz, em ordem

1. **Pré-requisitos**: confere Docker, plugin Compose (>= 2.20), o daemon e as portas 8081 e
   3001 (se a porta estiver ocupada pelo próprio projeto, é aceita).
2. **Configuração**: pergunta só o que falta: URLs públicas, banco embutido ou externo e, se
   quiser, SMTP e Gerencianet (s/N). O prazo de encerramento automático de tickets
   (`VITE_HOURS_CLOSE_TICKETS_AUTO`, 24 horas) é fixo: não é perguntado.
3. **Segredos**: gera JWT, Redis, WAHA e a senha do banco embutido. Nenhum valor público do
   compose antigo é reaproveitado sem sua escolha (ver [Instalação anterior](#instalação-anterior-e-segredos-públicos)).
4. **Arquivos**: grava `backend/.env`, `frontend/.env` e `.env` (raiz, derivado, com permissão
   600 no Linux). Antes de sobrescrever um arquivo, cria `<arquivo>.bak-<data>`.
5. **Banco**: em banco embutido, sobe o Postgres. Em banco externo, testa alcance e login e pede
   confirmação antes das migrations.
6. **Containers**: `docker compose up --build -d`, espera o backend responder (até 420 s, porque
   a primeira subida roda as migrations) e depois roda o seed **só se o banco estiver vazio**.
7. **Administrador e empresa** (banco novo): pergunta o nome da empresa (padrão `Empresa 1`) e se
   deve criar o administrador inicial agora. Veja [Administrador e empresa](#administrador-e-empresa).

Se os `.env` já existem completos, o setup mostra `configuração existente, pulando` e oferece:
manter e subir (padrão), editar variáveis, sair ou criar administrador (opção 4) e renomear
empresa (opção 5).

Sem o setup, `docker compose up` não funciona: o Compose exige o `.env` da raiz.

### Flags

Saída real de `node setup.js --help`:

```text
Uso: ./setup.sh | setup.cmd | node setup.js [opções]

Configura e sobe o PratiChat com Docker Compose.

Opções:
  --edit             altera variáveis já configuradas (aviso de impacto antes de cada uma)
  --non-interactive  não pergunta: usa padrões e gera segredos; falha se faltar obrigatória sem padrão.
                     Valores podem vir de variáveis de ambiente com o mesmo nome (ex.: DB_HOST=...).
                     Em instalação legada/segredos públicos, mantém os valores legados (com aviso).
  --skip-up          só grava os .env; não sobe containers nem roda seed
  --create-admin     cria um administrador adicional numa instalação existente (pergunta nome, e-mail,
                     senha oculta e empresa). Não interativo: SETUP_ADMIN_EMAIL, SETUP_ADMIN_PASSWORD,
                     SETUP_ADMIN_NAME, SETUP_COMPANY_ID, SETUP_ADMIN_SUPER=true|false.
  Não interativo (banco novo): SETUP_ADMIN_EMAIL + SETUP_ADMIN_PASSWORD criam o admin; sem elas,
                     usa admin@admin.com / 123456 (senha pública, com aviso). SETUP_COMPANY_NAME e
                     SETUP_ADMIN_NAME são opcionais.
  --rename-company   renomeia uma empresa existente (lista, pede o id e o novo nome, confirma). Só interativo.
  --force-project    permite operar um projeto Docker que já tem containers criados em OUTRO diretório
                     (pede confirmação s/N; sem terminal, a flag basta, com aviso).
  --help             mostra esta ajuda

Windows: sem argumentos, o setup aguarda Enter no fim (duplo clique não fecha a janela). SETUP_NO_PAUSE=1 desliga; SETUP_PAUSE=1 força.

Projeto Docker: por padrão "pratichat". Para instalar uma segunda cópia sem mexer na primeira, defina
COMPOSE_PROJECT_NAME (ex.: set COMPOSE_PROJECT_NAME=pratichat-teste no Windows; export no Linux/macOS).
Vazio ou só espaços = padrão. O setup mostra "Projeto Docker: X | Diretório: Y" antes de qualquer ação e
recusa um projeto que já tem containers de outra pasta (ver --force-project).
Ao remover o projeto pelo Docker Desktop, NÃO marque os volumes se quiser manter a instalação: os dados
ficam nos volumes (<projeto>_postgres-data etc.) e ./setup.sh (ou docker compose -p <projeto> up -d) recria os containers.

Arquivos: backend/.env (fonte), frontend/.env e .env (raiz: derivado, 600, com as credenciais
que o compose injeta em postgres/redis/waha). Antes de sobrescrever um .env é criado <arquivo>.bak-<data>.
```

| Flag | Efeito |
| --- | --- |
| `--edit` | Altera variáveis já configuradas, com aviso de impacto e confirmação antes de cada uma |
| `--non-interactive` | Não pergunta: usa padrões e gera segredos. Falha se faltar obrigatória sem padrão. Banco externo exige modo interativo |
| `--skip-up` | Só grava os `.env`; não sobe containers nem roda seed |
| `--create-admin` | Cria um administrador adicional numa instalação existente |
| `--rename-company` | Renomeia uma empresa existente, pelo id, com confirmação |
| `--force-project` | Opera um projeto Docker que tem containers de outra pasta (pede `s/N`; sem terminal, a flag basta) |
| `--help` | Mostra esta ajuda |

O wrapper aceita só essas opções. Argumento desconhecido sai com código 2 e não é exibido.

Exemplo: `./setup.sh --non-interactive --skip-up` (Linux) ou `.\setup.cmd --skip-up` (Windows).

### Exemplos sem terminal (`--non-interactive`)

Sem terminal interativo, o setup lê variáveis de ambiente com os mesmos nomes. A senha do
administrador não entra na linha de comando nem em arquivo.

PowerShell:

```powershell
$env:SETUP_COMPANY_NAME = "Minha Empresa"
$env:SETUP_ADMIN_NAME = "Maria Souza"
$env:SETUP_ADMIN_EMAIL = "maria@minhaempresa.com.br"
$sec = Read-Host "Senha do administrador" -AsSecureString
$env:SETUP_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $sec).Password
Remove-Variable sec
.\setup.cmd --non-interactive
Remove-Item Env:SETUP_ADMIN_PASSWORD
```

Bash:

```bash
export SETUP_COMPANY_NAME="Minha Empresa"
export SETUP_ADMIN_NAME="Maria Souza"
export SETUP_ADMIN_EMAIL="maria@minhaempresa.com.br"
read -rs -p "Senha do administrador: " SETUP_ADMIN_PASSWORD; echo
export SETUP_ADMIN_PASSWORD
./setup.sh --non-interactive
unset SETUP_ADMIN_PASSWORD
```

Sem `SETUP_ADMIN_EMAIL` e `SETUP_ADMIN_PASSWORD`, o setup cria `admin@admin.com` com senha
`123456` e avisa que a senha é pública. Não existe geração aleatória de senha.

### Instalação existente

Quando já existem `.env` e volumes, o setup verifica o que mudou. Em instalação com volume
embutido do compose antigo, a decisão sobre segredos públicos é (a) ou (b):

- **(a) manter** (recomendado e padrão com volume legado): mantém os valores atuais e grava
  `LEGACY_SECRETS_ACCEPTED=true` em `backend/.env`. Os segredos continuam públicos: rotacione
  depois com `--edit`, com calma.
- **(b) rotacionar** (pede confirmação): gera segredos novos. Efeitos: JWT novo (todos deslogam);
  Redis novo (backend e Redis reiniciam); WAHA novo (conexões existentes passam a dar 401 até
  serem excluídas e recriadas). O banco com volume existente não é rotacionado.

**Antes de rotacionar ou de qualquer mudança de banco**, faça backup (veja [Backup e restore](#backup-e-restore)).

### Modo edição

```powershell
.\setup.cmd --edit
```

Lista as variáveis (segredos mascarados) e pede os números a alterar. Antes de cada alteração
com impacto, mostra um aviso e pede confirmação (s/N). Depois grava com backup e oferece
`docker compose up -d --build`. Principais impactos:

| Variável | Impacto |
| --- | --- |
| `DB_USER`, `DB_PASS`, `DB_NAME` | Com volume `postgres-data` existente, mudar aqui faz o backend perder o acesso. Mude dentro do Postgres (`ALTER ROLE`, `ALTER DATABASE`) ou recrie o volume (apaga os dados) |
| `JWT_SECRET`, `JWT_REFRESH_SECRET` | Todos os usuários são deslogados |
| `REDIS_PASSWORD` | Backend e Redis reiniciam juntos. Se o volume for recriado, jobs de fila podem ser perdidos |
| `WAHA_API_KEY` | Backend e WAHA reiniciam juntos |
| `WAHA_WEBHOOK_SECRET` | Conexões WhatsApp existentes mantêm o segredo antigo no WAHA: webhooks são rejeitados (401) até excluir e recriar a conexão |
| `DB_MODE` | Os dados não migram entre o banco embutido e o externo. O volume embutido fica, mas o sistema passa a usar o outro banco |
| `FRONTEND_URL` | CORS e Socket.IO: se errada, o frontend fica bloqueado |
| `BACKEND_URL` | Base dos links de mídia, inclusive os já salvos |
| `VITE_*`, portas | Exigem rebuild e recriação do frontend |

### Banco externo

Em `DB_MODE=external`, o PostgreSQL embutido não sobe.

- Dentro do container, `localhost` aponta para o próprio container. Para um banco na máquina
  host, use `host.docker.internal` (o compose já adiciona esse nome ao backend, inclusive no Linux).
- O setup testa alcance e login e pede confirmação antes das migrations (que alteram o schema)
  e antes do seed.
- Ao trocar de embutido para externo, o setup para o postgres embutido com
  `docker compose stop postgres`. O volume `postgres-data` é mantido e não é apagado.
- **Não há configuração de SSL para o banco hoje.** Use um banco em rede confiável.

### Instalação anterior e segredos públicos

O compose antigo usava valores públicos (JWT, Redis `123456`, chaves do WAHA e banco
`user`/`senha`/`db_name`). Se o setup encontra esses valores, se o volume `postgres-data` já
existe sem `backend/.env`, ou se há segredos faltando, mostra o impacto e pergunta (a) ou (b),
como descrito em [Instalação existente](#instalação-existente).

- Com `--non-interactive` e volume legado, o setup mantém (a) com aviso e **não grava** a marca.
- Com `--non-interactive` sem volume, rotaciona automaticamente (b) com aviso.
- Se o Docker não responder, o setup para com erro: não decide sobre segredos sem consultar o Docker.

### Administrador e empresa

Em banco novo, o setup pergunta o nome da empresa (padrão `Empresa 1`) e se deve criar o
administrador inicial agora (padrão Sim): nome, e-mail e senha (oculta, digitada duas vezes,
mínimo 8 caracteres, nunca `123456`). Se você não criar, vale `admin@admin.com` com senha
`123456`, com aviso. Essa senha é pública: troque no primeiro acesso.

Para outro administrador numa instalação que já tem dados:

```powershell
.\setup.cmd --create-admin
```

O comando lista as empresas e pede o **id** da empresa (padrão 1), nome, e-mail e senha, e
pergunta se o novo usuário é super administrador. Super administrador acessa todas as empresas
e gerencia planos, avisos, ajuda, a lista de empresas, criar e apagar empresas. Admin comum vê
só a própria empresa. E-mail já existente é recusado, sem alterar nada.

Para renomear uma empresa:

```powershell
.\setup.cmd --rename-company
```

Lista as empresas, pede o id (padrão 1) e o novo nome (2 a 100 caracteres), mostra onde o nome
aparece e confirma (`s/N`, padrão não). O nome aparece na barra do topo ("Bem vindo a ..."),
na lista de empresas do super administrador e nos relatórios do dashboard. O id, os usuários,
os planos e os dados não mudam. Id inexistente é recusado.

Seed manual (só banco novo). Passe as variáveis por nome, para o valor não entrar na linha de comando:

```powershell
$env:SEED_ADMIN_EMAIL = "voce@empresa.com"; $env:SEED_ADMIN_PASSWORD = "uma-senha-forte"
docker compose exec -e SEED_ADMIN_EMAIL -e SEED_ADMIN_PASSWORD backend npm run db:seed
```

### Acesso e primeiros passos

| Serviço | URL |
| --- | --- |
| Aplicação | [http://localhost:3001](http://localhost:3001) |
| Backend | [http://localhost:8081](http://localhost:8081) |
| WAHA | Serviço interno `waha:3000` (não publicado) |

1. Faça login com o administrador criado no setup. O e-mail é o que você informou; a senha não
   aparece em nenhum arquivo nem na tela de resumo.
2. Crie as filas e usuários da equipe.
3. Para conectar um WhatsApp: em **Conexões**, crie uma conexão e escaneie o QR code com o
   aparelho. Conexões novas usam WAHA com engine GOWS; conexões antigas seguem em Baileys até
   a migração individual. Credenciais Baileys não são reaproveitadas pelo WAHA: ao trocar,
   escaneie um novo QR code.

> **Imagem do WAHA: `devlikeapro/waha:gows-2026.11.1`.** A tag `gows-2026.7.2` é recusada pelo
> WhatsApp (erro 405 *Client outdated*): a sessão falha antes de gerar o QR. Após atualizar
> (`docker compose pull waha && docker compose up -d waha backend`), pode ser preciso escanear um
> QR code novo. Voltar para a `gows-2026.7.2` reintroduz o erro. A compatibilidade do volume
> `waha-sessions` entre 2026.7.2 e 2026.11.1 **não foi testada** (a 7.2 nem chegava a conectar por causa
> do 405).

> **Sincronização do webhook das sessões WAHA.** Ao iniciar ou reconectar, o backend compara a
> config da sessão com a desejada. Divergência de **URL, segredo ou eventos** do webhook é corrigida
> na hora (sem ela os webhooks dão 401 ou não chegam), inclusive numa sessão conectada. Divergência
> **não crítica** (`retries` do webhook e metadata) não reinicia uma sessão conectada: é aplicada na
> próxima reconexão (o start ou o "Novo QR code" passa por STOPPED/STARTING). Assim um deploy não
> derruba todas as conexões de uma vez. Sessões conectadas ganham a retentativa de entrega do webhook
> (`exponential`, 10 tentativas, ~34 min) quando forem reconectadas.

## Variáveis de ambiente

Os arquivos reais (`backend/.env`, `frontend/.env`, `.env` da raiz) são gerados pelo setup e
estão no `.gitignore`. Nunca os publique. Os modelos de referência são `backend/.env.example` e
`frontend/.env.example`; não copie esses modelos à mão, use o setup.

Onde cada coisa fica:

- `backend/.env`: fonte da configuração do backend. Só o backend lê o arquivo inteiro.
- `frontend/.env`: variáveis `VITE_*`, embutidas no build (mudar exige rebuild).
- `.env` (raiz): derivado pelo setup, com nomes `COMPOSE_*` que o compose usa para postgres,
  redis e waha, além de portas e perfil (`COMPOSE_PROFILES=embedded-db` no modo embutido).

Principais variáveis do backend (G = gerada pelo setup; A = automática ou fixa; P = perguntada ou opcional):

| Variável | Exemplo | Origem | Uso |
| --- | --- | --- | --- |
| `NODE_ENV` | `production` | A | Modo de execução (fixo no compose) |
| `PORT` | `8081` | A | Porta interna do backend (fixa) |
| `BACKEND_HOST_PORT` | `8081` | P/A (raiz) | Porta publicada do backend no host |
| `FRONTEND_HOST_PORT` | `3001` | P/A (raiz) | Porta publicada do frontend no host |
| `BACKEND_URL` | `http://localhost:8081` | P | URL pública da API (links de mídia) |
| `FRONTEND_URL` | `http://localhost:3001` | P | Origem permitida pelo CORS e Socket.IO |
| `DB_MODE` | `embedded` / `external` | P | Banco embutido (container) ou externo |
| `DB_HOST`, `DB_PORT` | `postgres` / `5432` no compose | P/A | Host do PostgreSQL |
| `DB_NAME`, `DB_USER`, `DB_PASS` | `pratichat` | G (embutido) / P (externo) | Credenciais do banco |
| `DB_DEBUG` | `false` | A | Loga SQL no console quando `true` |
| `JWT_SECRET`, `JWT_REFRESH_SECRET` | valor secreto | G | Assinatura de tokens |
| `REDIS_PASSWORD`, `REDIS_URI` | valor secreto | G | Redis (a URI é montada no compose) |
| `REDIS_OPT_LIMITER_MAX`, `REDIS_OPT_LIMITER_DURATION` | `1`, `3000` | A | Limitador de filas |
| `WAHA_URL` | `http://waha:3000` | A | URL interna da API WAHA |
| `WAHA_API_KEY` | valor secreto | G | Autenticação da API WAHA |
| `WAHA_WEBHOOK_URL` | `http://backend:8081/webhooks/waha` | A | Callback de eventos WAHA |
| `WAHA_WEBHOOK_SECRET` | valor secreto | G | Autenticação dos webhooks WAHA |
| `WAHA_REQUEST_TIMEOUT_MS` | `30000` | A | Timeout das chamadas WAHA |
| `WAHA_QUERY_TIMEOUT_MS` | `20000` | A | Timeout de consultas WAHA em jobs e importações (acima dos ~10 s que o WAHA leva para responder 422 com sessão caída) |
| `WAHA_INTERACTIVE_TIMEOUT_MS` | `8000` | A | Timeout das consultas em requests do usuário (criar/editar contato, `/api/messages/send`). Sessão não WORKING responde 503 rápido |
| `WAHA_CONTACTS_IMPORT_MAX` | `20000` | A | Limite de contatos lidos na importação WAHA; ao atingir, grava aviso no log |
| `WAHA_DASHBOARD_USERNAME`, `WAHA_DASHBOARD_PASSWORD` | `admin` / valor secreto | A / G | Dashboard do WAHA |
| `FFMPEG_PATH` | `ffmpeg` | A | Conversão de mídia (instalado na imagem) |
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASS`, `MAIL_FROM` | | P (opcional) | SMTP para recuperação de senha |
| `GERENCIANET_CLIENT_ID`, `GERENCIANET_CLIENT_SECRET`, `GERENCIANET_PIX_KEY` | | P (opcional) | Gerencianet (Pix e assinaturas) |
| `GERENCIANET_PIX_CERT` | `meu-certificado` | P (opcional) | Nome do `.p12` em `backend/certs/`, sem a extensão |
| `LEGACY_SECRETS_ACCEPTED` | `true` | G (escolha (a)) | Marca de aceite dos segredos legados |

Principais variáveis do frontend:

| Variável | Exemplo | Uso |
| --- | --- | --- |
| `VITE_BACKEND_URL` | `http://localhost:8081` | URL da API (igual ao `BACKEND_URL` por padrão) |
| `VITE_HOURS_CLOSE_TICKETS_AUTO` | `24` | Prazo de encerramento automático. **Hoje nenhuma tela consome este valor.** |
| `PORT` | `3001` | Porta do `frontend/server.js` (`npm start`/F5). **No Docker o nginx escuta 3001 fixo** (`frontend/nginx.conf`), então esta variável não muda a porta do container |

Sobre `WAHA_URL` e `WAHA_WEBHOOK_URL`: no Docker, o compose injeta `http://waha:3000` e
`http://backend:8081/webhooks/waha` (nomes da rede interna do Compose). Esses valores têm
prioridade sobre o `backend/.env`, que tem `http://localhost:3000` e
`http://localhost:8081/webhooks/waha` para o backend rodando fora do Docker.

Valores do compose são para desenvolvimento local. Troque senhas, segredos JWT, credenciais de
e-mail e de integrações antes de qualquer uso fora da máquina local.

## API de envio de mensagens (`POST /api/messages/send`)

Envia mensagem para um número, usando a conexão indicada na rota (`:whatsappId`), não a conexão
padrão da empresa. Antes de enviar, valida o número e busca a foto de perfil pela mesma conexão.

**Mudança de contrato (WAHA, etapa 1):** a validação passou a usar `checkExists` no WAHA. Os códigos
de erro são estes:

| Situação | HTTP | Corpo | Observação |
| --- | --- | --- | --- |
| Número enviado com sucesso | 200 | `{ "mensagem": "Mensagem enviada" }` | Igual ao anterior |
| Número inexistente no WhatsApp | 400 | `{ "error": "Não foi possível enviar a mensagem, tente novamente em alguns instantes" }` | Igual ao legado. O código interno `ERR_CHECK_NUMBER` vai só para o log |
| Sessão da conexão não está conectada (WAHA não WORKING) | 503 | `{ "error": "ERR_WAHA_SESSION_NOT_WORKING" }` | **Novo.** Resposta em até ~8 s. Antes o WAHA não validava e o envio falhava depois |
| WAHA indisponível ou sem resposta no tempo limite | 503 | `{ "error": "ERR_WAHA_UNAVAILABLE" }` | **Novo.** Igual ao acima |

Para conexões Baileys (legado), o comportamento de validação não mudou.

Criar e editar contato (`/api/contacts`) segue o mesmo princípio: número inexistente responde 400
`ERR_WAPP_INVALID_CONTACT`. Sessão caída responde 503 `ERR_WAHA_SESSION_NOT_WORKING`.

## Operação

### Comandos úteis

```powershell
docker compose ps                       # estado dos containers
docker compose logs -f backend          # logs do backend (migrations aparecem aqui)
docker compose logs -f                  # logs de todos os serviços
docker compose up --build -d            # rebuild e subida
docker compose stop postgres            # para o banco embutido, mantém o volume
docker compose down                     # para e remove containers, MANTÉM volumes
```

> **Aviso:** `docker compose down -v` remove os volumes (`postgres-data`, `redis-data`,
> `waha-sessions`, `waha-media`, `backend-public`). Isso apaga o banco, as sessões WhatsApp e os
> arquivos enviados. Use só em ambiente descartável, e faça backup antes.

### Atualizar a versão

```bash
git pull --ff-only
./setup.sh          # Windows: .\setup.cmd
```

O setup reaproveita os `.env` existentes (criando backup antes de sobrescrever) e recria só o
que mudou. Se ele perguntar sobre segredos, mantenha (a) até planejar a rotação.

### Backup e restore

Os comandos abaixo valem só para o banco embutido (`DB_MODE=embedded`). Dentro do container
`postgres`, o compose já define `POSTGRES_USER` e `POSTGRES_DB` (a partir de `COMPOSE_DB_USER` e
`COMPOSE_DB_NAME` do `.env` da raiz), então não é preciso digitar usuário nem banco. O arquivo
passa por `/tmp` do container e vai para a sua máquina com `docker compose cp`. Assim nenhum
comando depende de `<` ou `>` do shell da máquina.

**Backup, bash:**

```bash
docker compose exec -T postgres sh -c 'pg_dump -U $POSTGRES_USER -d $POSTGRES_DB > /tmp/backup.sql'
docker compose cp postgres:/tmp/backup.sql ./backup-banco.sql
docker compose exec -T postgres rm -f /tmp/backup.sql
```

**Backup, PowerShell (5.1 ou 7):**

```powershell
docker compose exec -T postgres sh -c 'pg_dump -U $POSTGRES_USER -d $POSTGRES_DB > /tmp/backup.sql'
docker compose cp postgres:/tmp/backup.sql .\backup-banco.sql
docker compose exec -T postgres rm -f /tmp/backup.sql
```

**Restore.** Atenção: o restore **apaga todos os dados atuais** do banco (o schema `public`
inteiro, com usuários, tickets, mensagens e configurações). Use em banco vazio ou depois de um
backup de segurança. Pare o backend e o frontend antes e suba de novo depois.

Bash:

```bash
docker compose stop backend frontend
docker compose cp ./backup-banco.sql postgres:/tmp/restore.sql
echo "DROP SCHEMA public CASCADE; CREATE SCHEMA public;" | docker compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U $POSTGRES_USER -d $POSTGRES_DB -f -'
docker compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U $POSTGRES_USER -d $POSTGRES_DB -f /tmp/restore.sql'
docker compose exec -T postgres rm -f /tmp/restore.sql
docker compose start backend frontend
```

PowerShell (5.1 ou 7):

```powershell
docker compose stop backend frontend
docker compose cp .\backup-banco.sql postgres:/tmp/restore.sql
'DROP SCHEMA public CASCADE; CREATE SCHEMA public;' | docker compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U $POSTGRES_USER -d $POSTGRES_DB -f -'
docker compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U $POSTGRES_USER -d $POSTGRES_DB -f /tmp/restore.sql'
docker compose exec -T postgres rm -f /tmp/restore.sql
docker compose start backend frontend
```

Os trechos de SQL vão por stdin (`-f -`), não como argumento: o Windows PowerShell 5.1 quebra
argumentos que têm aspas duplas, por isso o `sh -c` usa só aspas simples. Ao restaurar um
backup feito em outra versão do PostgreSQL, confira a compatibilidade antes.

Além do banco, as sessões WhatsApp (`waha-sessions`) e os arquivos (`backend-public`) são volumes
Docker. Faça backup deles também se não quiser refazer os QR codes.

## Desenvolvimento sem Docker

O caminho recomendado é o Compose. Para desenvolver com `npm` no host, você precisa de
PostgreSQL e Redis rodando (o backend não sobe sem eles).

O `docker-compose.yml` do projeto **não publica** as portas de Postgres e Redis (eles ficam só
na rede do Compose). Para o backend no host alcançá-los, há duas saídas:

- um Postgres e um Redis instalados na própria máquina, com usuário e senha iguais aos de
  `backend/.env` (`DB_*` e `REDIS_URI`); ou
- publicar as portas só em `127.0.0.1` com um arquivo **local** `docker-compose.override.yml`
  na raiz. O Compose o lê sozinho. Não crie esse arquivo no repositório nem o commite:

  ```yaml
  # docker-compose.override.yml (local; não commitar)
  services:
    postgres:
      ports:
        - "127.0.0.1:5432:5432"
    redis:
      ports:
        - "127.0.0.1:6379:6379"
  ```

  Se a porta 5432 já estiver ocupada, troque só o lado do host (ex.: `"127.0.0.1:5433:5432"`) e
  ajuste `DB_PORT` em `backend/.env`. Suba só os dois serviços com `docker compose up -d postgres redis`.
  O `backend/.env` já traz `DB_HOST=localhost` e `REDIS_URI` com `127.0.0.1:6379` para isso.

### Backend

```bash
cd backend
npm install
npm run db:migrate     # migrations no banco configurado em backend/.env
npm run dev:server     # ts-node-dev, com reload
```

### Frontend

```bash
cd frontend
npm install --legacy-peer-deps
npm start              # Vite em http://localhost:3001 (host 0.0.0.0)
```

`--legacy-peer-deps` é a mesma opção usada no `frontend/Dockerfile`, por causa das dependências antigas e da mistura de Material UI v4 e v5.

### VS Code (F5)

Existe o runner `.vscode/start-f5.js` (configuração `PratiChat (F5)` em *Run and Debug*). Ele
exige `backend/.env` e `frontend/build/index.html` (gere com `npm run build` no frontend), tenta
iniciar os containers `pratichat-postgres` e `pratichat-redis` e sobe backend e frontend. Ele não
roda migrations nem seeds. **Atenção:** o Compose v2 nomeia os containers `pratichat-postgres-1`
e `pratichat-redis-1`, então o runner pode não encontrá-los. Nesse caso suba antes com
`docker compose up -d postgres redis`. As mensagens de erro do runner citam `EXECUTAR.md`, que
não existe neste repositório.

## Testes

Os testes ficam em três lugares:

| Onde | Comando | Observações |
| --- | --- | --- |
| Raiz (setup) | `node --test tests/admin.test.js tests/company.test.js tests/compose.test.js tests/guards.test.js tests/isolation.test.js tests/policy.test.js tests/project.test.js tests/security.test.js tests/security_input.test.js tests/setup.test.js tests/wrapper.test.js` | Testes do `setup.js` e do wrapper. `tests/_isolate.js` isola o ambiente (projeto `pratichat-test-*`); `isolation.test.js` falha se algum teste puder usar o projeto `pratichat`. `project.test.js` usa `docker` mockado. `wrapper.test.js` roda `setup.cmd --help` só no Windows, sobre uma cópia temporária |
| Frontend | `cd frontend && npm test` | Vitest (`vitest run`). Hoje cobre tokens de design e `AccessibleIconButton` |
| Backend | `cd backend && npm test` | Jest. O script `pretest` roda migrations e seeds em `NODE_ENV=test`, então **exige banco PostgreSQL acessível**. Hoje há um spec de utilitários do WAHA |

O lint do backend (`npm run lint`) está quebrado no estado atual. Não use como gate até corrigir.

## Estrutura do projeto

```text
.
├── backend/                  API Express + TypeScript
│   ├── src/
│   │   ├── config/           Configuração (banco, Gerencianet)
│   │   ├── controllers/      Entrada HTTP
│   │   ├── database/         Migrations e seeds
│   │   ├── helpers/          Utilitários (sessão WhatsApp, tickets, tokens, mensagens)
│   │   ├── libs/             Cache Redis, cliente WhatsApp
│   │   ├── models/           Modelos Sequelize
│   │   ├── routes/           Rotas Express
│   │   ├── scripts/          setupAdmin.ts (criar admin, contar, listar e renomear empresa)
│   │   └── services/         Regras de negócio
│   ├── Dockerfile            Node 20, build e docker-entrypoint.sh (migrations antes de subir)
│   └── package.json
├── frontend/                 Interface React + Vite
│   ├── src/
│   │   ├── design/           Tokens de design e tema claro/escuro
│   │   ├── pages/            Telas
│   │   └── services/         Cliente HTTP e Socket.IO
│   ├── server.js             Servidor estático (porta 3001)
│   ├── nginx.conf            Configuração do nginx na imagem
│   ├── Dockerfile            Build com Node 20 e imagem nginx
│   └── package.json
├── docs/assets/              Banners do README
├── graphify-out/             Artefatos do grafo de código (versionados)
├── tests/                    Testes do setup e dos wrappers
├── .vscode/                  Launch do F5 e runner start-f5.js
├── setup.js                  Setup (lógica)
├── setup.cmd                 Wrapper mínimo do Windows (chama node setup.js)
├── setup.sh                  Wrapper do Linux/macOS
├── docker-compose.yml        Serviços: postgres, redis, waha, backend, frontend
├── .gitattributes            *.cmd em CRLF e *.sh em LF: não converta essas quebras
└── README.md
```

## Duas instalações na mesma máquina (projeto Docker)

O projeto Docker padrão é `pratichat` (volumes `pratichat_*`, containers `pratichat-*-1`). Para uma
segunda cópia sem mexer na primeira, defina `COMPOSE_PROJECT_NAME` com outro nome, antes de rodar o setup:

```powershell
$env:COMPOSE_PROJECT_NAME = "pratichat-teste"; node setup.js
```

```bash
COMPOSE_PROJECT_NAME=pratichat-teste ./setup.sh
```

- Vazio ou só espaços = padrão `pratichat`. Use minúsculas, números, `_` e `-`.
- Todo comando do setup usa `-p <projeto>` explícito. O setup mostra `Projeto Docker: X | Diretório: Y`
  antes de qualquer ação.
- Se já existem containers desse projeto criados de OUTRA pasta, o setup recusa (ver "Solução de problemas").
  `--force-project` libera, com confirmação `s/N`.
- Não mude `name: pratichat` no `docker-compose.yml`: trocaria os nomes dos volumes e a instalação
  existente deixaria de achar os dados.

**Modo container (Linux/macOS sem Node):** o `setup.sh` roda o setup num `node:20-alpine` com o repo montado
**no mesmo caminho do host** (`-v "$DIR:$DIR" -w "$DIR"`). Assim o label `working_dir` dos containers é o
caminho do host, igual ao da execução nativa: as duas formas enxergam a mesma instalação. No Windows o modo
container não funciona (o Docker exige caminho absoluto Linux): use Node 18+.

**Instalação do modo container antigo (label `/app`):** instalações criadas quando o repo era montado em
`/app` têm label `working_dir=/app`. Com terminal, o setup avisa e pede confirmação `s/N`. Sem terminal (ex.: `--non-interactive`)
ele recusa; use `--force-project`. Confirmar não muda o label: a pergunta volta a cada execução. Para ter o
label do caminho do host, recrie só os containers com o setup atual (`docker compose -p <projeto> down`, sem
`-v`, e depois `./setup.sh`): os volumes e os dados ficam.

**Remover pelo Docker Desktop:** ao apagar o projeto pelo Docker Desktop, **não marque os volumes** se
quiser manter a instalação. Os dados ficam em `<projeto>_postgres-data` e demais volumes; `./setup.sh`
(ou `docker compose -p <projeto> up -d`) recria os containers com esses dados.

## Solução de problemas

### A janela do `setup.cmd` fecha sozinha

Com duplo clique (sem argumentos), o setup espera Enter no fim. `SETUP_PAUSE=1` força a espera;
`SETUP_NO_PAUSE=1` a desliga. A pausa não acontece com `--non-interactive` nem com argumentos.
Limite: o setup não distingue duplo clique de um terminal sem argumentos (no terminal, sobra só um Enter).

### Docker não responde ("daemon não respondeu")

- Windows: abra o Docker Desktop e espere o engine ficar "Running".
- Linux: `sudo systemctl start docker` (somente para iniciar o serviço; o setup não usa sudo) e
  confirme `docker info`.

O setup falha de propósito nesse caso: não decide sobre segredos sem consultar o Docker.

### Porta ocupada

```powershell
Get-NetTCPConnection -LocalPort 3001,8081 -ErrorAction SilentlyContinue
```

```bash
ss -ltnp | grep -E ':(3001|8081)\b'
```

Pare o processo que usa a porta ou troque `FRONTEND_HOST_PORT` / `BACKEND_HOST_PORT` no `.env`
da raiz e rode `--edit`.

### Migrations falharam

```powershell
docker compose logs backend
```

Em banco local descartável, `docker compose down -v` e depois `docker compose up --build -d`
recriam tudo. Não faça isso com dados.

### Senha visível ao digitar

Com terminal interativo, a senha fica oculta: o `setup.js` não ecoa a digitação, e o `setup.sh` em modo
container roda com `-it` quando há TTY. Sem TTY (pipe, `docker run -i` sem `-t`, CI), a senha digitada
aparece na tela e o setup avisa antes do primeiro prompt. Para evitar isso, rode num terminal ou use as
variáveis `SETUP_ADMIN_*` com `--non-interactive`.

### Erro "o projeto Docker ... já tem containers criados a partir de outro diretório"

O nome do projeto (padrão `pratichat`) já está em uso por containers criados de outra pasta. O setup
recusa para não mexer na outra instalação. Opções: rode a partir da pasta original; ou use outro nome
(`COMPOSE_PROJECT_NAME`, abaixo); ou `--force-project` (pede confirmação `s/N`; sem terminal, a flag basta).

### Build do frontend lento ou com avisos

O projeto usa dependências antigas e pode emitir avisos de depreciação. Avisos de lint não
impedem o build. Aguarde a conclusão antes de acessar a aplicação.

### `docker compose up` falha com "rode ./setup.sh"

O Compose exige as variáveis do `.env` da raiz, geradas pelo setup. Rode o setup antes.

### O setup recusou a configuração de banco externo sem confirmação

Banco externo exige modo interativo, porque migrations alteram o schema. Rode sem
`--non-interactive`, ou use `--skip-up` para só gravar os arquivos.

## Segurança

- Nunca publique `.env` (raiz, backend e frontend) nem os backups `.env.bak-*`: ambos estão no
  `.gitignore`.
- Troque a senha padrão `123456` (administrador de seed) no primeiro acesso.
- Não exponha a porta do WAHA (3000) nem do Postgres/Redis à internet. Eles não são publicados
  pelo compose.
- O banco não tem SSL configurado. Ver [Banco externo](#banco-externo).
- Segredos legados públicos do compose antigo: rotacione (`--edit`) assim que possível.

## Licença

O backend declara licença **MIT** em `backend/package.json`. O frontend não declara licença
(`private: true`). Não há arquivo `LICENSE` no repositório. Confirme a situação legal com o
titular do projeto antes de redistribuir ou operar em produção.

## Status

O PratiChat está em desenvolvimento ativo. Interfaces, integrações e regras de negócio podem
mudar entre versões.
