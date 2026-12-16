'use strict';

// Guardas da Fase: fim silencioso, falha do docker não vira "sem volume", contagem sem psql, legado (a)/(b).
// Rodar: node --test tests/guards.test.js   (ou junto com os demais arquivos de tests/)

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { EventEmitter } = require('events');

const { isolatedEnv } = require('./_isolate');
require('./_isolate').applyToProcess();
const setup = require('../setup.js');

const ROOT = path.join(__dirname, '..');
const MISSING_DOCKER = path.join(__dirname, 'nao-existe-docker-xyz.exe');

/* ---------------------------------------------- 1. fim silencioso */

test('guarda: beforeExit sem settle imprime interrupção e sai com 1', () => {
  const proc = new EventEmitter();
  const msgs = [];
  const guard = setup.installExitGuard(proc, (m) => msgs.push(m));
  proc.emit('beforeExit');
  assert.equal(proc.exitCode, 1);
  assert.deepEqual(msgs, [setup.INTERRUPTED_MSG]);
  assert.equal(guard.settled, true);
});

test('guarda: após settle(0), beforeExit e exit não imprimem nada e não mudam o código', () => {
  const proc = new EventEmitter();
  const msgs = [];
  const guard = setup.installExitGuard(proc, (m) => msgs.push(m));
  guard.settle(0);
  proc.emit('beforeExit');
  proc.emit('exit', 0);
  assert.equal(proc.exitCode, 0);
  assert.deepEqual(msgs, []);
});

test('filho real: promessa pendente sem handles termina com exit 1 e a mensagem (nunca 0 silencioso)', () => {
  const code = [
    `const { installExitGuard, INTERRUPTED_MSG } = require(${JSON.stringify(path.join(ROOT, 'setup.js'))});`,
    'installExitGuard(process, (m) => process.stderr.write(m));',
    'new Promise(() => {}); // nada pendente: o loop esvazia',
  ].join('\n');
  const r = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', env: isolatedEnv() });
  assert.equal(r.status, 1, 'exit code deve ser 1');
  assert.ok(r.stderr.includes('setup interrompido inesperadamente'), 'mensagem presente');
});

test('filho real: fluxo que conclui com settle(0) sai com 0 e sem mensagem', () => {
  const code = [
    `const { installExitGuard } = require(${JSON.stringify(path.join(ROOT, 'setup.js'))});`,
    'const g = installExitGuard(process, (m) => process.stderr.write(m));',
    'Promise.resolve(0).then((c) => g.settle(c));',
  ].join('\n');
  const r = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', env: isolatedEnv() });
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
});

/* ---------------------------------- 2. docker com falha não vira "sem volume" */

test('volumeExists: docker inacessível/binário ausente lança SetupError (não devolve false)', () => {
  setup.setDockerForTest(MISSING_DOCKER);
  try {
    assert.throws(() => setup.volumeExists('pratichat_postgres-data'), (e) => e instanceof setup.SetupError
      && /não consegui verificar o volume/.test(e.message));
  } finally {
    setup.setDockerForTest('docker');
  }
});

test('countCoreRows: falha do docker devolve count null (decideSeed => nao-verificado)', () => {
  setup.setDockerForTest(MISSING_DOCKER);
  try {
    const c = setup.countCoreRows({});
    assert.equal(c.count, null);
    assert.ok(c.error && c.error.length > 0, 'erro explicado');
    assert.equal(setup.decideSeed(c), 'nao-verificado');
  } finally {
    setup.setDockerForTest('docker');
  }
});

/* ---------------------------------------- 3. legado (a)/(b) */

test('legado com volume: padrão é (a) manter', () => {
  assert.equal(setup.defaultSecurityPolicy(true), 'keep');
  assert.equal(setup.defaultSecurityPolicy(false), 'rotate');
});

test('legado interativo: Enter aceita (a) e pergunta aparece', async () => {
  const io = {
    interactive: true,
    prompts: [],
    readLine: async (p) => { io.prompts.push(p); return ''; },
    yesNo: async () => false,
  };
  const sec = { insecure: [], dbPublic: [], missing: ['JWT_SECRET'], needsDecision: true };
  const policy = await setup.decideSecurityPolicy(io, sec, true);
  assert.equal(policy, 'keep');
  assert.ok(io.prompts.some((p) => /\(a\) manter valores legados \[padrão\]/.test(p)), 'pergunta (a)/(b) com padrão (a)');
});

/* ---------------------------------------- 4. mensagens */

test('mensagem "e-mail já existe" não é repetida pelo setup (só o script imprime)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'setup.js'), 'utf8');
  assert.ok(!/^\s*2: 'e-mail já existe/m.test(src), 'sem entrada 2 duplicada no mapa');
  assert.match(src, /if \(r\.status !== 2\) out\(/);
});

test('contagem e listagem pelo backend: nenhum psql com aspas no argv do setup', () => {
  const src = fs.readFileSync(path.join(ROOT, 'setup.js'), 'utf8');
  const fn = src.slice(src.indexOf('function countCoreRows'), src.indexOf('// Só semeia'));
  assert.ok(!/psql/.test(fn), 'countCoreRows sem psql');
  assert.ok(!/"Users"|"Companies"/.test(fn), 'sem aspas duplas no SQL');
  const src2 = fs.readFileSync(path.join(ROOT, 'backend', 'src', 'scripts', 'setupAdmin.ts'), 'utf8');
  assert.match(src2, /CREATE_ADMIN_COUNT/);
  assert.match(src2, /CONTAGEM=/);
});
