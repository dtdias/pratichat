'use strict';

// Teste-guarda: falha se algum teste puder resolver o projeto Docker "pratichat" (a instalação real).
// Rodar: node --test tests/isolation.test.js

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const iso = require('./_isolate');

const TESTS_DIR = __dirname;
const SELF = path.basename(__filename);
const HELPER = '_isolate.js';
const testFiles = fs.readdirSync(TESTS_DIR).filter((f) => f.endsWith('.test.js') && f !== SELF);

test('_isolate: projeto de teste tem prefixo e nunca é "pratichat"', () => {
  assert.ok(iso.TEST_PROJECT.startsWith(iso.TEST_PREFIX), iso.TEST_PROJECT);
  assert.notEqual(iso.TEST_PROJECT, 'pratichat');
});

test('_isolate: isolatedEnv recusa COMPOSE_PROJECT_NAME fora do prefixo de teste', () => {
  assert.throws(() => iso.isolatedEnv({ COMPOSE_PROJECT_NAME: 'pratichat' }), /ISOLAMENTO/);
  assert.throws(() => iso.isolatedEnv({ COMPOSE_PROJECT_NAME: '' }), /ISOLAMENTO/);
  assert.equal(iso.isolatedEnv().COMPOSE_PROJECT_NAME, iso.TEST_PROJECT);
});

test('_isolate: isolatedEnv remove variáveis perigosas herdadas', () => {
  const saved = { SETUP_ADMIN_EMAIL: process.env.SETUP_ADMIN_EMAIL, DOCKER_HOST: process.env.DOCKER_HOST };
  process.env.SETUP_ADMIN_EMAIL = 'x@y.z';
  process.env.DOCKER_HOST = 'tcp://perigo:2375';
  try {
    const env = iso.isolatedEnv();
    assert.equal(env.SETUP_ADMIN_EMAIL, undefined);
    assert.equal(env.DOCKER_HOST, undefined);
  } finally {
    for (const k of Object.keys(saved)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
});

test('filho com isolatedEnv resolve o projeto de teste (não pratichat)', () => {
  const code = `process.stdout.write(require(${JSON.stringify(path.join(TESTS_DIR, '..', 'setup.js'))}).PROJECT_NAME)`;
  const r = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', env: iso.isolatedEnv() });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, iso.TEST_PROJECT);
});

test('todo arquivo de teste que carrega setup.js isola o ambiente antes do require', () => {
  for (const f of testFiles) {
    const src = fs.readFileSync(path.join(TESTS_DIR, f), 'utf8');
    if (!/require\(['"]\.\.\/setup\.js['"]\)/.test(src)) continue;
    const i = src.indexOf("require('./_isolate').applyToProcess()");
    const j = src.search(/require\(['"]\.\.\/setup\.js['"]\)/);
    assert.ok(i >= 0 && i < j, `${f}: applyToProcess() deve vir antes de require('../setup.js')`);
  }
});

test('todo arquivo de teste que cria processo filho usa isolatedEnv ou applyToProcess', () => {
  for (const f of testFiles) {
    const src = fs.readFileSync(path.join(TESTS_DIR, f), 'utf8');
    if (!/spawnSync\(|spawn\(|execFileSync\(|execSync\(/.test(src)) continue;
    const ok = /isolatedEnv\(|applyToProcess\(/.test(src);
    assert.ok(ok, `${f}: cria processo filho sem isolamento de ambiente`);
  }
});

test('nenhum teste fixa COMPOSE_PROJECT_NAME com o valor pratichat', () => {
  for (const f of [...testFiles, HELPER]) {
    const src = fs.readFileSync(path.join(TESTS_DIR, f), 'utf8');
    assert.doesNotMatch(src, /COMPOSE_PROJECT_NAME\s*[:=]\s*['"]pratichat['"]/, f);
  }
});
