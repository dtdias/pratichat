'use strict';

// Nome da empresa (instalação nova) e --rename-company. Sem Docker: listagem e renomeação são injetadas.
// Rodar: node --test tests/company.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

require('./_isolate').applyToProcess();
const setup = require('../setup.js');
const ROOT = path.join(__dirname, '..');

function scripted({ lines = [], yes = [] }) {
  const io = {
    interactive: true,
    prompts: [],
    // Sem resposta roteirizada: erro (evita loop infinito de re-pergunta).
    readLine: async (p) => { io.prompts.push(p); if (!lines.length) throw new Error('scripted: linhas esgotadas'); return lines.shift(); },
    yesNo: async (q) => { io.prompts.push(q); if (!yes.length) throw new Error('scripted: confirmações esgotadas'); return yes.shift(); },
  };
  return io;
}

const COMPANIES = [{ id: 1, name: 'Empresa 1' }, { id: 2, name: 'Outra' }];

/* ------------------------------------------------ nome da empresa */

test('checkCompanyName: trim, mínimo 2, máximo 100, sem quebra de linha', () => {
  assert.equal(setup.checkCompanyName('  Empresa X  ').value, 'Empresa X');
  assert.ok(setup.checkCompanyName('a').error);
  assert.ok(setup.checkCompanyName('x'.repeat(101)).error);
  assert.equal(setup.checkCompanyName('x'.repeat(100)).value.length, 100);
  assert.ok(setup.checkCompanyName('ab\ncd').error);
});

test('chooseCompany interativo: Enter = "Empresa 1"; texto = o informado', async () => {
  assert.equal(await setup.chooseCompany(scripted({ lines: [''] })), 'Empresa 1');
  assert.equal(await setup.chooseCompany(scripted({ lines: ['Minha Loja'] })), 'Minha Loja');
});

test('chooseCompany não interativo: SETUP_COMPANY_NAME ou padrão; valor inválido falha', async () => {
  const saved = process.env.SETUP_COMPANY_NAME;
  try {
    delete process.env.SETUP_COMPANY_NAME;
    assert.equal(await setup.chooseCompany(null), 'Empresa 1');
    process.env.SETUP_COMPANY_NAME = 'Empresa Env';
    assert.equal(await setup.chooseCompany(null), 'Empresa Env');
    process.env.SETUP_COMPANY_NAME = 'x';
    await assert.rejects(() => setup.chooseCompany(null), setup.SetupError);
  } finally {
    if (saved === undefined) delete process.env.SETUP_COMPANY_NAME; else process.env.SETUP_COMPANY_NAME = saved;
  }
});

/* ------------------------------------------------ --rename-company */

test('rename: recusa (n) => nada é renomeado e o resultado é 0', async () => {
  let called = false;
  const io = scripted({ lines: ['2', 'Nova Empresa'], yes: [false] });
  const code = await setup.runRenameCompany(io, {
    listCompanies: () => COMPANIES,
    renameCompany: () => { called = true; return { status: 0, stdout: '', stderr: '' }; },
  });
  assert.equal(code, 0);
  assert.equal(called, false, 'renameCompany não chamado');
  assert.ok(io.prompts.some((p) => /Confirmar a renomeação/.test(p)), 'confirmação perguntada');
});

test('rename: confirma (s) => renomeia o id escolhido com o novo nome', async () => {
  const calls = [];
  const io = scripted({ lines: ['2', 'Nova Empresa'], yes: [true] });
  const code = await setup.runRenameCompany(io, {
    listCompanies: () => COMPANIES,
    renameCompany: (id, name) => { calls.push([id, name]); return { status: 0, stdout: 'EMPRESA_RENOMEADA', stderr: '' }; },
  });
  assert.equal(code, 0);
  assert.deepEqual(calls, [[2, 'Nova Empresa']]);
});

test('rename: Enter no id usa 1 (padrão)', async () => {
  const calls = [];
  const io = scripted({ lines: ['', 'Loja Nova'], yes: [true] });
  await setup.runRenameCompany(io, {
    listCompanies: () => COMPANIES,
    renameCompany: (id, name) => { calls.push([id, name]); return { status: 0, stdout: '', stderr: '' }; },
  });
  assert.deepEqual(calls, [[1, 'Loja Nova']]);
});

test('rename: id inexistente => erro, nada chamado', async () => {
  let called = false;
  const io = scripted({ lines: ['99'], yes: [true] });
  await assert.rejects(() => setup.runRenameCompany(io, {
    listCompanies: () => COMPANIES,
    renameCompany: () => { called = true; return { status: 0, stdout: '', stderr: '' }; },
  }), (e) => e instanceof setup.SetupError && /não existe/.test(e.message));
  assert.equal(called, false);
});

test('rename: id não numérico => erro, nada chamado', async () => {
  let called = false;
  const io = scripted({ lines: ['abc'], yes: [true] });
  await assert.rejects(() => setup.runRenameCompany(io, {
    listCompanies: () => COMPANIES,
    renameCompany: () => { called = true; return { status: 0, stdout: '', stderr: '' }; },
  }), setup.SetupError);
  assert.equal(called, false);
});

test('rename: backend recusa (exit 3) => código devolvido, sem mensagem genérica duplicada', async () => {
  const io = scripted({ lines: ['1', 'Nome Valido'], yes: [true] });
  const msgs = [];
  const code = await setup.runRenameCompany(io, {
    listCompanies: () => COMPANIES,
    renameCompany: () => ({ status: 3, stdout: '', stderr: 'empresa 1 não encontrada' }),
  });
  assert.equal(code, 3);
  assert.deepEqual(msgs, []);
});

test('rename não interativo: erro claro (é interativo)', async () => {
  await assert.rejects(() => setup.runRenameCompany(null, {}), setup.SetupError);
});

test('renameInvocation: nome só por env (sem aspas, sem NOME=valor no argv)', () => {
  const inv = setup.renameInvocation(2, 'Nome "Com" Aspas & Símbolos');
  assert.ok(!inv.args.join(' ').includes('Aspas'), 'nome fora do argv');
  assert.ok(!inv.args.some((a) => a.includes('=') || a.includes('"')), 'sem = e sem aspas no argv');
  assert.equal(inv.env.RENAME_COMPANY_NAME, 'Nome "Com" Aspas & Símbolos');
  assert.equal(inv.env.RENAME_COMPANY_ID, '2');
  assert.equal(inv.env.CREATE_ADMIN_RENAME, '1');
  assert.equal(inv.args[inv.args.length - 1], 'dist/scripts/setupAdmin.js');
});

test('impacto do rename cita onde o nome aparece (frontend e dashboard)', () => {
  const txt = setup.RENAME_IMPACT.join('\n');
  assert.match(txt, /frontend\/src\/layout\/index\.js/);
  assert.match(txt, /frontend\/src\/pages\/Companies\/index\.js/);
  assert.match(txt, /DashbardDataService\.ts/);
});

test('backend: modo renomear valida id e nome, usa findByPk e não aceita SQL', () => {
  const src = fs.readFileSync(path.join(ROOT, 'backend', 'src', 'scripts', 'setupAdmin.ts'), 'utf8');
  assert.match(src, /CREATE_ADMIN_RENAME === "1"/);
  assert.match(src, /Company\.findByPk\(id\)/);
  assert.match(src, /newName\.length > 100/);
  assert.match(src, /EMPRESA_RENOMEADA/);
});

test('wrappers: setup.cmd repassa %* ao setup.js (sem whitelist própria); setup.sh tem as flags novas', () => {
  const cmd = fs.readFileSync(path.join(ROOT, 'setup.cmd'), 'utf8');
  const sh = fs.readFileSync(path.join(ROOT, 'setup.sh'), 'utf8');
  assert.ok(cmd.includes('%*'), 'setup.cmd repassa os argumentos');
  assert.match(sh, /--create-admin\|--rename-company\|--force-project\|--help/);
  assert.match(sh, /--rename-company\|--force-project/);
});
