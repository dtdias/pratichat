'use strict';

// setup.cmd (Windows): wrapper mínimo. Checagens de estrutura (sem executar nada) e dois spawns com
// argumento inocente (--help, e um PATH sem node) sobre uma CÓPIA em diretório temporário.
// Rodar: node --test tests/wrapper.test.js

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { isolatedEnv } = require('./_isolate');

const ROOT = path.join(__dirname, '..');
const isWin = process.platform === 'win32';
const src = fs.readFileSync(path.join(ROOT, 'setup.cmd'), 'latin1');

test('setup.cmd é curto (até 12 linhas) e em CRLF', () => {
  const lf = src.split('\n').length - 1;
  const crlf = src.split('\r\n').length - 1;
  assert.equal(lf, crlf, 'todas as quebras são CRLF');
  assert.ok(crlf <= 12, `linhas: ${crlf}`);
});

test('setup.cmd checa o node e repassa os argumentos ao setup.js', () => {
  assert.ok(src.includes('node "%~dp0setup.js" %*'), 'chamada do setup.js presente');
  assert.ok(src.includes('where node'), 'checa node no PATH');
});

// Cópia do wrapper + setup.js num diretório temporário (o repo real nunca é alvo de execução).
function makeCopy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-wrap-'));
  fs.copyFileSync(path.join(ROOT, 'setup.cmd'), path.join(dir, 'setup.cmd'));
  fs.copyFileSync(path.join(ROOT, 'setup.js'), path.join(dir, 'setup.js'));
  return path.join(dir, 'setup.cmd');
}

test('setup.cmd --help (cópia): roda o setup.js e mostra a ajuda, sem pausa', { skip: !isWin }, () => {
  const cmd = makeCopy();
  const nodeDir = path.dirname(process.execPath);
  const env = isolatedEnv({ PATH: `${nodeDir};${process.env.SystemRoot || 'C:\\Windows'}\\System32` });
  const r = spawnSync('cmd.exe', ['/d', '/c', `"${cmd}" --help`], {
    env, encoding: 'utf8', input: '', timeout: 60000, windowsVerbatimArguments: true,
  });
  assert.equal(r.status, 0, `stderr=${r.stderr}`);
  assert.ok(r.stdout.includes('Uso:'), 'ajuda impressa');
  assert.ok(r.stdout.includes('COMPOSE_PROJECT_NAME'), 'ajuda cita COMPOSE_PROJECT_NAME');
  assert.ok(!r.stdout.includes('Pressione Enter'), 'com argumentos não pausa');
});

test('setup.cmd sem node no PATH: mensagem clara e exit 1', { skip: !isWin }, () => {
  const cmd = makeCopy();
  const env = isolatedEnv({ PATH: `${process.env.SystemRoot || 'C:\\Windows'}\\System32` });
  const r = spawnSync('cmd.exe', ['/d', '/c', `"${cmd}" --help`], {
    env, encoding: 'utf8', input: '', timeout: 60000, windowsVerbatimArguments: true,
  });
  assert.equal(r.status, 1);
  assert.ok(r.stdout.includes('Node 18+ nao encontrado'), 'mensagem de node ausente');
});
