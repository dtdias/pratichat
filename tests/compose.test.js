'use strict';

// Invariantes do docker-compose.yml (B1, B2, R3, rodada 2). Rodar: node --test tests/

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const COMPOSE = fs.readFileSync(path.join(ROOT, 'docker-compose.yml'), 'utf8');
const CODE = COMPOSE.split(/\r?\n/).filter((l) => !l.trim().startsWith('#')).join('\n');

// Extrai o bloco de um serviço (indentação de 2 espaços) do YAML.
function serviceBlock(name) {
  const lines = COMPOSE.split(/\r?\n/);
  const start = lines.findIndex((l) => l === `  ${name}:`);
  assert.ok(start >= 0, `serviço ${name} não encontrado`);
  const out = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^  [a-z_]+:\s*$/.test(lines[i]) || /^[a-z]/.test(lines[i])) break;
    out.push(lines[i]);
  }
  return out.join('\n');
}

const SERVICES = ['postgres', 'redis', 'waha', 'backend', 'frontend'];

test('B1: backend tem extra_hosts host.docker.internal:host-gateway', () => {
  assert.match(serviceBlock('backend'), /extra_hosts:\s*\n\s*- "host\.docker\.internal:host-gateway"/);
});

test('B2: backend fixa PORT 8081, NODE_ENV production e DB_DIALECT postgres no environment', () => {
  const be = serviceBlock('backend');
  assert.match(be, /environment:[\s\S]*?NODE_ENV: production/);
  assert.match(be, /environment:[\s\S]*?PORT: "8081"/);
  assert.match(be, /environment:[\s\S]*?DB_DIALECT: postgres/);
});

test('R3: somente o backend recebe backend/.env (env_file); postgres, redis e waha não', () => {
  const envFiles = SERVICES.filter((s) => /env_file:/.test(serviceBlock(s)));
  assert.deepEqual(envFiles, ['backend']);
  assert.match(serviceBlock('backend'), /env_file:\s*\n\s*- \.\/backend\/\.env/);
  assert.equal(/backend\/\.env/.test(CODE.replace(/env_file:\s*\n\s*- \.\/backend\/\.env/, '')), false,
    'backend/.env só aparece em env_file do backend (fora de comentários)');
});

test('rodada 2: interpolações usam nomes COMPOSE_* (ou portas), nunca DB_USER/REDIS_PASSWORD etc. crus', () => {
  const refs = [...CODE.matchAll(/\$\{([A-Z_][A-Z0-9_]*)/g)].map((m) => m[1]);
  assert.ok(refs.length > 0);
  const allowed = /^(COMPOSE_[A-Z0-9_]+|BACKEND_HOST_PORT|FRONTEND_HOST_PORT)$/;
  const bad = refs.filter((r) => !allowed.test(r));
  assert.deepEqual(bad, [], `interpolação sem prefixo COMPOSE_: ${bad.join(', ')}`);
});

test('rodada 2: cada serviço de infra usa só as variáveis COMPOSE_* de que precisa', () => {
  assert.match(serviceBlock('postgres'), /POSTGRES_USER: \$\{COMPOSE_DB_USER:\?/);
  assert.match(serviceBlock('postgres'), /POSTGRES_PASSWORD: \$\{COMPOSE_DB_PASS:\?/);
  assert.match(serviceBlock('postgres'), /POSTGRES_DB: \$\{COMPOSE_DB_NAME:\?/);
  assert.match(serviceBlock('redis'), /REDIS_PASSWORD: \$\{COMPOSE_REDIS_PASSWORD:\?/);
  assert.match(serviceBlock('waha'), /WAHA_API_KEY: \$\{COMPOSE_WAHA_API_KEY:\?/);
  assert.match(serviceBlock('waha'), /WAHA_DASHBOARD_PASSWORD: \$\{COMPOSE_WAHA_DASHBOARD_PASSWORD:\?/);
  assert.match(serviceBlock('waha'), /PORT: "3000"/);
});

test('R3: backend monta REDIS_URI por interpolação (sem entrypoint), DB_HOST/DB_PORT do .env da raiz', () => {
  const be = serviceBlock('backend');
  assert.match(be, /REDIS_URI: redis:\/\/:\$\{COMPOSE_REDIS_PASSWORD:\?[^}]*\}@redis:6379/);
  assert.match(be, /DB_HOST: \$\{COMPOSE_DB_HOST:\?/);
  assert.match(be, /DB_PORT: \$\{COMPOSE_DB_PORT:\?/);
  assert.ok(!/entrypoint:/.test(be), 'backend usa o entrypoint da imagem');
});

test('compose sem segredos fixos: nenhum valor literal de segredo conhecido', () => {
  for (const bad of ['local-jwt-secret-change-me', 'local-waha-api-key-change-me', 'local-waha-dashboard-change-me',
    'local-waha-webhook-change-me', 'local-jwt-refresh-secret-change-me', 'POSTGRES_PASSWORD: senha', 'requirepass 123456']) {
    assert.ok(!CODE.includes(bad), `literal no compose: ${bad}`);
  }
});

test('profile do banco embutido e depends_on opcional (Compose >= 2.20)', () => {
  assert.match(serviceBlock('postgres'), /profiles: \["embedded-db"\]/);
  assert.match(serviceBlock('backend'), /postgres:[\s\S]*?required: false/);
});

test('portas publicadas vêm do .env da raiz (com default)', () => {
  assert.match(serviceBlock('backend'), /"\$\{BACKEND_HOST_PORT:-8081\}:8081"/);
  assert.match(serviceBlock('frontend'), /"\$\{FRONTEND_HOST_PORT:-3001\}:3001"/);
});
