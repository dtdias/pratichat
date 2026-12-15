'use strict';

// Entrada oculta (aviso de senha visível), campos do admin criado pelo setupAdmin.ts e texto da opção super.
// Rodar: node --test tests/security_input.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { PassThrough } = require('stream');

const setup = require('../setup.js');
const ROOT = path.join(__dirname, '..');

/* ------------------------------------------- 3. aviso de senha visível */

test('plainSecretWarning: sem terminal => aviso de senha visível (modo container)', () => {
  const w = setup.plainSecretWarning({ terminal: false, canMute: false });
  assert.match(w, /FICARÁ VISÍVEL/);
  assert.match(w, /modo container/);
});

test('plainSecretWarning: terminal com API de mascaramento => sem aviso', () => {
  assert.equal(setup.plainSecretWarning({ terminal: true, canMute: true }), null);
});

test('plainSecretWarning: terminal SEM rl._writeToOutput => avisa (não falha em silêncio)', () => {
  const w = setup.plainSecretWarning({ terminal: true, canMute: false });
  assert.match(w, /não permite ocultar a senha/);
  assert.match(w, /FICARÁ VISÍVEL/);
});

test('createIO sem terminal: aviso sai uma vez, antes do primeiro prompt de senha', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let captured = '';
  output.on('data', (d) => { captured += d.toString(); });
  const io = setup.createIO({ input, output, terminal: false });
  const p1 = io.askSecret('Senha 1: ');
  input.write('Segredo-Um-2026\n');
  assert.equal(await p1, 'Segredo-Um-2026');
  const p2 = io.askSecret('Senha 2: ');
  input.write('Segredo-Dois-2026\n');
  assert.equal(await p2, 'Segredo-Dois-2026');
  const count = captured.split('FICARÁ VISÍVEL').length - 1;
  assert.equal(count, 1, 'aviso exatamente uma vez');
  assert.ok(captured.indexOf('FICARÁ VISÍVEL') < captured.indexOf('Senha 1: '), 'aviso antes do primeiro prompt');
  assert.ok(!captured.includes('Segredo-Um-2026'), 'senha não ecoada');
  io.close();
});

test('setup.cmd (container) avisa antes de docker run', () => {
  const src = fs.readFileSync(path.join(ROOT, 'setup.cmd'), 'utf8');
  const warn = src.indexOf('a senha digitada FICARA VISIVEL');
  const run = src.indexOf('docker run --rm -i');
  assert.ok(warn > 0 && run > warn, 'aviso impresso antes do docker run -i');
});

/* ------------------------------------------- 4. campos do admin = CreateUserService */

test('setupAdmin.ts cria com os mesmos campos do CreateUserService (allTicket, whatsappId, filas)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'backend', 'src', 'scripts', 'setupAdmin.ts'), 'utf8');
  assert.match(src, /allTicket: "desabled"/, 'padrão de allTicket da interface/migration');
  assert.match(src, /whatsappId: null/);
  assert.match(src, /user\.\$set\("queues", \[\]\)/, 'sem filas, como a interface');
  assert.match(src, /\.\.\.\(isSuper \? \{ super: true \} : \{\}\)/, 'super só quando verdadeiro');
  assert.match(src, /profile: "admin"/);
  assert.match(src, /await user\.reload\(\)/);
});

test('texto da opção super cita criar e apagar empresas', () => {
  const src = fs.readFileSync(path.join(ROOT, 'setup.js'), 'utf8');
  assert.match(src, /criar e apagar empresas/);
});
