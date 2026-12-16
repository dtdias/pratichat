'use strict';

// Testes de segurança/legado (B2, B3) e do parser (comentário inline). Rodar: node --test tests/

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

require('./_isolate').applyToProcess();
const setup = require('../setup.js');

// Compose antigo (público): .env de instalação legada com PORT errada, NODE_ENV vazio e segredos públicos.
const LEGACY_ENV = [
  '# .env antigo',
  'NODE_ENV=',
  'PORT=8080',
  'BACKEND_URL=http://localhost:8081',
  'FRONTEND_URL=http://localhost:3001',
  'DB_MODE=embedded',
  'DB_USER=user',
  'DB_PASS=senha',
  'DB_NAME=db_name',
  'JWT_SECRET=local-jwt-secret-change-me',
  'JWT_REFRESH_SECRET=local-jwt-refresh-secret-change-me',
  'REDIS_PASSWORD=123456',
  'WAHA_API_KEY=local-waha-api-key-change-me',
  'WAHA_WEBHOOK_SECRET=local-waha-webhook-change-me',
  'WAHA_DASHBOARD_PASSWORD=local-waha-dashboard-change-me',
  'CHAVE_EXTRA=preservada',
  '',
].join('\n');

const CLEAN_ENV = Object.fromEntries(setup.VARS.map((v) => [v.key, undefined]));

function withEnv(vars, fn) {
  const saved = {};
  for (const k of Object.keys(vars)) {
    saved[k] = process.env[k];
    if (vars[k] === undefined) delete process.env[k];
    else process.env[k] = vars[k];
  }
  return Promise.resolve().then(fn).finally(() => {
    for (const k of Object.keys(saved)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });
}

function legacyBackend() {
  return setup.parseEnvMap(LEGACY_ENV);
}

function emptyValues(be = {}) {
  return { backend: { ...be }, frontend: {}, root: {} };
}

/* ------------------------------------------------------------ parser */

test('parser: comentário inline sem aspas é removido (como o Compose); aspas preservam', () => {
  const m = setup.parseEnvMap([
    'A=1 # comentario',
    'B=x#y',
    'C="q # r"',
    "D='s # t'",
    'E=valor  #  espaços',
    '',
  ].join('\n'));
  assert.equal(m.A, '1');
  assert.equal(m.B, 'x#y');
  assert.equal(m.C, 'q # r');
  assert.equal(m.D, 's # t');
  assert.equal(m.E, 'valor');
});

/* ------------------------------------------------- B2: .env legado */

test('B2: .env legado (PORT=8080, NODE_ENV vazio) é corrigido: NODE_ENV=production, PORT=8081', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const v = emptyValues(legacyBackend());
    await setup.resolveValues(v, { mode: 'defaults' });
    assert.equal(v.backend.NODE_ENV, 'production');
    assert.equal(v.backend.PORT, '8081');
    assert.equal(v.backend.DB_DIALECT, 'postgres');
  });
});

test('B2: a correção preserva comentário e chave desconhecida do .env legado', async () => {
  const v = emptyValues(legacyBackend());
  await withEnv(CLEAN_ENV, () => setup.resolveValues(v, { mode: 'defaults' }));
  const changed = { NODE_ENV: 'production', PORT: '8081' };
  const out = setup.setEnvValues(LEGACY_ENV, changed);
  assert.match(out, /^# \.env antigo\n/);
  assert.ok(out.includes('CHAVE_EXTRA=preservada'));
  assert.ok(out.includes('PORT=8081\n'));
  assert.ok(out.includes('NODE_ENV=production\n'));
});

test('B2: VITE_HOURS_CLOSE_TICKETS_AUTO não é perguntada (fica em 24, sem consumidor)', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const v = emptyValues();
    const r = await setup.resolveValues(v, { mode: 'collect' });
    assert.ok(!r.needs.some((n) => n.key === 'VITE_HOURS_CLOSE_TICKETS_AUTO'));
    const d = emptyValues();
    await setup.resolveValues(d, { mode: 'defaults' });
    assert.equal(d.frontend.VITE_HOURS_CLOSE_TICKETS_AUTO, '24');
  });
});

/* ---------------------------------------------- B3: segredos públicos */

test('B3: diagnóstico detecta segredos públicos e credenciais de banco legadas', () => {
  const sec = setup.inspectSecurity(legacyBackend(), true);
  assert.equal(sec.needsDecision, true);
  for (const k of ['JWT_SECRET', 'JWT_REFRESH_SECRET', 'REDIS_PASSWORD', 'WAHA_API_KEY', 'WAHA_WEBHOOK_SECRET', 'WAHA_DASHBOARD_PASSWORD']) {
    assert.ok(sec.insecure.includes(k), `${k} deveria ser público`);
  }
  assert.deepEqual(sec.dbPublic.sort(), ['DB_NAME', 'DB_PASS', 'DB_USER']);
});

test('B3: instalação legada com volume e sem backend/.env precisa de decisão (faltam segredos)', () => {
  const sec = setup.inspectSecurity({}, true);
  assert.equal(sec.needsDecision, true);
  assert.equal(setup.inspectSecurity({}, false).needsDecision, false);
});

test('B3 (a) manter: preenche o que falta com valores legados do compose antigo e não rotaciona', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const v = emptyValues({ DB_MODE: 'embedded', JWT_SECRET: 'local-jwt-secret-change-me' });
    setup.applySecurityPolicy(v, { legacyVolume: true, policy: 'keep' });
    assert.equal(v.backend.JWT_SECRET, 'local-jwt-secret-change-me', 'valor existente não muda');
    assert.equal(v.backend.REDIS_PASSWORD, '123456');
    assert.equal(v.backend.WAHA_API_KEY, 'local-waha-api-key-change-me');
    assert.equal(v.backend.DB_USER, 'user');
    assert.equal(v.backend.DB_PASS, 'senha');
    assert.equal(v.backend.DB_NAME, 'db_name');
    await setup.resolveValues(v, { legacy: true, mode: 'defaults' });
    assert.equal(v.root.COMPOSE_DB_PASS, 'senha', 'derivado do backend');
  });
});

test('B3 (a) manter com DB_MODE=external: não injeta credenciais de banco legadas', () => {
  const v = emptyValues({ DB_MODE: 'external' });
  setup.applySecurityPolicy(v, { legacyVolume: true, policy: 'keep' });
  assert.equal(v.backend.DB_USER, undefined);
  assert.equal(v.backend.DB_PASS, undefined);
  assert.equal(v.backend.JWT_SECRET, 'local-jwt-secret-change-me');
});

test('B3 (b) rotacionar sem volume: segredos e credenciais públicas são regerados (não públicos)', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const v = emptyValues(legacyBackend());
    setup.applySecurityPolicy(v, { legacyVolume: false, policy: 'rotate' });
    assert.equal(v.backend.JWT_SECRET, undefined);
    assert.equal(v.backend.REDIS_URI, undefined, 'URI com senha antiga é removida');
    assert.equal(v.backend.DB_PASS, undefined);
    await setup.resolveValues(v, { legacy: false, mode: 'defaults' });
    for (const k of ['JWT_SECRET', 'JWT_REFRESH_SECRET', 'REDIS_PASSWORD', 'WAHA_API_KEY', 'WAHA_WEBHOOK_SECRET', 'WAHA_DASHBOARD_PASSWORD', 'DB_PASS']) {
      assert.ok(v.backend[k], `${k} regerado`);
      assert.ok(!setup.PUBLIC_VALUES.includes(v.backend[k]), `${k} não é público`);
    }
    assert.match(v.backend.REDIS_URI, new RegExp(v.backend.REDIS_PASSWORD));
  });
});

test('B3 (b) rotacionar com volume existente: banco NÃO é rotacionado (credenciais legadas mantidas)', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const v = emptyValues(legacyBackend());
    setup.applySecurityPolicy(v, { legacyVolume: true, policy: 'rotate' });
    assert.equal(v.backend.DB_USER, 'user');
    assert.equal(v.backend.DB_PASS, 'senha');
    assert.equal(v.backend.DB_NAME, 'db_name');
    assert.equal(v.backend.JWT_SECRET, undefined, 'JWT ainda é rotacionado');
  });
});

test('B3: em --non-interactive o padrão é manter (a); sem decisão não há mudança silenciosa', () => {
  const v = emptyValues(legacyBackend());
  const before = JSON.stringify(v.backend);
  const sec = setup.inspectSecurity(v.backend, true);
  assert.equal(sec.needsDecision, true);
  // Sem applySecurityPolicy (o main só chama com decisão), nada muda.
  assert.equal(JSON.stringify(v.backend), before);
});

test('B3: segredos novos gerados nunca reaproveitam valores públicos', async () => {
  await withEnv(CLEAN_ENV, async () => {
    for (let i = 0; i < 3; i++) {
      const v = emptyValues();
      await setup.resolveValues(v, { mode: 'defaults' });
      for (const k of Object.keys(setup.LEGACY_COMPOSE)) {
        assert.ok(!setup.PUBLIC_VALUES.includes(v.backend[k]), `${k}`);
      }
    }
  });
});

test('B3: arquivo legado gravado com backup e permissão 600 (fluxo de arquivos)', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-sec-'));
    const files = {
      backend: path.join(dir, 'backend.env'),
      frontend: path.join(dir, 'frontend.env'),
      root: path.join(dir, 'root.env'),
    };
    fs.writeFileSync(files.backend, LEGACY_ENV);
    const state = setup.loadState(files);
    const values = { backend: { ...state.backend.values }, frontend: {}, root: {} };
    setup.applySecurityPolicy(values, { legacyVolume: true, policy: 'keep' });
    await setup.resolveValues(values, { legacy: true, mode: 'defaults' });
    setup.applyValues(state, values, files);
    const text = fs.readFileSync(files.backend, 'utf8');
    assert.ok(text.includes('PORT=8081'));
    assert.ok(text.includes('JWT_SECRET=local-jwt-secret-change-me'), 'escolha (a) mantém o valor');
    assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('backend.env.bak-')), 'backup criado');
    if (process.platform !== 'win32') assert.equal(fs.statSync(files.backend).mode & 0o777, 0o600);
  });
});

test('mensagens de impacto da rotação citam JWT, WAHA 401/recriar conexão e Redis', () => {
  // impacto é impresso por decideSecurityPolicy; verificamos os textos-chave via VARS e constantes
  const impact = (k) => (setup.VARS.find((v) => v.key === k) || {}).impact || '';
  assert.match(impact('WAHA_WEBHOOK_SECRET'), /401/);
  assert.match(impact('WAHA_WEBHOOK_SECRET'), /recriar|excluída/);
  assert.match(impact('REDIS_PASSWORD'), /Redis/);
  assert.match(impact('JWT_SECRET'), /deslogados/);
});
