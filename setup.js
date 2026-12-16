#!/usr/bin/env node
'use strict';

// Primeira instrução executável: versão do Node antes de qualquer outra coisa. Este arquivo não usa
// sintaxe além do ES2019 (sem ?. nem ??, sem class fields), então também é parseado em Node 12+.
if (Number(process.versions.node.split('.')[0]) < 18) {
  process.stderr.write(`ERRO: Node ${process.versions.node} é antigo; o setup precisa de Node >= 18.\n`);
  process.exit(1);
}

/*
 * setup.js — configuração e subida do PratiChat com Docker.
 *
 * Node puro, sem dependências npm (readline, fs, crypto, child_process, net, http).
 * Lógica única: setup.sh e setup.cmd só detectam o SO e chamam este arquivo.
 *
 * Uso: node setup.js [--edit] [--non-interactive] [--skip-up] [--create-admin] [--rename-company] [--force-project] [--help]
 * Projeto Docker: COMPOSE_PROJECT_NAME (padrão pratichat). Todo comando compose usa -p <projeto>.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const net = require('net');
const http = require('http');
const readline = require('readline');
const { spawnSync } = require('child_process');

const ROOT = __dirname;
const FILES = {
  backend: path.join(ROOT, 'backend', '.env'),
  frontend: path.join(ROOT, 'frontend', '.env'),
  root: path.join(ROOT, '.env'),
};
const DEFAULT_PROJECT = 'pratichat';
// Vazio ou só espaços não conta: cai no padrão. Validação (SetupError) fica em validateProjectName (main).
const projectFromEnv = (raw) => {
  const t = raw === undefined || raw === null ? '' : String(raw).trim();
  return t === '' ? DEFAULT_PROJECT : t;
};
const PROJECT_NAME = projectFromEnv(process.env.COMPOSE_PROJECT_NAME);
const IN_CONTAINER = process.env.SETUP_IN_CONTAINER === '1';
// Diretório do repo. O label working_dir dos containers é este caminho, tanto na execução nativa quanto no
// modo container (setup.sh monta o repo no mesmo caminho do host). Por isso HOST_DIR é só o ROOT.
const HOST_DIR = ROOT;
// Instalações criadas pelo modo container antigo (repo montado em /app): label working_dir = /app.
const LEGACY_CONTAINER_DIR = '/app';
const LEGACY_VOLUME = `${PROJECT_NAME}_postgres-data`;
// Credenciais do compose antigo (públicas, estavam no git). Reaproveitadas só com volume existente
// ou por escolha explícita (B3).
const LEGACY_DB = { DB_USER: 'user', DB_PASS: 'senha', DB_NAME: 'db_name' };
const LEGACY_DB_KEYS = Object.keys(LEGACY_DB);
// Segredos do compose antigo: mesmos valores públicos.
const LEGACY_COMPOSE = {
  JWT_SECRET: 'local-jwt-secret-change-me',
  JWT_REFRESH_SECRET: 'local-jwt-refresh-secret-change-me',
  REDIS_PASSWORD: '123456',
  WAHA_API_KEY: 'local-waha-api-key-change-me',
  WAHA_WEBHOOK_SECRET: 'local-waha-webhook-change-me',
  WAHA_DASHBOARD_PASSWORD: 'local-waha-dashboard-change-me',
};
const SECURITY_KEYS = Object.keys(LEGACY_COMPOSE);
// Chaves derivadas que versões anteriores gravavam na raiz sem prefixo: removidas na regravação.
const LEGACY_ROOT_KEYS = ['DB_USER', 'DB_PASS', 'DB_NAME', 'REDIS_PASSWORD', 'WAHA_API_KEY',
  'WAHA_DASHBOARD_USERNAME', 'WAHA_DASHBOARD_PASSWORD'];
// Comentário gravado acima de chaves novas (ex.: aceite de segredos legados).
const KEY_COMMENTS = {
  LEGACY_SECRETS_ACCEPTED: '# Aceite explícito: segredos públicos legados mantidos. Rotacione com ./setup.sh --edit.',
};

// Remove linhas KEY= de uma lista de chaves (preserva o resto).
function stripEnvKeys(text, keys) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/).filter((line) => {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    return !(m && keys.includes(m[1]));
  });
  return lines.join(eol);
}
const MIN_NODE_MAJOR = 18;
const MIN_COMPOSE = [2, 20, 0];
const WAIT_BACKEND_SECONDS = 420;
const WINDOWS_DOCKER_BIN = 'C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe';

class SetupError extends Error {}

/* ------------------------------------------------------------------ utils */

const out = (...a) => process.stdout.write(a.join(' ') + '\n');
const err = (...a) => process.stderr.write(a.join(' ') + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const randHex = (bytes) => crypto.randomBytes(bytes).toString('hex');
const randB64 = (bytes) => crypto.randomBytes(bytes).toString('base64');

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function backupName(file) {
  return `${file}.bak-${stamp()}`;
}

/* ------------------------------------------------------------ .env parsing */

// Lê KEY=VALUE. Comentários e linhas desconhecidas não são tocados.
function parseEnvMap(text) {
  const map = {};
  if (!text) return map;
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(line);
    if (m) map[m[1]] = unquote(m[2].trim());
  }
  return map;
}

// Como o Compose: sem aspas, " #" (espaço + #) inicia comentário; aspas preservam o conteúdo.
function unquote(v) {
  if (v.length >= 2) {
    const q = v[0];
    if ((q === '"' || q === "'") && v[v.length - 1] === q) {
      const inner = v.slice(1, -1);
      return q === '"' ? inner.replace(/\\"/g, '"').replace(/\\\\/g, '\\') : inner;
    }
  }
  return v.replace(/\s+#.*$/, '').trim();
}

// Valor seguro para env_file do Compose e para dotenv: sem $, #, aspas ou quebra de linha.
function encodeValue(value) {
  const s = value === undefined || value === null ? '' : String(value);
  if (s === '') return '';
  if (/^[A-Za-z0-9_\-.:/@+=,%]+$/.test(s)) return s;
  if (s.includes("'") || /[\r\n]/.test(s)) {
    throw new SetupError('valor não pode conter aspas simples nem quebra de linha');
  }
  return `'${s}'`;
}

// Atualiza/acrescenta chaves preservando o restante do texto (comentários, chaves extras, ordem).
function setEnvValues(text, updates, comments = {}) {
  const original = text || '';
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  const hasTrail = original.endsWith('\n');
  const body = hasTrail ? original.replace(/\r?\n$/, '') : original;
  const lines = body === '' ? [] : body.split(/\r?\n/);
  const done = new Set();
  const outLines = lines.map((line) => {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (m && Object.prototype.hasOwnProperty.call(updates, m[1])) {
      done.add(m[1]);
      return `${m[1]}=${encodeValue(updates[m[1]])}`;
    }
    return line;
  });
  const extra = Object.keys(updates).filter((k) => !done.has(k));
  let result = outLines.join(eol);
  if (extra.length) {
    result += (result ? eol + eol : '') + '# Adicionado pelo setup.js' + eol;
    result += extra.map((k) => (comments[k] ? comments[k] + eol : '') + `${k}=${encodeValue(updates[k])}`).join(eol);
  }
  if (hasTrail || extra.length) result += eol;
  return result;
}

/* -------------------------------------------------------------- validação */

function validate(spec, raw) {
  const v = String(raw).trim();
  switch (spec.kind) {
    case 'url': {
      let u;
      try { u = new URL(v); } catch (e) { return { error: 'URL inválida. Exemplo: http://localhost:8081' }; }
      if (!/^https?:$/.test(u.protocol)) return { error: 'comece com http:// ou https://' };
      return { value: v.replace(/\/+$/, '') };
    }
    case 'port': {
      if (!/^\d+$/.test(v) || Number(v) < 1 || Number(v) > 65535) return { error: 'porta: número entre 1 e 65535' };
      return { value: String(Number(v)) };
    }
    case 'int': {
      const n = Number(v);
      if (!/^\d+$/.test(v) || n < spec.min || n > spec.max) return { error: `número inteiro entre ${spec.min} e ${spec.max}` };
      return { value: String(n) };
    }
    case 'host': {
      if (!/^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(v)) return { error: 'informe só o host ou IP, sem http:// nem porta' };
      return { value: v };
    }
    case 'name': {
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(v)) return { error: 'use letras, números e _ (começando por letra ou _)' };
      return { value: v };
    }
    case 'email': {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return { error: 'e-mail inválido. Exemplo: seu@dominio.com.br' };
      return { value: v };
    }
    case 'choice': {
      if (spec.choices.includes(v)) return { value: v };
      const idx = Number(v);
      if (Number.isInteger(idx) && idx >= 1 && idx <= spec.choices.length) return { value: spec.choices[idx - 1] };
      return { error: `escolha ${spec.choices.map((c, i) => `${i + 1} (${c})`).join(' ou ')}` };
    }
    case 'text':
    default: {
      if (/[\r\n]/.test(v)) return { error: 'não use quebra de linha' };
      if (v.includes("'")) return { error: "não use aspas simples (')" };
      return { value: v };
    }
  }
}

/* ------------------------------------------------------- catálogo de variáveis */

const genHex = (bytes) => () => randHex(bytes);
const genB64 = (bytes) => () => randB64(bytes);
const onlyEmbedded = (value) => (ctx) => (ctx.mode === 'embedded' ? value : undefined);
const legacyOr = (legacyValue, newValue) => (ctx) => {
  if (ctx.mode !== 'embedded') return undefined;
  return ctx.legacy ? legacyValue : newValue;
};
const derivedFromBackend = (key) => (ctx) => ctx.values.backend[key];

// Ordem importa: decisões (DB_MODE, URLs) vêm antes das derivadas.
// auto: valor fixo ou fn(ctx). gen: fn(ctx) de segredo aleatório. Sem auto/gen => pergunta ao usuário.
// always: valor recalculado em toda execução (fixo por design ou derivado).
const VARS = [
  // ---- backend: aplicação
  { file: 'backend', key: 'NODE_ENV', group: 'Aplicação', auto: 'production', always: true, editable: false,
    desc: 'Modo do Node. Fixado em production (corrige .env antigo com valor vazio).' },
  { file: 'backend', key: 'PORT', group: 'Aplicação', auto: '8081', always: true, editable: false,
    desc: 'Porta interna do backend no container (fixa em 8081; a publicada é BACKEND_HOST_PORT).' },
  { file: 'backend', key: 'BACKEND_URL', group: 'Endereços públicos', kind: 'url', required: true,
    def: 'http://localhost:8081', label: 'URL pública do backend',
    desc: 'Endereço que o navegador usa para falar com a API. Os links de mídia são montados a partir dele.',
    example: 'https://api.seudominio.com.br  ou  http://localhost:8081',
    impact: 'Muda a base de TODOS os links de mídia, inclusive os já salvos (os links são montados na leitura). Reinicie o backend.' },
  { file: 'backend', key: 'FRONTEND_URL', group: 'Endereços públicos', kind: 'url', required: true,
    def: 'http://localhost:3001', label: 'URL pública do frontend',
    desc: 'Origem do frontend. Usada no CORS, no Socket.IO e nos links de e-mail e financeiro.',
    example: 'https://app.seudominio.com.br  ou  http://localhost:3001',
    impact: 'Se estiver errada, o navegador é bloqueado pelo CORS e o Socket.IO não conecta (tempo real para de funcionar). Reinicie o backend.' },

  // ---- backend: banco
  { file: 'backend', key: 'DB_MODE', group: 'Banco de dados', kind: 'choice', choices: ['embedded', 'external'],
    required: true, def: 'embedded', label: 'Banco de dados',
    auto: (ctx) => (ctx.legacy ? 'embedded' : undefined),
    desc: 'embedded = PostgreSQL 14 em container (volume postgres-data). external = um PostgreSQL que você já tem. Digite 1, 2 ou o nome.',
    example: '1 (embedded, padrão)',
    impact: 'Os dados NÃO são migrados entre os bancos. O volume embutido é mantido (não é apagado), mas o sistema passa a usar o outro banco, com outro conjunto de dados. O postgres embutido é parado (docker compose stop postgres); o volume fica.' },
  { file: 'backend', key: 'DB_DIALECT', group: 'Banco de dados', auto: 'postgres', always: true, editable: false,
    desc: 'Dialeto do Sequelize (fixo em postgres).' },
  { file: 'backend', key: 'DB_HOST', group: 'Banco de dados', kind: 'host', required: true,
    def: 'host.docker.internal', label: 'Host do banco externo', auto: onlyEmbedded('localhost'),
    desc: 'Endereço do PostgreSQL visto de DENTRO do container. localhost aponta para o próprio container: para um banco na máquina host use host.docker.internal (o compose adiciona esse nome ao backend via extra_hosts); ou use IP/DNS da sua rede.',
    example: 'host.docker.internal  ou  db.seuservidor.com.br',
    impact: 'Troca o servidor de banco usado pelo backend.' },
  { file: 'backend', key: 'DB_PORT', group: 'Banco de dados', kind: 'port', required: true,
    def: '5432', label: 'Porta do banco externo', auto: onlyEmbedded('5432'),
    desc: 'Porta do PostgreSQL.', example: '5432',
    impact: 'Troca a porta do banco usado pelo backend.' },
  { file: 'backend', key: 'DB_NAME', group: 'Banco de dados', kind: 'name', required: true,
    def: 'pratichat', label: 'Nome do banco externo', auto: legacyOr(LEGACY_DB.DB_NAME, 'pratichat'),
    desc: 'Banco da aplicação. Precisa existir (as migrations criam tabelas, não o banco).', example: 'pratichat',
    impact: 'Com volume embutido existente, renomear aqui NÃO renomeia o banco: o backend deixa de achar os dados. Para mudar de verdade, renomeie dentro do Postgres (ALTER DATABASE) ou recrie o volume (APAGA os dados).' },
  { file: 'backend', key: 'DB_USER', group: 'Banco de dados', kind: 'name', required: true,
    def: 'pratichat', label: 'Usuário do banco externo', auto: legacyOr(LEGACY_DB.DB_USER, 'pratichat'),
    desc: 'Usuário com permissão de criar/alterar tabelas (migrations) e ler/gravar dados.', example: 'pratichat',
    impact: 'O Postgres só aplica usuário e senha na CRIAÇÃO do volume. Com volume embutido existente, alterar aqui faz o backend perder acesso ao banco. Para mudar de verdade é preciso alterar dentro do banco (ALTER ROLE) ou recriar o volume (APAGA os dados).' },
  { file: 'backend', key: 'DB_PASS', group: 'Banco de dados', kind: 'text', required: true, secret: true,
    label: 'Senha do banco externo', auto: legacyOr(LEGACY_DB.DB_PASS, undefined),
    gen: (ctx) => (ctx.mode === 'embedded' && !ctx.legacy ? randHex(24) : undefined),
    desc: 'Senha do usuário acima. No modo externo você informa; no embutido é gerada.', example: '(sua senha, sem aspas simples)',
    impact: 'Mesmo aviso de DB_USER: com volume embutido existente, a senha só muda dentro do banco (ALTER ROLE) ou recriando o volume (APAGA os dados).' },
  // Aceite de segredos legados (passivo: nunca perguntado; gravado só quando o usuário escolhe manter (a)).
  { file: 'backend', key: 'LEGACY_SECRETS_ACCEPTED', group: 'Segredos legados', passive: true, editable: false,
    desc: 'true = o usuário aceitou manter segredos públicos legados. Rotacione com ./setup.sh --edit.' },
  { file: 'backend', key: 'DB_DEBUG', group: 'Banco de dados', auto: 'false', editable: false,
    desc: 'Loga SQL no console quando true.' },

  // ---- backend: segredos da aplicação
  { file: 'backend', key: 'JWT_SECRET', group: 'Segredos da aplicação', secret: true, gen: genB64(32),
    desc: 'Assina os tokens de acesso.',
    impact: 'Todos os usuários são deslogados (tokens antigos ficam inválidos). Reinicie o backend.' },
  { file: 'backend', key: 'JWT_REFRESH_SECRET', group: 'Segredos da aplicação', secret: true, gen: genB64(32),
    desc: 'Assina os refresh tokens.',
    impact: 'Todos os usuários são deslogados (refresh tokens antigos ficam inválidos). Reinicie o backend.' },

  // ---- backend: Redis
  { file: 'backend', key: 'REDIS_PASSWORD', group: 'Redis', secret: true, gen: genHex(24),
    desc: 'Senha do Redis. O compose usa esta variável para proteger o Redis e montar a URI interna.',
    impact: 'Backend e Redis precisam reiniciar juntos. Se o volume redis-data for recriado, jobs da fila (Bull) podem ser perdidos.' },
  { file: 'backend', key: 'REDIS_URI', group: 'Redis', secret: true,
    auto: (ctx) => (ctx.values.backend.REDIS_PASSWORD ? `redis://:${ctx.values.backend.REDIS_PASSWORD}@127.0.0.1:6379` : undefined),
    desc: 'URI usada só se o backend roda FORA do Docker. Dentro do compose ela é montada a partir de REDIS_PASSWORD (host redis).',
    impact: 'Usada só se você roda o backend fora do Docker.' },
  { file: 'backend', key: 'REDIS_OPT_LIMITER_MAX', group: 'Redis', auto: '1', editable: false,
    desc: 'Limite do limiter das filas.' },
  { file: 'backend', key: 'REDIS_OPT_LIMITER_DURATION', group: 'Redis', auto: '3000', editable: false,
    desc: 'Janela do limiter das filas (ms).' },

  // ---- backend: WAHA
  { file: 'backend', key: 'WAHA_URL', group: 'WAHA', auto: 'http://localhost:3000', editable: false,
    desc: 'URL do WAHA vista pelo backend fora do compose. Dentro do compose é http://waha:3000.' },
  { file: 'backend', key: 'WAHA_API_KEY', group: 'WAHA', secret: true, gen: genHex(16),
    desc: 'Chave que o backend envia ao WAHA (X-Api-Key). O WAHA recebe a mesma chave pelo compose (derivada).',
    impact: 'Backend e WAHA precisam ser reiniciados juntos (chave compartilhada).' },
  { file: 'backend', key: 'WAHA_WEBHOOK_URL', group: 'WAHA', auto: 'http://localhost:8081/webhooks/waha', editable: false,
    desc: 'URL de callback registrada no WAHA. Dentro do compose é http://backend:8081/webhooks/waha.' },
  { file: 'backend', key: 'WAHA_WEBHOOK_SECRET', group: 'WAHA', secret: true, gen: genHex(16),
    desc: 'Segredo enviado no header X-WAHA-Webhook-Secret. O backend rejeita webhook com valor diferente.',
    impact: 'Sessões WhatsApp já existentes mantêm no WAHA o segredo antigo (ele é gravado na config da sessão quando ela é criada). Os webhooks passam a ser rejeitados (401 Invalid webhook secret) até a conexão ser excluída e criada de novo no sistema (a exclusão chama deleteWahaSession).' },
  { file: 'backend', key: 'WAHA_REQUEST_TIMEOUT_MS', group: 'WAHA', auto: '30000', editable: false,
    desc: 'Timeout das chamadas ao WAHA (ms).' },
  { file: 'backend', key: 'WAHA_DASHBOARD_USERNAME', group: 'WAHA', auto: 'admin', editable: false,
    desc: 'Usuário do painel do WAHA.' },
  { file: 'backend', key: 'WAHA_DASHBOARD_PASSWORD', group: 'WAHA', secret: true, gen: genHex(12),
    desc: 'Senha do painel do WAHA (acessível só dentro da rede do compose).',
    impact: 'Só o login do painel do WAHA. Reinicie o WAHA.' },

  // ---- backend: mídia
  { file: 'backend', key: 'FFMPEG_PATH', group: 'Mídia', auto: 'ffmpeg', editable: false,
    desc: 'Binário do ffmpeg (já instalado na imagem do backend).' },

  // ---- backend: opcionais (grupos com pergunta s/N)
  { file: 'backend', key: 'MAIL_HOST', group: 'E-mail (SMTP)', gate: 'mail', kind: 'host', required: true,
    def: 'smtp.gmail.com', label: 'Servidor SMTP', desc: 'Servidor de envio de e-mail.', example: 'smtp.gmail.com',
    impact: 'Recuperação de senha por e-mail. Reinicie o backend.' },
  { file: 'backend', key: 'MAIL_PORT', group: 'E-mail (SMTP)', gate: 'mail', kind: 'port', required: true,
    def: '465', label: 'Porta SMTP', desc: 'Porta do servidor SMTP (465 = SSL).', example: '465',
    impact: 'Recuperação de senha por e-mail. Reinicie o backend.' },
  { file: 'backend', key: 'MAIL_USER', group: 'E-mail (SMTP)', gate: 'mail', kind: 'text', required: true,
    label: 'Usuário SMTP', desc: 'Login do servidor SMTP.', example: 'seu@gmail.com',
    impact: 'Recuperação de senha por e-mail. Reinicie o backend.' },
  { file: 'backend', key: 'MAIL_PASS', group: 'E-mail (SMTP)', gate: 'mail', kind: 'text', required: true, secret: true,
    label: 'Senha SMTP', desc: 'Senha ou app password do SMTP.', example: '(sua senha, sem aspas simples)',
    impact: 'Recuperação de senha por e-mail. Reinicie o backend.' },
  { file: 'backend', key: 'MAIL_FROM', group: 'E-mail (SMTP)', gate: 'mail', kind: 'email', required: true,
    label: 'Remetente', desc: 'Endereço que aparece como remetente.', example: 'no-reply@seudominio.com.br',
    impact: 'Recuperação de senha por e-mail. Reinicie o backend.' },
  { file: 'backend', key: 'GERENCIANET_CLIENT_ID', group: 'Gerencianet (Pix)', gate: 'gerencianet', kind: 'text', required: true,
    label: 'Client ID Gerencianet', desc: 'Credencial da API Gerencianet.', example: 'Client_Id_...',
    impact: 'Cobranças e assinaturas Pix. Reinicie o backend.' },
  { file: 'backend', key: 'GERENCIANET_CLIENT_SECRET', group: 'Gerencianet (Pix)', gate: 'gerencianet', kind: 'text', required: true, secret: true,
    label: 'Client Secret Gerencianet', desc: 'Segredo da API Gerencianet.', example: '(seu segredo, sem aspas simples)',
    impact: 'Cobranças e assinaturas Pix. Reinicie o backend.' },
  { file: 'backend', key: 'GERENCIANET_PIX_CERT', group: 'Gerencianet (Pix)', gate: 'gerencianet', kind: 'name', required: true,
    label: 'Certificado Pix (nome)', desc: 'Nome do arquivo .p12 em backend/certs, SEM a extensão .p12.', example: 'producao',
    impact: 'Cobranças Pix. O arquivo precisa existir em backend/certs. Reinicie o backend.' },
  { file: 'backend', key: 'GERENCIANET_PIX_KEY', group: 'Gerencianet (Pix)', gate: 'gerencianet', kind: 'text', required: true, secret: true,
    label: 'Chave Pix', desc: 'Chave Pix cadastrada na conta Gerencianet.', example: 'minha-chave@pix.com.br',
    impact: 'Chave usada nas cobranças Pix. Reinicie o backend.' },

  // ---- frontend
  { file: 'frontend', key: 'VITE_BACKEND_URL', group: 'Frontend', kind: 'url', required: true,
    auto: (ctx) => ctx.values.backend.BACKEND_URL,
    desc: 'URL da API embutida no bundle do frontend. Por padrão é a mesma URL pública do backend.',
    impact: 'Valor é embutido no bundle: exige rebuild do frontend (docker compose up -d --build frontend).' },
  { file: 'frontend', key: 'VITE_HOURS_CLOSE_TICKETS_AUTO', group: 'Frontend', kind: 'int', min: 1, max: 720, required: true,
    auto: '24', label: 'Horas para fechar ticket automaticamente',
    desc: 'Prazo em horas. Hoje nenhuma tela consome este valor: fica em 24 e não é perguntado.',
    impact: 'Hoje sem efeito no comportamento (nada consome o valor). Quando for usado, exige rebuild do frontend.' },
  { file: 'frontend', key: 'PORT', group: 'Frontend', auto: '3001', editable: false,
    desc: 'Porta interna do servidor estático do frontend.' },

  // ---- root (derivado; gitignore; perm 600). Compose lê daqui para interpolar portas, perfil e
  // as credenciais que injeta em postgres/redis/waha (sem passar backend/.env inteiro a eles).
  { file: 'root', key: 'COMPOSE_PROFILES', group: 'Compose (derivado)', always: true, editable: false,
    auto: (ctx) => (ctx.mode === 'external' ? '' : 'embedded-db'),
    desc: 'Perfis do compose. embedded-db sobe o PostgreSQL. Derivado de DB_MODE.' },
  { file: 'root', key: 'COMPOSE_DB_HOST', group: 'Compose (derivado)', always: true, editable: false,
    auto: (ctx) => (ctx.mode === 'external' ? ctx.values.backend.DB_HOST : 'postgres'),
    desc: 'Host do banco visto pelo backend dentro do compose (derivado de DB_MODE/DB_HOST).' },
  { file: 'root', key: 'COMPOSE_DB_PORT', group: 'Compose (derivado)', always: true, editable: false,
    auto: (ctx) => (ctx.mode === 'external' ? ctx.values.backend.DB_PORT : '5432'),
    desc: 'Porta do banco visto pelo backend dentro do compose (derivado de DB_MODE/DB_PORT).' },
  { file: 'root', key: 'BACKEND_HOST_PORT', group: 'Compose (derivado)', kind: 'port', required: true,
    label: 'Porta publicada do backend',
    auto: (ctx) => {
      try { const p = new URL(ctx.values.backend.BACKEND_URL).port; if (p) return p; } catch (e) { /* sem URL */ }
      return '8081';
    },
    desc: 'Porta do backend no host.',
    impact: 'Muda a porta do backend no host. BACKEND_URL e VITE_BACKEND_URL precisam apontar para a nova porta; o frontend precisa de rebuild.' },
  { file: 'root', key: 'FRONTEND_HOST_PORT', group: 'Compose (derivado)', kind: 'port', required: true,
    auto: '3001', label: 'Porta publicada do frontend',
    desc: 'Porta do frontend no host.',
    impact: 'Muda a porta do frontend no host. FRONTEND_URL precisa bater com a nova porta (CORS).' },
  { file: 'root', key: 'COMPOSE_DB_USER', group: 'Compose (derivado: postgres)', always: true, editable: false,
    auto: derivedFromBackend('DB_USER'), desc: 'Credencial injetada no postgres (copiada de backend/.env).' },
  { file: 'root', key: 'COMPOSE_DB_PASS', group: 'Compose (derivado: postgres)', always: true, editable: false, secret: true,
    auto: derivedFromBackend('DB_PASS'), desc: 'Senha injetada no postgres (copiada de backend/.env).' },
  { file: 'root', key: 'COMPOSE_DB_NAME', group: 'Compose (derivado: postgres)', always: true, editable: false,
    auto: derivedFromBackend('DB_NAME'), desc: 'Banco injetado no postgres (copiado de backend/.env).' },
  { file: 'root', key: 'COMPOSE_REDIS_PASSWORD', group: 'Compose (derivado: redis/backend)', always: true, editable: false, secret: true,
    auto: derivedFromBackend('REDIS_PASSWORD'), desc: 'Senha do Redis injetada no redis e na URI do backend (copiada de backend/.env).' },
  { file: 'root', key: 'COMPOSE_WAHA_API_KEY', group: 'Compose (derivado: waha)', always: true, editable: false, secret: true,
    auto: derivedFromBackend('WAHA_API_KEY'), desc: 'Chave da API do WAHA (copiada de backend/.env).' },
  { file: 'root', key: 'COMPOSE_WAHA_DASHBOARD_USERNAME', group: 'Compose (derivado: waha)', always: true, editable: false,
    auto: derivedFromBackend('WAHA_DASHBOARD_USERNAME'), desc: 'Usuário do painel do WAHA (copiado de backend/.env).' },
  { file: 'root', key: 'COMPOSE_WAHA_DASHBOARD_PASSWORD', group: 'Compose (derivado: waha)', always: true, editable: false, secret: true,
    auto: derivedFromBackend('WAHA_DASHBOARD_PASSWORD'), desc: 'Senha do painel do WAHA (copiada de backend/.env).' },
];

const GATES = {
  mail: 'Deseja configurar envio de e-mail (SMTP)? Usado na recuperação de senha. (s/N)',
  gerencianet: 'Deseja configurar a Gerencianet (cobranças Pix)? (s/N)',
};

// Valores públicos conhecidos (compose antigo, .env.example). Nunca podem ser gerados como segredo.
const PUBLIC_VALUES = [
  'local-jwt-secret-change-me', 'local-jwt-refresh-secret-change-me', '123456', 'senha',
  'local-waha-api-key-change-me', 'local-waha-webhook-change-me', 'local-waha-dashboard-change-me',
  'change-me', 'mysecret', 'myanothersecret', 'kZaOTd+YZpjRUyyuQUpigJaEMk4vcW4YOymKPZX0Ts8=',
  'dBSXqFg9TaNUEDXVp6fhMTRLBysP+j2DSqf7+raxD3A=',
];

const specsOf = (file) => VARS.filter((v) => v.file === file);
const specFor = (file, key) => VARS.find((v) => v.file === file && v.key === key);

/* ------------------------------------------- segredos públicos / legado (B3) */

// Diagnóstico: quais segredos do backend são públicos, quais faltam numa instalação legada.
function inspectSecurity(be, legacyVolume) {
  const insecure = SECURITY_KEYS.filter((k) => be[k] !== undefined && PUBLIC_VALUES.includes(be[k]));
  // No modo externo as credenciais são do usuário (não legadas): não entram no diagnóstico.
  const dbPublic = be.DB_MODE === 'external' ? [] : LEGACY_DB_KEYS.filter((k) => be[k] !== undefined && be[k] === LEGACY_DB[k]);
  const missing = SECURITY_KEYS.filter((k) => be[k] === undefined);
  const needsDecision = insecure.length > 0 || dbPublic.length > 0 || (legacyVolume && missing.length > 0);
  return { insecure, dbPublic, missing, needsDecision };
}

// policy 'keep' (a): preenche o que falta com os valores legados do compose antigo; mantém o que existe.
// policy 'rotate' (b): remove os segredos públicos para serem regerados. Banco com volume não é rotacionado.
function applySecurityPolicy(values, { legacyVolume, policy }) {
  const be = values.backend;
  const sec = inspectSecurity(be, legacyVolume);
  if (policy === 'keep') {
    if (legacyVolume) {
      for (const k of SECURITY_KEYS) if (be[k] === undefined) be[k] = LEGACY_COMPOSE[k];
      if (be.DB_MODE !== 'external') {
        for (const k of LEGACY_DB_KEYS) if (be[k] === undefined) be[k] = LEGACY_DB[k];
      }
    }
  } else {
    for (const k of sec.insecure) delete be[k];
    if (sec.insecure.includes('REDIS_PASSWORD')) delete be.REDIS_URI;
    if (!legacyVolume) for (const k of sec.dbPublic) delete be[k];
  }
  return sec;
}

function printSecurityImpact(sec, legacyVolume) {
  out('\n*** SEGREDOS PÚBLICOS / INSTALAÇÃO LEGADA DETECTADOS ***');
  if (sec.insecure.length) out(`Segredos com valor público (qualquer um que leu o repositório conhece): ${sec.insecure.join(', ')}`);
  if (sec.dbPublic.length) out(`Credenciais de banco públicas: ${sec.dbPublic.join(', ')}`);
  if (legacyVolume && sec.missing.length) out(`Volume ${LEGACY_VOLUME} existe e faltam segredos em backend/.env: ${sec.missing.join(', ')}`);
  out('Impacto da ROTAÇÃO (b):');
  out('  - JWT novo: todos os usuários são deslogados.');
  out('  - REDIS_PASSWORD novo: backend e Redis reiniciam; jobs de fila podem ser perdidos se o volume for recriado.');
  out('  - WAHA_API_KEY / WAHA_WEBHOOK_SECRET novos: sessões WhatsApp existentes mantêm o segredo antigo no WAHA;');
  out('    os webhooks dão 401 até excluir e recriar cada conexão no sistema.');
  if (legacyVolume) out('  - Banco: NÃO é rotacionado com volume existente (usuário/senha/banco só valem na criação do volume).');
  out('Impacto de MANTER (a): os segredos continuam públicos e inseguros. Recomendado rotacionar depois com ./setup.sh --edit.');
}

// Padrão: com volume legado do embutido, manter (há sessão WhatsApp a preservar); sem volume, rotacionar.
function defaultSecurityPolicy(legacyVolume) {
  return legacyVolume ? 'keep' : 'rotate';
}

async function decideSecurityPolicy(io, sec, legacyVolume) {
  printSecurityImpact(sec, legacyVolume);
  const def = defaultSecurityPolicy(legacyVolume);
  if (!io) {
    if (def === 'keep') {
      out('Modo não interativo com volume legado: mantendo os valores legados (a). Rotacione depois com ./setup.sh --edit.');
    } else {
      out('Modo não interativo sem volume legado: rotacionando os segredos públicos automaticamente (b).');
    }
    return def;
  }
  const label = def === 'keep'
    ? '(a) manter valores legados [padrão]  (b) rotacionar agora'
    : '(a) manter valores legados  (b) rotacionar agora [padrão]';
  const ans = (await io.readLine(`Escolha: ${label}: `)).trim().toLowerCase();
  const pick = ans === '' ? def : (ans === 'a' ? 'keep' : (ans === 'b' ? 'rotate' : def));
  if (pick === 'keep') { out('Mantendo valores legados (a).'); return 'keep'; }
  if (!(await io.yesNo('Confirmar ROTAÇÃO agora? Os efeitos acima passam a valer. (s/N)'))) {
    out('Rotação cancelada: mantendo valores legados (a).');
    return 'keep';
  }
  return 'rotate';
}

/* ---------------------------------------------------------- resolução */

// Valor automático: auto (fixo ou fn) e, se não houver, gen (segredo). undefined => precisa de entrada.
function autoOf(spec, ctx) {
  if (spec.auto !== undefined) {
    const v = typeof spec.auto === 'function' ? spec.auto(ctx) : spec.auto;
    if (v !== undefined && v !== null) return v;
  }
  if (spec.gen) {
    const g = spec.gen(ctx);
    if (g !== undefined && g !== null) return g;
  }
  return undefined;
}

function groupStatus(values, gate) {
  const members = VARS.filter((v) => v.gate === gate);
  const val = (m) => values[m.file][m.key];
  if (members.some((m) => val(m) !== undefined && val(m) !== '')) return 'configured';
  if (members.every((m) => val(m) === undefined)) return 'undecided';
  return 'declined';
}

// mode: 'collect' (só lista o que falta; não pergunta), 'defaults' (não interativo), 'interactive'.
// Muta `values` ({backend, frontend, root}) e devolve { filled, needs }.
async function resolveValues(values, { legacy = false, mode = 'collect', io = null } = {}) {
  const ctx = { legacy, values, get mode() { return values.backend.DB_MODE; } };
  const filled = [];
  const needs = [];
  const gates = {};

  const setVal = (spec, v, how) => {
    if (values[spec.file][spec.key] !== v) {
      values[spec.file][spec.key] = v;
      filled.push({ file: spec.file, key: spec.key, how });
    }
  };

  for (const spec of VARS) {
    if (spec.passive) continue;
    if (spec.always) {
      const a = autoOf(spec, ctx);
      if (a !== undefined) setVal(spec, String(a), 'derivado');
      else needs.push(spec);
      continue;
    }

    if (spec.gate) {
      if (!(spec.gate in gates)) {
        let st = groupStatus(values, spec.gate);
        if (st === 'undecided') {
          if (mode === 'defaults') {
            st = VARS.some((m) => m.gate === spec.gate && process.env[m.key]) ? 'configured' : 'declined';
          } else if (mode === 'interactive') {
            st = (await io.yesNo(GATES[spec.gate])) ? 'configured' : 'declined';
          }
        }
        gates[spec.gate] = st;
        if (st === 'declined') {
          for (const m of VARS.filter((x) => x.gate === spec.gate)) {
            if (values[m.file][m.key] === undefined) setVal(m, '', 'não configurado');
          }
        }
      }
      if (gates[spec.gate] === 'undecided') { needs.push({ gate: spec.gate }); continue; }
      if (gates[spec.gate] === 'declined') continue;
    }

    const cur = values[spec.file][spec.key];
    const missing = cur === undefined || (cur === '' && spec.required);
    if (!missing) continue;

    const auto = autoOf(spec, ctx);
    if (auto !== undefined) { setVal(spec, String(auto), 'automático'); continue; }

    if (mode === 'collect') { needs.push(spec); continue; }

    const preset = process.env[spec.key];
    const def = preset !== undefined && preset !== '' ? preset : spec.def;

    if (mode === 'defaults') {
      if (def === undefined) {
        if (spec.required) {
          throw new SetupError(`${spec.key} é obrigatória e não tem padrão. Informe ${spec.key} no ambiente ou rode sem --non-interactive.`);
        }
        setVal(spec, '', 'vazio');
        continue;
      }
      const r = validate(spec, def);
      if (r.error) throw new SetupError(`${spec.key}: ${r.error}`);
      setVal(spec, r.value, 'padrão');
      continue;
    }

    const v = await io.askSpec(spec, def);
    setVal(spec, v, 'informado');
  }
  return { filled, needs };
}

/* ----------------------------------------------------------- arquivos */

function readIfExists(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

function loadState(files = FILES) {
  const state = {};
  for (const file of Object.keys(files)) {
    const text = readIfExists(files[file]);
    state[file] = { text, values: parseEnvMap(text || '') };
  }
  return state;
}

function renderNewFile(file, bucket) {
  const head = {
    backend: ['# backend/.env — fonte única de configuração do backend. Gerado pelo setup.js.',
      '# Para alterar com avisos de impacto: ./setup.sh --edit (ou setup.cmd --edit).'],
    frontend: ['# frontend/.env — as variáveis VITE_* são embutidas no build: mudar exige rebuild do frontend.',
      '# Gerado pelo setup.js. Para alterar: ./setup.sh --edit (ou setup.cmd --edit).'],
    root: ['# .env da raiz — DERIVADO (600, no .gitignore). Lido pelo docker compose: portas, perfil,',
      '# host do banco e as credenciais que o compose injeta em postgres/redis/waha. Não edite: use ./setup.sh --edit.',
      '# A fonte é backend/.env (DB_MODE, DB_*, REDIS_PASSWORD, WAHA_*).'],
  }[file];
  const lines = [...head];
  let lastGroup = null;
  for (const spec of specsOf(file)) {
    if (bucket[spec.key] === undefined) continue;
    if (spec.group !== lastGroup) { lines.push('', `# ${spec.group}`); lastGroup = spec.group; }
    if (KEY_COMMENTS[spec.key]) lines.push(KEY_COMMENTS[spec.key]);
    lines.push(`${spec.key}=${encodeValue(bucket[spec.key])}`);
  }
  return lines.join('\n') + '\n';
}

// Dentro do wrapper de container, devolve a posse do arquivo ao usuário do host (best effort).
function chownIfHost(p) {
  const { HOST_UID, HOST_GID } = process.env;
  if (!(IN_CONTAINER && HOST_UID && HOST_GID && process.platform !== 'win32')) return;
  try {
    fs.chownSync(p, Number(HOST_UID), Number(HOST_GID));
  } catch (e) {
    err(`Aviso: não consegui ajustar a posse de ${p} (${e.code || e.message}). Ajuste manualmente se precisar editar.`);
  }
}

// Grava com backup do conteúdo anterior e permissão 600 (Linux/macOS). Retorna true se gravou.
function writeEnvFile(file, oldText, newText) {
  if (newText === oldText) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (oldText !== null) {
    // Dois backups no mesmo segundo não podem sobrescrever o primeiro (ele é o conteúdo original).
    let bak = backupName(file);
    for (let n = 2; fs.existsSync(bak); n++) bak = `${backupName(file)}-${n}`;
    fs.writeFileSync(bak, oldText, { mode: 0o600 });
    if (process.platform !== 'win32') fs.chmodSync(bak, 0o600);
    chownIfHost(bak);
  }
  fs.writeFileSync(file, newText, { mode: 0o600 });
  if (process.platform !== 'win32') fs.chmodSync(file, 0o600);
  chownIfHost(file);
  return true;
}

// Aplica values nos três arquivos. Só toca chaves que mudaram em relação ao arquivo atual.
function applyValues(state, values, files = FILES) {
  const written = [];
  for (const file of Object.keys(files)) {
    const oldText = state[file].text;
    const bucket = values[file];
    const current = parseEnvMap(oldText || '');
    const changed = {};
    for (const spec of specsOf(file)) {
      if (bucket[spec.key] === undefined) continue;
      if (oldText === null || current[spec.key] !== bucket[spec.key]) changed[spec.key] = bucket[spec.key];
    }
    // Raiz: remove chaves derivadas antigas (sem prefixo COMPOSE_), que eram segredos duplicados.
    const base = oldText !== null && file === 'root' ? stripEnvKeys(oldText, LEGACY_ROOT_KEYS) : oldText;
    if (base !== null && base === oldText && Object.keys(changed).length === 0) continue;
    const newText = base === null ? renderNewFile(file, bucket) : setEnvValues(base, changed, KEY_COMMENTS);
    if (writeEnvFile(files[file], oldText, newText)) written.push(path.relative(ROOT, files[file]));
  }
  return written;
}

function describeChanges(state, values) {
  const lines = [];
  for (const file of Object.keys(FILES)) {
    for (const spec of specsOf(file)) {
      const before = state[file].values[spec.key];
      const after = values[file][spec.key];
      if (after !== undefined && before !== after) {
        lines.push(`${file}.${spec.key}: ${shownValue(spec, before)} -> ${shownValue(spec, after)}`);
      }
    }
  }
  return lines;
}

/* ------------------------------------------------------- mascaramento */

function shownValue(spec, value) {
  if (value === undefined) return '(ausente)';
  if (value === '') return '(vazio)';
  if (spec && spec.secret) return '********';
  return value;
}

function printFilled(values, filled) {
  for (const f of filled) {
    const spec = specFor(f.file, f.key);
    out(`  [${f.file}] ${f.key} = ${shownValue(spec, values[f.file][f.key])}   (${f.how})`);
  }
}

/* ------------------------------------------------------------- processos */

// Todo processo filho passa por SPAWN (testes injetam um mock do docker; ver setSpawnForTest).
let SPAWN = spawnSync;
function setSpawnForTest(fn) { SPAWN = fn || spawnSync; }

function run(cmd, args, opts = {}) {
  const r = SPAWN(cmd, args, {
    cwd: ROOT, env: process.env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    // Filhos nunca leem o stdin do setup: as respostas do usuário (ou do pipe) são deste processo.
    stdio: ['ignore', 'pipe', 'pipe'], ...opts,
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', error: r.error };
}

let DOCKER = 'docker';

function resolveDocker() {
  const ok = (bin) => { const r = run(bin, ['--version']); return !r.error && r.status === 0; };
  if (ok('docker')) return 'docker';
  if (process.platform === 'win32' && fs.existsSync(WINDOWS_DOCKER_BIN) && ok(WINDOWS_DOCKER_BIN)) return WINDOWS_DOCKER_BIN;
  return null;
}

// Único ponto que monta argv do compose: sempre com -p <projeto> explícito (nunca cai no name: do compose.yml).
function composeArgs(args) {
  return ['compose', '-p', PROJECT_NAME, ...args];
}
const compose = (args, opts) => run(DOCKER, composeArgs(args), opts);

function parseVersion(s) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(s || '');
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function versionAtLeast(v, min) {
  for (let i = 0; i < 3; i++) {
    if (v[i] !== min[i]) return v[i] > min[i];
  }
  return true;
}

// true/false somente com resposta clara do docker. Qualquer outra falha (daemon parado, binário ausente,
// permissão) lança SetupError: antes, falha virava "sem volume" e disparava rotação silenciosa de segredos.
function volumeExists(name) {
  const r = run(DOCKER, ['volume', 'inspect', name]);
  if (r.status === 0) return true;
  const msg = `${r.stderr}${r.stdout}`.trim();
  if (r.status !== null && /no such volume/i.test(msg)) return false;
  throw new SetupError(`não consegui verificar o volume ${name} (Docker parado ou inacessível?): ${msg || (r.error && r.error.message) || 'sem saída'}`);
}

function portFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(Number(port), '0.0.0.0');
  });
}

function portOwnedByProject(port) {
  const r = run(DOCKER, ['ps', '--filter', `publish=${port}`, '--format', '{{.Names}}']);
  if (r.status !== 0) return false;
  return r.stdout.split(/\r?\n/).some((n) => n.trim().startsWith(`${PROJECT_NAME}-`));
}

function validateProjectName(name) {
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(name)) {
    throw new SetupError(`COMPOSE_PROJECT_NAME inválido: "${name.slice(0, 40)}". Use minúsculas, números, _ ou -, começando por letra ou número.`);
  }
}

const WORKDIR_LABEL = 'com.docker.compose.project.working_dir';

// Chave comparável de diretório: barras normalizadas, sem barra final, caixa ignorada no Windows (C:\ = c:\).
function dirKey(p) {
  let s = String(p === undefined || p === null ? '' : p).trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (s === '') return '';
  if (process.platform === 'win32' || /^[A-Za-z]:/.test(s)) s = s.toLowerCase();
  return s;
}

// Caminho real (resolve 8.3 tipo DANIEL~1 e junções) quando existe; senão o próprio texto.
function canonDir(p) {
  try { return fs.realpathSync.native(p); } catch (e) { return p; }
}

// Diretórios de origem (label do compose) dos containers do projeto, incluindo containers sem label (vazio).
function projectWorkingDirs(project) {
  const r = run(DOCKER, ['ps', '-a', '--filter', `label=com.docker.compose.project=${project}`,
    '--format', `{{.Label "${WORKDIR_LABEL}"}}`]);
  if (r.status !== 0) {
    throw new SetupError(`não consegui listar os containers do projeto ${project}: ${(r.stderr || r.stdout || (r.error && r.error.message) || '').trim()}`);
  }
  // Sem containers: saída vazia. Um container sem label: uma linha vazia (não pode sumir da contagem).
  if (r.stdout === '') return [];
  return r.stdout.replace(/\r?\n$/, '').split(/\r?\n/).map((s) => s.trim());
}

// Recusa rodar um projeto que já tem containers criados a partir de OUTRO diretório (outra instalação).
// Só --force-project libera, com confirmação s/N no terminal (sem terminal, a flag basta, com aviso).
// Regras:
// - label igual ao diretório atual => ok.
// - label em outro caminho => recusa (outra instalação), salvo --force-project.
// - label /app e inContainer => instalação do modo container antigo (legado): terminal pede s/N;
//   sem terminal recusa, salvo --force-project.
async function checkProjectOwner({ hostDir, inContainer = false, force = false, io = null }) {
  const dirs = projectWorkingDirs(PROJECT_NAME);
  if (dirs.length === 0) return { status: 'livre' };
  const here = dirKey(canonDir(hostDir));
  const others = [...new Set(dirs.filter((d) => dirKey(canonDir(d)) !== here))];
  if (others.length === 0) return { status: 'mesmo-diretorio' };
  const legacyKey = dirKey(LEGACY_CONTAINER_DIR);
  const legacy = inContainer ? others.filter((d) => dirKey(d) === legacyKey) : [];
  const foreign = others.filter((d) => !legacy.includes(d));
  const lista = others.map((d) => `  - ${d || '(sem diretório registrado)'}`).join('\n');
  const interactive = !!(io && io.interactive);

  if (foreign.length > 0 && !force) {
    throw new SetupError([
      `o projeto Docker "${PROJECT_NAME}" já tem containers criados a partir de outro diretório:`,
      lista,
      `Diretório atual: ${hostDir}`,
      'Outra instalação usa este nome: rodar aqui mexeria nela. Nada foi alterado.',
      'Opções: rode a partir da pasta original; ou defina COMPOSE_PROJECT_NAME com outro nome;',
      'ou use --force-project (pede confirmação s/N).',
    ].join('\n'));
  }
  if (legacy.length > 0 && !force && !interactive) {
    throw new SetupError([
      `o projeto Docker "${PROJECT_NAME}" foi criado pelo modo container antigo (diretório do repo: /app).`,
      `Diretório atual: ${hostDir}`,
      'Rodar sem terminal exige confirmação explícita: use --force-project. Nada foi alterado.',
    ].join('\n'));
  }
  if (interactive) {
    if (legacy.length > 0) out(`AVISO: instalação do modo container antigo (label working_dir=/app). Será operada a partir de ${hostDir}.`);
    if (foreign.length > 0) out(`ATENÇÃO: o projeto "${PROJECT_NAME}" pertence a outro diretório:\n${lista}`);
    if (!(await io.yesNo('Continuar operando esse projeto a partir deste diretório? (s/N)'))) {
      throw new SetupError('cancelado. Nada foi alterado.');
    }
    return { status: force ? 'forcado' : 'confirmado', others, legacy: legacy.length > 0 };
  }
  out(`AVISO: --force-project sem terminal: operando o projeto "${PROJECT_NAME}" de outro diretório:\n${lista}`);
  return { status: 'forcado', others, legacy: legacy.length > 0 };
}

function httpStatus(url) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: 4000 }, (res) => {
      res.resume();
      resolve({ ok: res.statusCode < 500, code: res.statusCode });
    });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, code: 'timeout' }); });
    req.on('error', (e) => resolve({ ok: false, code: e.code || e.message }));
  });
}

async function waitBackend(port) {
  const host = IN_CONTAINER ? 'host.docker.internal' : '127.0.0.1';
  const url = `http://${host}:${port}/version`;
  const deadline = Date.now() + WAIT_BACKEND_SECONDS * 1000;
  out(`\nAguardando backend em ${url} (até ${WAIT_BACKEND_SECONDS}s; a primeira subida roda migrations e pode demorar).`);
  while (Date.now() < deadline) {
    const st = compose(['ps', '-a', '--format', '{{.State}}', 'backend']);
    if (/exited|dead/.test(st.stdout)) {
      out('\nbackend encerrou. Veja: docker compose logs backend');
      return false;
    }
    const r = await httpStatus(url);
    if (r.ok) { out(`\nbackend respondeu (HTTP ${r.code}).`); return true; }
    process.stdout.write('.');
    await sleep(5000);
  }
  out(`\nbackend não respondeu em ${WAIT_BACKEND_SECONDS}s. Veja: docker compose logs backend`);
  return false;
}

// Conta Users + Companies. count === null => não foi possível verificar.
// Contagem feita pelo próprio backend (mesmo banco, embutido ou externo): sem psql, sem aspas no argv.
// Qualquer falha vira { count: null, error } => decideSeed não semeia.
function countCoreRows() {
  const r = compose(['exec', '-T', '-e', 'CREATE_ADMIN_COUNT', 'backend', 'node', 'dist/scripts/setupAdmin.js'],
    { env: { ...process.env, CREATE_ADMIN_COUNT: '1' } });
  if (r.status !== 0) return { count: null, error: (r.stderr || r.stdout || 'sem saída do backend').trim() };
  const m = /^CONTAGEM=(\d+)$/m.exec(r.stdout);
  return m ? { count: Number(m[1]) } : { count: null, error: `saída inesperada do backend: ${r.stdout.trim().slice(0, 200)}` };
}

// Só semeia banco verificado e vazio.
function decideSeed(result) {
  if (!result || result.count === null || result.count === undefined) return 'nao-verificado';
  return result.count === 0 ? 'semear' : 'ja-tem-dados';
}

function checkExternalDb(values) {
  const { DB_HOST, DB_PORT, DB_USER, DB_NAME, DB_PASS } = values.backend;
  const base = ['run', '--rm', '--add-host', 'host.docker.internal:host-gateway'];
  const ready = run(DOCKER, [...base, 'postgres:14', 'pg_isready', '-h', DB_HOST, '-p', DB_PORT, '-t', '5']);
  if (ready.status !== 0) {
    return { ok: false, step: 'alcance TCP (pg_isready)', detail: (ready.stdout + ready.stderr).trim() };
  }
  const login = run(DOCKER, [...base, '-e', 'PGPASSWORD', 'postgres:14', 'psql', '-h', DB_HOST, '-p', DB_PORT,
    '-U', DB_USER, '-d', DB_NAME, '-v', 'ON_ERROR_STOP=1', '-At', '-c', 'select 1'],
  { env: { ...process.env, PGPASSWORD: DB_PASS } });
  if (login.status !== 0) {
    return { ok: false, step: 'login (usuário, senha ou banco)', detail: (login.stdout + login.stderr).trim() };
  }
  return { ok: true };
}

// Modo externo: para o postgres embutido (sem remover o volume).
function stopEmbeddedDb() {
  out('Modo externo: parando o postgres embutido (docker compose stop postgres). O volume postgres-data é MANTIDO; nada é apagado.');
  const r = run(DOCKER, composeArgs(['--profile', 'embedded-db', 'stop', 'postgres']));
  if (r.status !== 0) out(`Aviso: não consegui parar o postgres (talvez não esteja rodando): ${(r.stderr || r.stdout).trim()}`);
}

/* ------------------------------------------------------------------ IO */

// streams: opcional (testes). Com terminal, o eco do que é digitado passa por rl._writeToOutput,
// que fica silenciado durante askSecret (senha não aparece na tela).
// Aviso de senha visível, decidido em função pura (testável):
// - sem terminal (ex.: container com -i sem -t): o eco é do próprio terminal do host, não há mascaramento;
// - terminal sem a API interna rl._writeToOutput (Node diferente): não há como mascarar; avisar, não falhar em silêncio.
function plainSecretWarning({ terminal, canMute }) {
  if (!terminal) return 'AVISO: sem terminal interativo (modo container): a senha digitada FICARÁ VISÍVEL na tela.';
  if (!canMute) return 'AVISO: esta versão do Node não permite ocultar a senha no terminal: a senha digitada FICARÁ VISÍVEL.';
  return null;
}

function createIO(streams = {}) {
  const input = streams.input || process.stdin;
  const output = streams.output || process.stdout;
  const terminal = streams.terminal !== undefined ? streams.terminal : !!input.isTTY;
  const rl = readline.createInterface({ input, output, terminal });
  let muted = false;
  const canMute = typeof rl._writeToOutput === 'function';
  if (terminal && canMute) {
    const orig = rl._writeToOutput.bind(rl);
    rl._writeToOutput = (s) => { if (!muted) orig(s); };
  }
  // Aviso único, antes do primeiro prompt de senha quando a entrada não é mascarada.
  let warnedSecret = false;
  const secretWarning = plainSecretWarning({ terminal, canMute });
  const lines = [];
  let waiting = null;
  let closed = false;
  rl.on('line', (l) => { if (waiting) { const w = waiting; waiting = null; w(l); } else lines.push(l); });
  rl.on('close', () => { closed = true; if (waiting) { const w = waiting; waiting = null; w(null); } });
  const readRaw = (prompt) => {
    output.write(prompt);
    if (lines.length) return Promise.resolve(lines.shift());
    if (closed) return Promise.resolve(null);
    return new Promise((resolve) => { waiting = resolve; });
  };
  const askSecret = async (prompt) => {
    if (secretWarning && !warnedSecret) { warnedSecret = true; output.write(`${secretWarning}\n`); }
    output.write(prompt);
    muted = true;
    let v;
    try {
      v = lines.length ? lines.shift() : (closed ? null : await new Promise((resolve) => { waiting = resolve; }));
    } finally {
      muted = false;
    }
    output.write('\n');
    if (v === null) throw new SetupError('entrada encerrada (stdin fechado)');
    return v;
  };
  const readLine = async (prompt) => {
    const v = await readRaw(prompt);
    if (v === null) throw new SetupError('entrada encerrada (stdin fechado)');
    return v;
  };
  return {
    readLine,
    askSecret,
    // Sim/Não com padrão explícito (Enter aceita o padrão).
    async yesNoDefault(question, defYes) {
      for (;;) {
        const v = (await readLine(`${question} `)).trim().toLowerCase();
        if (v === '') return defYes;
        if (v === 's' || v === 'sim' || v === 'y') return true;
        if (v === 'n' || v === 'nao' || v === 'não') return false;
        out('  Responda s ou n.');
      }
    },
    async yesNo(question) {
      for (;;) {
        const v = (await readLine(`${question} `)).trim().toLowerCase();
        if (v === '' || v === 'n' || v === 'nao' || v === 'não') return false;
        if (v === 's' || v === 'sim' || v === 'y') return true;
        out('  Responda s ou N.');
      }
    },
    async askSpec(spec, def) {
      out('');
      out(`${spec.label || spec.key} [${spec.required ? 'obrigatório' : 'opcional'}]`);
      out(`  O que é: ${spec.desc}`);
      if (spec.example) out(`  Exemplo: ${spec.example}`);
      const shownDef = def === undefined || def === '' ? '(nenhum)' : (spec.secret ? '(mascarado)' : def);
      out(`  Padrão: ${shownDef}  (Enter aceita o padrão)`);
      if (spec.key === 'DB_HOST' && def === 'localhost') out('  Atenção: localhost dentro do container não é a máquina host.');
      for (;;) {
        // Segredos (senhas, chaves) usam entrada oculta; o resto é linha normal.
        const raw = ((spec.secret ? await askSecret('  > ') : await readLine('  > '))).trim();
        let input = raw;
        if (input === '') {
          if (def !== undefined && def !== '') input = def;
          else if (!spec.required) return '';
          else { out('  Campo obrigatório.'); continue; }
        }
        const r = validate(spec, input);
        if (r.error) { out(`  ${r.error}`); continue; }
        return r.value;
      }
    },
    close() { rl.close(); },
  };
}

/* ------------------------------------------------------- administrador */

const ADMIN_DEFAULT = { name: 'Admin', email: 'admin@admin.com', password: '123456', company: 'Empresa 1' };
const ADMIN_MIN_PASSWORD = 8;
// Resultado do último seed/criação, para o resumo final.
const RESULT = { admin: null, seeded: false };
const SEED_ENV_NAMES = ['SEED_ADMIN_NAME', 'SEED_ADMIN_EMAIL', 'SEED_ADMIN_PASSWORD', 'SEED_COMPANY_NAME'];
const CREATE_ADMIN_ENV_NAMES = ['CREATE_ADMIN_NAME', 'CREATE_ADMIN_EMAIL', 'CREATE_ADMIN_PASSWORD',
  'CREATE_ADMIN_COMPANY_ID', 'CREATE_ADMIN_SUPER'];
const CREATE_ADMIN_MESSAGES = {
  1: 'dados inválidos ou erro (veja a mensagem acima)',
  3: 'empresa não encontrada',
  4: 'limite de usuários do plano atingido',
};

function checkNewPassword(p) {
  if (typeof p !== 'string' || p.length < ADMIN_MIN_PASSWORD) return { error: `senha: mínimo ${ADMIN_MIN_PASSWORD} caracteres` };
  if (p === ADMIN_DEFAULT.password) return { error: 'senha: não pode ser a senha padrão 123456' };
  if (/[\r\n]/.test(p)) return { error: 'senha inválida' };
  return { value: p };
}

function checkAdminName(v) {
  return v.length >= 2 ? { value: v } : { error: 'mínimo 2 caracteres' };
}

function checkEmail(v) {
  return validate({ kind: 'email' }, v);
}

// Pergunta com padrão (Enter aceita). `check` devolve { value } ou { error }.
async function askText(io, label, def, check) {
  for (;;) {
    out(`  ${label}${def !== undefined ? ` (padrão: ${def})` : ''}`);
    const raw = (await io.readLine('  > ')).trim();
    const v = raw === '' && def !== undefined ? def : raw;
    const r = check(v);
    if (r.error) { out(`  ${r.error}`); continue; }
    return r.value;
  }
}

async function askNewPassword(io) {
  for (;;) {
    const p1 = await io.askSecret('  Senha do administrador (mínimo 8, oculta): ');
    const r = checkNewPassword(p1);
    if (r.error) { out(`  ${r.error}`); continue; }
    const p2 = await io.askSecret('  Confirme a senha: ');
    if (p1 !== p2) { out('  As senhas não conferem. Tente de novo.'); continue; }
    return p1;
  }
}

// Nome da empresa (banco novo): sempre perguntado no interativo (padrão "Empresa 1"), inclusive com "Não criar admin".
// Não interativo: SETUP_COMPANY_NAME ou o padrão.
const COMPANY_DEFAULT = ADMIN_DEFAULT.company;
const COMPANY_MAX = 100;
function checkCompanyName(v) {
  const s = String(v || '').trim();
  if (s.length < 2) return { error: 'mínimo 2 caracteres' };
  if (s.length > COMPANY_MAX) return { error: `máximo ${COMPANY_MAX} caracteres` };
  if (/[\r\n]/.test(s)) return { error: 'nome inválido' };
  return { value: s };
}

async function chooseCompany(io) {
  if (io && io.interactive) return askText(io, 'Nome da empresa', COMPANY_DEFAULT, checkCompanyName);
  const raw = process.env.SETUP_COMPANY_NAME;
  if (raw === undefined || raw.trim() === '') return COMPANY_DEFAULT;
  const c = checkCompanyName(raw);
  if (c.error) throw new SetupError(`SETUP_COMPANY_NAME: ${c.error}`);
  return c.value;
}

// Não interativo: SETUP_ADMIN_* ou null (padrão, com aviso).
function adminFromEnv(env, company = COMPANY_DEFAULT) {
  const email = (env.SETUP_ADMIN_EMAIL || '').trim();
  const password = env.SETUP_ADMIN_PASSWORD || '';
  if (!email && !password) {
    out('AVISO: sem SETUP_ADMIN_EMAIL/SETUP_ADMIN_PASSWORD: usando o usuário padrão admin@admin.com / 123456.');
    out('       Essa senha é PÚBLICA: troque no primeiro acesso ou crie outro admin com --create-admin.');
    return null;
  }
  if (!email || !password) throw new SetupError('informe SETUP_ADMIN_EMAIL e SETUP_ADMIN_PASSWORD juntos.');
  const e = checkEmail(email);
  if (e.error) throw new SetupError(`SETUP_ADMIN_EMAIL: ${e.error}`);
  const p = checkNewPassword(password);
  if (p.error) throw new SetupError(`SETUP_ADMIN_PASSWORD: ${p.error}`);
  return {
    name: (env.SETUP_ADMIN_NAME || ADMIN_DEFAULT.name).trim(),
    email: e.value,
    password: p.value,
    company,
  };
}

// Banco novo: interativo pergunta (padrão Sim); não interativo lê o ambiente. null = usuário padrão.
// `company` já foi escolhido por chooseCompany (vale também quando não se cria admin).
async function chooseAdmin(io, company = COMPANY_DEFAULT) {
  if (io && io.interactive) {
    out('\nUsuário administrador inicial:');
    out('  Se você não criar agora, o usuário será admin@admin.com com senha 123456 (PÚBLICA).');
    if (!(await io.yesNoDefault('Deseja criar agora o usuário administrador inicial? (S/n)', true))) {
      out('AVISO: senha padrão pública (admin@admin.com / 123456). Troque no primeiro acesso.');
      out('       Crie outro admin depois com: ./setup.sh --create-admin');
      return null;
    }
    const name = await askText(io, 'Nome do administrador', ADMIN_DEFAULT.name, checkAdminName);
    const email = await askText(io, 'E-mail do administrador', undefined, checkEmail);
    const password = await askNewPassword(io);
    return { name, email, password, company };
  }
  return adminFromEnv(process.env, company);
}

// Seed: sempre repassa SEED_COMPANY_NAME; SEED_ADMIN_* só com admin. Senha só no ambiente do processo e
// `-e NOME` (sem valor no argv). SEED_* herdado do shell é removido: só vale o que o setup decidiu.
function seedInvocation(admin, companyName = COMPANY_DEFAULT) {
  const env = { ...process.env };
  for (const n of SEED_ENV_NAMES) delete env[n];
  env.SEED_COMPANY_NAME = companyName;
  if (admin) {
    env.SEED_ADMIN_NAME = admin.name;
    env.SEED_ADMIN_EMAIL = admin.email;
    env.SEED_ADMIN_PASSWORD = admin.password;
  }
  const args = composeArgs(['exec', '-T', ...SEED_ENV_NAMES.flatMap((n) => ['-e', n]), 'backend', 'npm', 'run', 'db:seed']);
  return { args, env };
}

function createAdminInvocation(a) {
  const extra = {
    CREATE_ADMIN_NAME: a.name,
    CREATE_ADMIN_EMAIL: a.email,
    CREATE_ADMIN_PASSWORD: a.password,
    CREATE_ADMIN_COMPANY_ID: String(a.companyId),
    CREATE_ADMIN_SUPER: a.super ? 'true' : 'false',
  };
  const args = composeArgs(['exec', '-T', ...CREATE_ADMIN_ENV_NAMES.flatMap((n) => ['-e', n]),
    'backend', 'node', 'dist/scripts/setupAdmin.js']);
  return { args, env: { ...process.env, ...extra } };
}

// Lista as empresas pelo próprio backend (mesmo banco, embutido ou externo). Sem psql e sem aspas no argv:
// aspas duplas em argumento derrubavam o processo pai no spawn do docker compose.
function listCompanies() {
  const r = compose(['exec', '-T', '-e', 'CREATE_ADMIN_LIST', 'backend', 'node', 'dist/scripts/setupAdmin.js'],
    { env: { ...process.env, CREATE_ADMIN_LIST: '1' } });
  if (r.status !== 0) throw new SetupError(`não consegui listar as empresas (o backend está em execução?): ${(r.stderr || r.stdout).trim()}`);
  return r.stdout.split(/\r?\n/).filter((l) => /^\d+\|/.test(l)).map((line) => {
    const [id, ...rest] = line.split('|');
    return { id: Number(id), name: rest.join('|') };
  });
}

// --create-admin: cria um administrador adicional. Interativo lista empresas; não interativo lê SETUP_*.
async function runCreateAdmin(io, values) {
  let a;
  if (io && io.interactive) {
    const companies = listCompanies(values);
    out('\nEmpresas existentes:');
    companies.forEach((c) => out(`  ${c.id}) ${c.name}`));
    const companyId = Number(await askText(io, 'ID da empresa', '1', (v) => (
      /^\d+$/.test(v) && companies.some((c) => c.id === Number(v)) ? { value: v } : { error: 'use um ID da lista' })));
    const name = await askText(io, 'Nome do administrador', ADMIN_DEFAULT.name, checkAdminName);
    const email = await askText(io, 'E-mail do administrador', undefined, checkEmail);
    const password = await askNewPassword(io);
    out('\nSuper administrador: acessa TODAS as empresas e gerencia planos, avisos, ajuda, a lista de empresas, criar e apagar empresas.');
    out('Admin comum enxerga só a própria empresa.');
    const isSuper = await io.yesNo('Tornar super administrador? (s/N)');
    a = { name, email, password, companyId, super: isSuper };
  } else {
    const email = (process.env.SETUP_ADMIN_EMAIL || '').trim();
    const password = process.env.SETUP_ADMIN_PASSWORD || '';
    if (!email || !password) throw new SetupError('--create-admin não interativo exige SETUP_ADMIN_EMAIL e SETUP_ADMIN_PASSWORD.');
    const e = checkEmail(email);
    if (e.error) throw new SetupError(`SETUP_ADMIN_EMAIL: ${e.error}`);
    const p = checkNewPassword(password);
    if (p.error) throw new SetupError(`SETUP_ADMIN_PASSWORD: ${p.error}`);
    a = {
      name: (process.env.SETUP_ADMIN_NAME || ADMIN_DEFAULT.name).trim(),
      email: e.value,
      password: p.value,
      companyId: Number(process.env.SETUP_COMPANY_ID || 1),
      super: process.env.SETUP_ADMIN_SUPER === 'true',
    };
  }
  const inv = createAdminInvocation(a);
  const r = SPAWN(DOCKER, inv.args, { cwd: ROOT, env: inv.env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (r.stdout && r.stdout.trim()) out(r.stdout.trim());
  if (r.stderr && r.stderr.trim()) err(r.stderr.trim());
  if (r.status === 0) {
    out(`Administrador ${a.email} criado (empresa ${a.companyId}, super ${a.super ? 'sim' : 'não'}).`);
    return 0;
  }
  // Código 2 já tem a mensagem completa no stderr do script (acima): não repete.
  if (r.status !== 2) out(CREATE_ADMIN_MESSAGES[r.status] || 'falha ao criar administrador (o backend está em execução? veja: docker compose ps)');
  return r.status || 1;
}

/* ------------------------------------------------------------ argumentos */

// --rename-company: troca o nome de UMA empresa (pelo id). Interativo: lista, pede id (padrão 1), novo nome,
// mostra o impacto e confirma (s/N). Nada é gravado sem confirmação. deps injetáveis só para teste.
const RENAME_ENV_NAMES = ['CREATE_ADMIN_RENAME', 'RENAME_COMPANY_ID', 'RENAME_COMPANY_NAME'];
const RENAME_IMPACT = [
  'Atenção: o nome aparece para os usuários dessa empresa em:',
  '  - barra do topo, "Bem vindo a <empresa>" (frontend/src/layout/index.js);',
  '  - lista de empresas do super administrador (frontend/src/pages/Companies/index.js);',
  '  - relatórios do dashboard, campo companyName (backend/src/services/ReportService/DashbardDataService.ts).',
  'O id, os usuários, os planos e os dados não mudam. Nenhum e-mail do código usa o nome da empresa (grep).',
];

function renameInvocation(id, name) {
  const args = ['exec', '-T', ...RENAME_ENV_NAMES.flatMap((n) => ['-e', n]), 'backend', 'node', 'dist/scripts/setupAdmin.js'];
  return { args, env: { ...process.env, CREATE_ADMIN_RENAME: '1', RENAME_COMPANY_ID: String(id), RENAME_COMPANY_NAME: name } };
}

async function runRenameCompany(io, deps = {}) {
  if (!io || !io.interactive) throw new SetupError('--rename-company é interativo (pede o id, o novo nome e confirma).');
  const list = deps.listCompanies || listCompanies;
  const rename = deps.renameCompany || ((id, name) => {
    const inv = renameInvocation(id, name);
    return compose(inv.args, { env: inv.env });
  });
  const companies = list();
  if (!companies.length) throw new SetupError('nenhuma empresa encontrada (o backend está em execução? docker compose ps)');
  out('\nEmpresas existentes:');
  companies.forEach((c) => out(`  ${c.id}) ${c.name}`));
  const raw = (await io.readLine('ID da empresa a renomear [1]: ')).trim() || '1';
  if (!/^\d+$/.test(raw)) throw new SetupError(`id inválido: "${raw.slice(0, 20)}". Use um número da lista. Nada foi alterado.`);
  const id = Number(raw);
  const current = companies.find((c) => c.id === id);
  if (!current) {
    throw new SetupError(`empresa ${id} não existe (ids válidos: ${companies.map((c) => c.id).join(', ')}). Nada foi alterado.`);
  }
  const newName = await askText(io, 'Novo nome da empresa', undefined, checkCompanyName);
  out('');
  RENAME_IMPACT.forEach((l) => out(l));
  out(`\nRenomear "${current.name}" (id ${id}) para "${newName}"?`);
  if (!(await io.yesNo('Confirmar a renomeação? (s/N)'))) { out('Nada alterado.'); return 0; }
  const r = rename(id, newName);
  if (r.stdout && r.stdout.trim()) out(r.stdout.trim());
  if (r.stderr && r.stderr.trim()) err(r.stderr.trim());
  if (r.status === 0) { out(`Empresa de id ${id} renomeada.`); return 0; }
  if (!(r.stderr || '').trim()) out('falha ao renomear (o backend está em execução? veja: docker compose ps)');
  return r.status || 1;
}

function parseArgs(argv) {
  const o = { edit: false, nonInteractive: false, skipUp: false, createAdmin: false, renameCompany: false, forceProject: false, help: false, unknown: [] };
  for (const a of argv) {
    if (a === '--edit') o.edit = true;
    else if (a === '--non-interactive') o.nonInteractive = true;
    else if (a === '--skip-up') o.skipUp = true;
    else if (a === '--create-admin') o.createAdmin = true;
    else if (a === '--rename-company') o.renameCompany = true;
    else if (a === '--force-project') o.forceProject = true;
    else if (a === '--help' || a === '-h') o.help = true;
    else o.unknown.push(a);
  }
  return o;
}

const HELP = `Uso: ./setup.sh | setup.cmd | node setup.js [opções]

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
que o compose injeta em postgres/redis/waha). Antes de sobrescrever um .env é criado <arquivo>.bak-<data>.`;

/* -------------------------------------------------------------- fluxo */

async function prereqs(values) {
  const bin = resolveDocker();
  if (!bin) throw new SetupError('Docker não encontrado. Instale o Docker Desktop (Windows/macOS) ou o Docker Engine (Linux).');
  DOCKER = bin;
  const cv = compose(['version', '--short']);
  const v = parseVersion(cv.stdout);
  if (cv.status !== 0 || !v) throw new SetupError('"docker compose" (Compose v2) não encontrado.');
  if (!versionAtLeast(v, MIN_COMPOSE)) throw new SetupError(`Compose ${v.join('.')} é antigo; precisa >= ${MIN_COMPOSE.join('.')}.`);
  if (run(DOCKER, ['info', '--format', '{{.ServerVersion}}']).status !== 0) {
    throw new SetupError('daemon do Docker não está rodando. Inicie o Docker Desktop/serviço e tente de novo.');
  }
  out(`Docker OK; Compose ${v.join('.')}.`);
  return checkPorts(values);
}

async function checkPorts(values) {
  if (IN_CONTAINER) {
    out(`Aviso: executando dentro de container; não dá para checar portas do host (${values.root.BACKEND_HOST_PORT}/${values.root.FRONTEND_HOST_PORT}). Verifique manualmente.`);
    return [];
  }
  const problems = [];
  for (const [label, port] of [['backend', values.root.BACKEND_HOST_PORT], ['frontend', values.root.FRONTEND_HOST_PORT]]) {
    if (await portFree(port)) { out(`Porta ${port} (${label}) livre.`); continue; }
    if (portOwnedByProject(port)) { out(`Porta ${port} (${label}) em uso pelo próprio projeto ${PROJECT_NAME}: ok.`); continue; }
    problems.push(`porta ${port} (${label}) ocupada por outro processo/container. Pare-o ou troque com ./setup.sh --edit.`);
  }
  return problems;
}

function dbSummary(values) {
  const b = values.backend;
  return b.DB_MODE === 'external'
    ? `externo ${b.DB_HOST}:${b.DB_PORT}/${b.DB_NAME} (usuário ${b.DB_USER})`
    : `embutido (container postgres, volume ${LEGACY_VOLUME})`;
}

// Efeitos externos injetáveis (para teste da ordem: validação -> confirmação -> parada -> up).
function defaultDeps() {
  return {
    checkExternalDb,
    stopEmbeddedDb,
    composeConfig: () => compose(['config', '-q']),
    composeUp: () => SPAWN(DOCKER, composeArgs(['up', '--build', '-d']), { cwd: ROOT, env: process.env, stdio: ['ignore', 'inherit', 'inherit'] }).status === 0,
    waitBackend,
  };
}

async function bringUp(io, values, prevMode, deps = defaultDeps()) {
  const b = values.backend;
  const interactive = !!io.interactive;
  if (b.DB_MODE === 'external') {
    if (/^(localhost|127\.0\.0\.1|::1)$/i.test(b.DB_HOST)) {
      out(`\nAtenção: DB_HOST=${b.DB_HOST} dentro do container aponta para o próprio container. Para um banco na máquina host use host.docker.internal.`);
    }
    let res = deps.checkExternalDb(values);
    while (!res.ok) {
      out(`\nFalha ao conectar no banco externo (etapa: ${res.step}):\n${res.detail}`);
      if (!interactive) throw new SetupError('banco externo inacessível (veja a saída acima)');
      const choice = (await io.readLine('  [t] tentar de novo, [c] continuar mesmo assim, [s] sair (para corrigir: ./setup.sh --edit): ')).trim().toLowerCase();
      if (choice === 'c') break;
      if (choice !== 't') return 1;
      res = deps.checkExternalDb(values);
    }
    if (res.ok) out('Banco externo acessível (alcance + login).');
    out(`\nO backend vai rodar as migrations em ${b.DB_HOST}:${b.DB_PORT}/${b.DB_NAME}.`);
    out('As migrations ALTERAM o schema desse banco. Tenha backup antes.');
    if (!(await io.yesNo('Continuar com as migrations neste banco? (s/N)'))) return 1;
  }

  const cfg = deps.composeConfig();
  if (cfg.status !== 0) throw new SetupError(`docker compose config inválido:\n${cfg.stderr}`);

  // Só agora (validação e confirmação OK) o postgres embutido é parado, logo antes do up.
  if (b.DB_MODE === 'external' && prevMode === 'embedded') deps.stopEmbeddedDb();

  out('\nSubindo containers (docker compose up --build -d)...');
  if (!deps.composeUp()) { out('docker compose up falhou. Veja a saída acima.'); return 1; }

  if (!(await deps.waitBackend(values.root.BACKEND_HOST_PORT))) return 1;

  const check = countCoreRows(values);
  const decision = decideSeed(check);
  if (decision === 'ja-tem-dados') {
    out('\nBanco já tem dados (Users/Companies). Seed NÃO executado.');
  } else if (decision === 'nao-verificado') {
    out(`\nERRO: não foi possível verificar se o banco está vazio; seed NÃO executado.\n${check.error || ''}`);
    out('Corrija a causa (docker compose ps / docker compose logs backend) e rode de novo. Não semeie às cegas.');
    return 1;
  } else {
    let go = true;
    if (b.DB_MODE === 'external') go = await io.yesNo('\nBanco externo vazio. Executar o seed agora (cria empresa e usuário padrão)? (s/N)');
    if (go) {
      const company = await chooseCompany(io);
      const admin = await chooseAdmin(io, company);
      const inv = seedInvocation(admin, company);
      out('Banco vazio: executando seed (npm run db:seed)...');
      const seed = SPAWN(DOCKER, inv.args, { cwd: ROOT, env: inv.env, stdio: ['ignore', 'inherit', 'inherit'] });
      if (seed.status !== 0) { out('Seed falhou. Veja a saída acima.'); return 1; }
      RESULT.seeded = true;
      RESULT.admin = admin ? { email: admin.email, custom: true } : { email: ADMIN_DEFAULT.email, custom: false };
      out('Seed concluído.');
    } else {
      out('Seed não executado.');
    }
  }
  return 0;
}

function finalMessage(values) {
  const b = values.backend;
  out('\n==== Pronto ====');
  out(`Aplicação: ${b.FRONTEND_URL}  (porta do host ${values.root.FRONTEND_HOST_PORT})`);
  out(`Backend:   ${b.BACKEND_URL}  (porta do host ${values.root.BACKEND_HOST_PORT})`);
  out(`Banco:     ${dbSummary(values)}`);
  if (RESULT.seeded && RESULT.admin && RESULT.admin.custom) {
    out(`Administrador criado: ${RESULT.admin.email} (a senha digitada não é exibida).`);
  } else if (RESULT.seeded) {
    out('Usuário padrão: admin@admin.com / 123456 — senha PÚBLICA: troque no primeiro acesso.');
    out('Crie outro admin depois com: ./setup.sh --create-admin');
  } else {
    out('Seed não executado: nenhum usuário novo foi criado. Para criar um admin: ./setup.sh --create-admin');
  }
  out('Comandos: docker compose ps | docker compose logs -f backend | ./setup.sh --edit');
}

async function runEdit(io, state, values) {
  const editable = VARS.filter((v) => v.editable !== false && values[v.file][v.key] !== undefined);
  out('\nVariáveis configuradas (segredos mascarados):');
  editable.forEach((spec, i) => {
    out(`  ${String(i + 1).padStart(2)}) [${spec.file}] ${spec.key} = ${shownValue(spec, values[spec.file][spec.key])}`);
  });
  const sel = (await io.readLine('\nNúmeros a alterar (ex.: 1,5), Enter para sair: ')).trim();
  if (!sel) return false;
  const idx = [...new Set(sel.split(',').map((s) => Number(s.trim())))]
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= editable.length);
  if (!idx.length) { out('Nada selecionado.'); return false; }

  let touched = false;
  for (const n of idx) {
    const spec = editable[n - 1];
    out(`\n>>> [${spec.file}] ${spec.key}  (atual: ${shownValue(spec, values[spec.file][spec.key])})`);
    if (spec.impact) {
      out('*** AVISO: isto pode alterar o funcionamento do sistema ***');
      out(`    ${spec.impact}`);
      if (!(await io.yesNo('Confirmar alteração desta variável? (s/N)'))) { out('  Ignorada.'); continue; }
    }
    const next = await io.askSpec(spec, values[spec.file][spec.key]);
    if (next !== values[spec.file][spec.key]) {
      values[spec.file][spec.key] = next;
      touched = true;
      if (spec.key === 'DB_MODE') {
        out('  Modo de banco mudou: vou perguntar só o que faltar para o novo modo.');
        await resolveValues(values, { mode: 'interactive', io });
      }
    }
  }
  if (touched) await resolveValues(values, { mode: 'defaults' }).catch(() => {}); // recalcula derivados
  return touched;
}

// Pré-requisitos + portas + subida. io pode ser null (não interativo).
async function applyAndUp(io, values, prevMode) {
  const problems = await prereqs(values);
  if (problems.length) { problems.forEach((p) => err(`ERRO: ${p}`)); return 1; }
  const code = await bringUp(io || { interactive: false, yesNo: async () => false, readLine: async () => '' }, values, prevMode);
  if (code === 0) finalMessage(values);
  return code;
}

function clone(o) {
  return JSON.parse(JSON.stringify(o));
}

async function main(argv) {
  const opts = parseArgs(argv);
  if (opts.unknown.length) { err(`Opção desconhecida: ${opts.unknown.join(' ')}\n\n${HELP}`); return 2; }
  if (opts.help) { out(HELP); return 0; }

  const interactive = !opts.nonInteractive;
  const io = interactive ? createIO() : null;
  if (io) io.interactive = true;
  try {
    out('PratiChat — setup com Docker');
    out(`Projeto Docker: ${PROJECT_NAME} | Diretório: ${HOST_DIR}${IN_CONTAINER ? ' (executando dentro de container)' : ''}`);
    validateProjectName(PROJECT_NAME);

    const nodeMajor = Number(process.versions.node.split('.')[0]);
    if (nodeMajor < MIN_NODE_MAJOR) throw new SetupError(`Node ${process.versions.node} é antigo; precisa >= ${MIN_NODE_MAJOR}.`);

    const state = loadState();
    const dockerBin = resolveDocker();
    if (!dockerBin) throw new SetupError('Docker não encontrado. Instale/inicie o Docker Desktop (ou o Docker Engine).');
    DOCKER = dockerBin;
    // Cliente existe não basta: sem daemon, nenhuma decisão de segredo/volume pode ser tomada no escuro.
    const daemon = run(DOCKER, ['version', '--format', '{{.Server.Version}}']);
    if (daemon.status !== 0) {
      throw new SetupError(`Docker instalado, mas o daemon não respondeu (Docker Desktop parado?): ${(daemon.stderr || daemon.stdout || daemon.error && daemon.error.message || '').trim()}`);
    }
    // Antes de qualquer escrita ou comando compose: projeto com containers de outra pasta = outra instalação.
    await checkProjectOwner({ hostDir: HOST_DIR, inContainer: IN_CONTAINER, force: opts.forceProject, io });
    if (opts.createAdmin) {
      if (state.backend.text === null) throw new SetupError('backend/.env não existe: rode ./setup.sh primeiro.');
      const cv = { backend: { ...state.backend.values }, frontend: {}, root: { ...state.root.values } };
      // `return await`: com `return promise` o finally (io.close) rodaria antes dos prompts.
      return await runCreateAdmin(io, cv);
    }
    if (opts.renameCompany) {
      if (state.backend.text === null) throw new SetupError('backend/.env não existe: rode ./setup.sh primeiro.');
      return await runRenameCompany(io);
    }
    const be = state.backend.values;
    const legacyVolume = volumeExists(LEGACY_VOLUME);
    const legacy = legacyVolume && (be.DB_USER === undefined || be.DB_PASS === undefined || be.DB_NAME === undefined);
    if (legacy) {
      out(`\nVolume ${LEGACY_VOLUME} já existe e backend/.env não tem as credenciais do banco.`);
      out(`Credenciais do banco embutido: usuário ${LEGACY_DB.DB_USER}, banco ${LEGACY_DB.DB_NAME} (as do compose antigo). Nenhuma senha nova é gerada para o banco.`);
    }

    const values = {
      backend: { ...state.backend.values },
      frontend: { ...state.frontend.values },
      root: { ...state.root.values },
    };
    const prevMode = be.DB_MODE || (legacyVolume ? 'embedded' : undefined);

    if (opts.edit) {
      if (state.backend.text === null) throw new SetupError('backend/.env não existe. Rode ./setup.sh (sem --edit) primeiro.');
      if (!io) throw new SetupError('--edit é interativo.');
      const sec = inspectSecurity(values.backend, legacyVolume);
      if (sec.needsDecision) out('\nAtenção: há segredos públicos/legados. Use a edição para rotacioná-los (ver impacto em JWT/REDIS/WAHA).');
      await resolveValues(values, { legacy, mode: 'defaults' }).catch(() => {});
      const changed = await runEdit(io, state, values);
      if (!changed) { out('Nenhuma alteração.'); return 0; }
      out('\nAlterações a gravar:');
      describeChanges(state, values).forEach((d) => out(`  ${d}`));
      if (!(await io.yesNo('\nGravar estas alterações (com backup)? (s/N)'))) { out('Nada gravado.'); return 0; }
      applyValues(state, values).forEach((f) => out(`Gravado: ${f}`));
      if (opts.skipUp) return 0;
      out('\nSerá executado "docker compose up -d --build": recria só os serviços com configuração alterada.');
      if (!(await io.yesNo('Aplicar agora? (s/N)'))) {
        out('Não aplicado. Para aplicar depois: docker compose up -d --build');
        return 0;
      }
      return await applyAndUp(io, values, prevMode);
    }

    // B3: segredos públicos ou instalação legada: mostra impacto e pede (a) manter ou (b) rotacionar.
    const sec = inspectSecurity(values.backend, legacyVolume);
    if (sec.needsDecision) {
      if (values.backend.LEGACY_SECRETS_ACCEPTED === 'true') {
        // Escolha já feita: não pergunta de novo, só avisa em uma linha.
        applySecurityPolicy(values, { legacyVolume, policy: 'keep' });
        out('Aviso: segredos públicos legados aceitos (LEGACY_SECRETS_ACCEPTED=true). Rotacione com: ./setup.sh --edit');
      } else {
        const policy = await decideSecurityPolicy(io, sec, legacyVolume);
        applySecurityPolicy(values, { legacyVolume, policy });
        // Só grava o aceite quando o usuário escolheu manter de forma interativa.
        if (policy === 'keep' && io) values.backend.LEGACY_SECRETS_ACCEPTED = 'true';
      }
    }

    const plan = await resolveValues(clone(values), { legacy, mode: 'collect' });
    const complete = plan.needs.length === 0;

    if (complete) {
      out('configuração existente, pulando. Para alterar valores: ./setup.sh --edit');
      const r = await resolveValues(values, { legacy, mode: 'defaults' });
      if (r.filled.length) {
        const written = applyValues(state, values);
        written.forEach((f) => out(`Atualizado: ${f}`));
        out('Chaves geradas ou corrigidas automaticamente:');
        printFilled(values, r.filled);
      }
      if (io && !opts.skipUp) {
        out('\n1) Manter e subir (padrão)   2) Editar variáveis   3) Sair   4) Criar administrador adicional   5) Renomear empresa');
        const choice = (await io.readLine('Escolha [1]: ')).trim() || '1';
        if (choice === '3') return 0;
        if (choice === '4') return await runCreateAdmin(io, values);
        if (choice === '5') return await runRenameCompany(io);
        if (choice === '2') {
          if (!(await runEdit(io, state, values))) return 0;
          describeChanges(state, values).forEach((d) => out(`  ${d}`));
          if (!(await io.yesNo('Gravar estas alterações (com backup)? (s/N)'))) return 0;
          applyValues(state, values).forEach((f) => out(`Gravado: ${f}`));
          if (!(await io.yesNo('Aplicar agora com docker compose up -d --build? (s/N)'))) return 0;
          return await applyAndUp(io, values, prevMode);
        }
      }
    } else {
      out(io ? '\nConfiguração inicial: vou perguntar só o que falta.' : '\nConfiguração inicial (modo não interativo: padrões e segredos gerados).');
      const r = await resolveValues(values, { legacy, mode: io ? 'interactive' : 'defaults', io });
      applyValues(state, values).forEach((f) => out(`Gravado: ${f}`));
      out('Resumo (segredos mascarados):');
      printFilled(values, r.filled);
    }

    applyValues(state, values); // grava derivados (.env da raiz) se mudaram

    if (opts.skipUp) { out('\n--skip-up: containers não iniciados e seed não executado.'); return 0; }
    if (!io && values.backend.DB_MODE === 'external') {
      throw new SetupError('banco externo exige confirmação interativa (migrations). Rode sem --non-interactive, ou use --skip-up.');
    }
    return await applyAndUp(io, values, prevMode);
  } catch (e) {
    if (e instanceof SetupError) { err(`\nERRO: ${e.message}`); return 1; }
    throw e;
  } finally {
    if (io) io.close();
  }
}

// Guarda contra fim silencioso: se o processo esvazia o loop de eventos (ou sai) antes de main() concluir,
// imprime a interrupção e sai com 1. Nunca parece sucesso.
const INTERRUPTED_MSG = '\nsetup interrompido inesperadamente: o processo terminou sem concluir e sem erro reportado.\n'
  + 'Nada além do que já foi gravado foi aplicado. Confira backend/.env antes de confiar nos segredos e rode de novo.';
function installExitGuard(proc, report) {
  const guard = { settled: false };
  const interrupted = () => {
    if (guard.settled) return;
    guard.settled = true;
    report(INTERRUPTED_MSG);
    proc.exitCode = 1;
  };
  proc.on('beforeExit', interrupted);
  proc.on('exit', interrupted);
  guard.settle = (code) => { guard.settled = true; proc.exitCode = code; };
  return guard;
}

// Pausa no fim (janela do duplo clique no Windows fecha sozinha e a mensagem se perde).
// Só no Windows, sem argumentos, com stdout em terminal, e nunca com --non-interactive.
// SETUP_NO_PAUSE=1 desliga; SETUP_PAUSE=1 força. Limite conhecido: não distingue duplo clique de um
// terminal sem argumentos (no terminal fica só um Enter a mais). CMDCMDLINE não chega ao node: não serve.
function shouldPauseAtEnd({ env, argv, platform, stdoutIsTTY }) {
  if (env.SETUP_NO_PAUSE) return false;
  if (parseArgs(argv).nonInteractive) return false;
  if (env.SETUP_PAUSE === '1') return true;
  return platform === 'win32' && !!stdoutIsTTY && argv.length === 0;
}

function pressEnterToClose() {
  return new Promise((resolve) => {
    process.stdout.write('\nPressione Enter para fechar...');
    process.stdin.resume();
    process.stdin.once('data', () => { process.stdin.pause(); resolve(); });
  });
}

if (require.main === module) {
  const guard = installExitGuard(process, (m) => err(m));
  const argv = process.argv.slice(2);
  main(argv).then(
    async (code) => {
      if (shouldPauseAtEnd({ env: process.env, argv, platform: process.platform, stdoutIsTTY: process.stdout.isTTY })) {
        // Sem stdin de terminal não há o que esperar (evita pendurar em pipe fechado).
        if (process.stdin.isTTY) await pressEnterToClose();
      }
      guard.settle(code);
    },
    (e) => { err(`Erro inesperado: ${e && e.stack ? e.stack : e}`); guard.settle(1); },
  );
}

module.exports = {
  VARS,
  PUBLIC_VALUES,
  LEGACY_COMPOSE,
  LEGACY_DB,
  GATES,
  FILES,
  SetupError,
  parseEnvMap,
  setEnvValues,
  encodeValue,
  validate,
  autoOf,
  resolveValues,
  renderNewFile,
  loadState,
  applyValues,
  inspectSecurity,
  applySecurityPolicy,
  defaultSecurityPolicy,
  decideSecurityPolicy,
  stripEnvKeys,
  LEGACY_ROOT_KEYS,
  KEY_COMMENTS,
  bringUp,
  SECURITY_KEYS,
  createIO,
  chooseAdmin,
  adminFromEnv,
  checkNewPassword,
  seedInvocation,
  createAdminInvocation,
  runCreateAdmin,
  ADMIN_DEFAULT,
  RESULT,
  SEED_ENV_NAMES,
  CREATE_ADMIN_ENV_NAMES,
  setDockerForTest: (d) => { DOCKER = d; },
  setSpawnForTest,
  shouldPauseAtEnd,
  projectFromEnv,
  composeArgs,
  validateProjectName,
  projectWorkingDirs,
  checkProjectOwner,
  LEGACY_CONTAINER_DIR,
  dirKey,
  WORKDIR_LABEL,
  DEFAULT_PROJECT,
  PROJECT_NAME,
  HOST_DIR,
  parseArgs,
  decideSeed,
  shownValue,
  parseVersion,
  versionAtLeast,
  backupName,
  groupStatus,
  describeChanges,
  HELP,
  installExitGuard,
  checkCompanyName,
  plainSecretWarning,
  chooseCompany,
  runRenameCompany,
  renameInvocation,
  RENAME_IMPACT,
  volumeExists,
  countCoreRows,
  INTERRUPTED_MSG,
};
