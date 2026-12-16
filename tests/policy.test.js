'use strict';

// Rodada 2: parada do postgres só após validação+confirmação; padrão (a)/(b) por volume;
// aceite persistido; limpeza de chaves antigas da raiz. Rodar: node --test tests/

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

require('./_isolate').applyToProcess();
const setup = require('../setup.js');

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

const LEGACY_BE = {
  DB_MODE: 'embedded', DB_USER: 'user', DB_PASS: 'senha', DB_NAME: 'db_name',
  JWT_SECRET: 'local-jwt-secret-change-me', REDIS_PASSWORD: '123456',
  WAHA_API_KEY: 'local-waha-api-key-change-me',
};

/* ------------------------------------------------ 1. parada do postgres */

function fakeIO(confirm) {
  return {
    interactive: true,
    readLine: async () => '',
    yesNo: async () => { /* registrado via deps.log */ return confirm; },
  };
}

function extValues() {
  return {
    backend: { DB_MODE: 'external', DB_HOST: 'h.exemplo', DB_PORT: '5432', DB_NAME: 'n', DB_USER: 'u', DB_PASS: 'p' },
    frontend: {},
    root: { BACKEND_HOST_PORT: '8081' },
  };
}

function mockDeps(log, { migrationsOk = true, checkOk = true } = {}) {
  return {
    checkExternalDb: () => { log.push('check'); return { ok: checkOk, step: 'x', detail: '' }; },
    stopEmbeddedDb: () => { log.push('stop'); },
    composeConfig: () => { log.push('config'); return { status: 0, stderr: '' }; },
    composeUp: () => { log.push('up'); return true; },
    waitBackend: async () => { log.push('wait'); return false; },
    migrationsOk,
  };
}

test('ordem: recusa das migrations => nunca para o postgres nem sobe o compose', async () => {
  const log = [];
  const io = { ...fakeIO(false), yesNo: async (q) => { log.push('confirm'); return false; } };
  const code = await setup.bringUp(io, extValues(), 'embedded', mockDeps(log));
  assert.equal(code, 1);
  assert.deepEqual(log, ['check', 'confirm']);
});

test('ordem: falha de validação do banco externo => não para o postgres', async () => {
  const log = [];
  const io = { ...fakeIO(false), readLine: async () => 's', yesNo: async () => false };
  const code = await setup.bringUp(io, extValues(), 'embedded', mockDeps(log, { checkOk: false }));
  assert.equal(code, 1);
  assert.ok(!log.includes('stop') && !log.includes('up'));
});

test('ordem: após validação e confirmação, para o postgres imediatamente antes do up', async () => {
  const log = [];
  const io = { ...fakeIO(true), yesNo: async () => { log.push('confirm'); return true; } };
  const code = await setup.bringUp(io, extValues(), 'embedded', mockDeps(log));
  assert.equal(code, 1, 'wait mockado falso');
  assert.deepEqual(log, ['check', 'confirm', 'config', 'stop', 'up', 'wait']);
});

test('ordem: sem troca de embutido (prevMode external) não há parada', async () => {
  const log = [];
  const io = { ...fakeIO(true), yesNo: async () => true };
  await setup.bringUp(io, extValues(), 'external', mockDeps(log));
  assert.ok(!log.includes('stop'));
});

test('ordem: modo embutido nunca chama a parada', async () => {
  const log = [];
  const v = { backend: { DB_MODE: 'embedded', DB_USER: 'pratichat' }, frontend: {}, root: { BACKEND_HOST_PORT: '8081' } };
  await setup.bringUp(fakeIO(true), v, 'embedded', mockDeps(log));
  assert.deepEqual(log, ['config', 'up', 'wait']);
});

/* --------------------------------------------- 2. padrão por volume */

test('padrão (a) só com volume legado; sem volume o padrão é (b)', () => {
  assert.equal(setup.defaultSecurityPolicy(true), 'keep');
  assert.equal(setup.defaultSecurityPolicy(false), 'rotate');
});

test('não interativo sem volume: rotaciona automaticamente (b)', async () => {
  const sec = setup.inspectSecurity({ ...LEGACY_BE }, false);
  const policy = await setup.decideSecurityPolicy(null, sec, false);
  assert.equal(policy, 'rotate');
});

test('não interativo com volume: mantém (a) com aviso', async () => {
  const sec = setup.inspectSecurity({ ...LEGACY_BE }, true);
  assert.equal(await setup.decideSecurityPolicy(null, sec, true), 'keep');
});

test('interativo sem volume: Enter escolhe (b) e ainda exige confirmação', async () => {
  const sec = setup.inspectSecurity({ ...LEGACY_BE }, false);
  let asked = 0;
  const io = { readLine: async () => '', yesNo: async () => { asked++; return true; } };
  assert.equal(await setup.decideSecurityPolicy(io, sec, false), 'rotate');
  assert.equal(asked, 1);
  const io2 = { readLine: async () => '', yesNo: async () => false };
  assert.equal(await setup.decideSecurityPolicy(io2, sec, false), 'keep', 'recusou a rotação: mantém');
});

test('interativo com volume: Enter escolhe (a) sem confirmação extra', async () => {
  const sec = setup.inspectSecurity({ ...LEGACY_BE }, true);
  let asked = 0;
  const io = { readLine: async () => '', yesNo: async () => { asked++; return true; } };
  assert.equal(await setup.decideSecurityPolicy(io, sec, true), 'keep');
  assert.equal(asked, 0);
});

test('rotação sem volume regera JWT e credenciais de banco legadas', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const v = { backend: { ...LEGACY_BE, DB_MODE: 'embedded' }, frontend: {}, root: {} };
    setup.applySecurityPolicy(v, { legacyVolume: false, policy: 'rotate' });
    await setup.resolveValues(v, { legacy: false, mode: 'defaults' });
    assert.notEqual(v.backend.JWT_SECRET, 'local-jwt-secret-change-me');
    assert.notEqual(v.backend.DB_PASS, 'senha');
    assert.equal(v.backend.DB_USER, 'pratichat');
  });
});

test('modo externo: credenciais de banco do usuário não contam como legadas', () => {
  const sec = setup.inspectSecurity({ DB_MODE: 'external', DB_USER: 'user', DB_PASS: 'senha', DB_NAME: 'db_name' }, false);
  assert.deepEqual(sec.dbPublic, []);
  assert.equal(sec.needsDecision, false);
});

/* ------------------------------------------------ 3. aceite persistido */

test('aceite grava LEGACY_SECRETS_ACCEPTED=true com comentário explicativo acima', () => {
  const out = setup.setEnvValues('A=1\n', { LEGACY_SECRETS_ACCEPTED: 'true' }, setup.KEY_COMMENTS);
  const lines = out.split('\n');
  const i = lines.findIndex((l) => l === 'LEGACY_SECRETS_ACCEPTED=true');
  assert.ok(i > 0, 'chave gravada');
  assert.match(lines[i - 1], /^# Aceite explícito/);
});

test('arquivo novo também traz o comentário do aceite quando a chave existe', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const v = { backend: { LEGACY_SECRETS_ACCEPTED: 'true', NODE_ENV: 'production' }, frontend: {}, root: {} };
    const text = setup.renderNewFile('backend', v.backend);
    assert.match(text, /# Aceite explícito[^\n]*\nLEGACY_SECRETS_ACCEPTED=true/);
  });
});

test('LEGACY_SECRETS_ACCEPTED nunca é perguntada (passiva)', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const v = { backend: {}, frontend: {}, root: {} };
    const r = await setup.resolveValues(v, { mode: 'collect' });
    assert.ok(!r.needs.some((n) => n.key === 'LEGACY_SECRETS_ACCEPTED'));
    assert.equal(v.backend.LEGACY_SECRETS_ACCEPTED, undefined);
  });
});

/* -------------------------------------- 4. raiz: prefixos e chaves antigas */

test('stripEnvKeys remove as chaves antigas da raiz e mantém COMPOSE_*', () => {
  const text = 'COMPOSE_PROFILES=embedded-db\nDB_USER=user\nDB_PASS=x\nCOMPOSE_DB_USER=user\nBACKEND_HOST_PORT=8081\n';
  const out = setup.stripEnvKeys(text, setup.LEGACY_ROOT_KEYS);
  assert.ok(!/^DB_USER=/m.test(out) && !/^DB_PASS=/m.test(out));
  assert.ok(/^COMPOSE_DB_USER=user$/m.test(out));
  assert.ok(/^BACKEND_HOST_PORT=8081$/m.test(out));
});

test('regravar a raiz remove DB_USER/DB_PASS antigos e grava COMPOSE_DB_USER/COMPOSE_DB_PASS', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-root-'));
    const files = {
      backend: path.join(dir, 'backend.env'), frontend: path.join(dir, 'frontend.env'), root: path.join(dir, 'root.env'),
    };
    fs.writeFileSync(files.backend, 'DB_MODE=embedded\nDB_USER=pratichat\nDB_PASS=abc123\nDB_NAME=pratichat\n');
    fs.writeFileSync(files.root, 'BACKEND_HOST_PORT=8081\nDB_USER=velho\nDB_PASS=velho\n');
    const state = setup.loadState(files);
    const values = { backend: { ...state.backend.values }, frontend: {}, root: { ...state.root.values } };
    await setup.resolveValues(values, { legacy: false, mode: 'defaults' });
    setup.applyValues(state, values, files);
    const root = fs.readFileSync(files.root, 'utf8');
    assert.ok(!/^DB_USER=/m.test(root) && !/^DB_PASS=/m.test(root), 'chaves antigas removidas');
    assert.match(root, /^COMPOSE_DB_USER=pratichat$/m);
    assert.match(root, /^COMPOSE_DB_PASS=abc123$/m);
    assert.match(root, /^BACKEND_HOST_PORT=8081$/m);
  });
});
