'use strict';

// Usuário administrador (banco novo e --create-admin), entrada oculta e wrappers.
// Rodar: node --test tests/setup.test.js tests/security.test.js tests/compose.test.js tests/policy.test.js tests/admin.test.js
// Senhas de teste são fictícias; nunca são impressas.

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PassThrough } = require('stream');
const { spawnSync } = require('child_process');

const setup = require('../setup.js');

const ROOT = path.join(__dirname, '..');
const TEST_PASS = 'Senha-Teste-Fict-2026';
const TEST_EMAIL = 'ana.teste@exemplo.local';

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

// IO de teste: respostas roteirizadas (readLine / askSecret / yesNoDefault).
function scriptedIO({ lines = [], secrets = [], defaults = [] }) {
  const calls = { yesNoDefault: [] };
  return {
    interactive: true,
    // Sem resposta roteirizada: erro (um loop de re-pergunta com '' travaria o teste sem timeout).
    readLine: async () => { if (!lines.length) throw new Error('scriptedIO: linhas esgotadas'); return lines.shift(); },
    askSecret: async () => { if (!secrets.length) throw new Error('scriptedIO: senhas esgotadas'); return secrets.shift(); },
    yesNoDefault: async (q, defYes) => { calls.yesNoDefault.push({ q, defYes }); return defaults.length ? defaults.shift() : defYes; },
    yesNo: async () => false,
    calls,
  };
}

/* -------------------------------------------- 1. invocações sem senha no argv */

test('seed sem admin customizado: só nomes por -e (inclusive SEED_COMPANY_NAME); sem SEED_ADMIN_* no env', () => {
  const inv = setup.seedInvocation(null, 'Empresa Sem Admin');
  assert.deepEqual(inv.args.slice(0, 3), ['compose', 'exec', '-T']);
  assert.ok(inv.args.includes('SEED_COMPANY_NAME'));
  assert.equal(inv.env.SEED_COMPANY_NAME, 'Empresa Sem Admin');
  assert.equal(inv.env.SEED_ADMIN_PASSWORD, undefined, 'sem senha no env');
  assert.ok(!inv.args.some((a) => a.includes('=')));
});

test('seed customizado: argv usa "-e NOME" sem valor e a senha só está no env do processo', () => {
  const admin = { name: 'Ana', email: TEST_EMAIL, password: TEST_PASS, company: 'Empresa X' };
  const inv = setup.seedInvocation(admin, admin.company);
  for (const n of setup.SEED_ENV_NAMES) {
    const i = inv.args.indexOf(n);
    assert.ok(i > 0 && inv.args[i - 1] === '-e', `-e ${n} presente como par`);
  }
  assert.ok(!inv.args.join(' ').includes(TEST_PASS), 'senha ausente do argv');
  assert.ok(!inv.args.some((a) => a.includes('=')), 'nenhum NOME=valor no argv');
  assert.equal(inv.env.SEED_ADMIN_PASSWORD, TEST_PASS, 'senha no env do processo');
  assert.equal(inv.env.SEED_COMPANY_NAME, 'Empresa X');
});

test('create-admin: argv sem senha; valores no env do processo', () => {
  const inv = setup.createAdminInvocation({ name: 'Beto', email: 'beto@exemplo.local', password: TEST_PASS, companyId: 2, super: true });
  assert.ok(!inv.args.join(' ').includes(TEST_PASS));
  assert.ok(!inv.args.some((a) => a.includes('=')));
  assert.equal(inv.env.CREATE_ADMIN_PASSWORD, TEST_PASS);
  assert.equal(inv.env.CREATE_ADMIN_SUPER, 'true');
  assert.equal(inv.env.CREATE_ADMIN_COMPANY_ID, '2');
  assert.deepEqual(inv.args.slice(-3), ['backend', 'node', 'dist/scripts/setupAdmin.js']);
});

/* ---------------------------------------------------- 2. validação */

test('senha: mínimo 8, recusa 123456 e quebra de linha', () => {
  assert.ok(setup.checkNewPassword('curta').error);
  assert.ok(setup.checkNewPassword('123456').error);
  assert.ok(setup.checkNewPassword('abc\ndefgh1').error);
  assert.equal(setup.checkNewPassword(TEST_PASS).value, TEST_PASS);
});

/* ----------------------------------- 3. banco novo: Sim / Não / env */

test('banco novo, interativo, Não: usuário padrão com aviso e padrão (S/n) = Sim', async () => {
  const io = scriptedIO({ defaults: [false] });
  const admin = await setup.chooseAdmin(io);
  assert.equal(admin, null);
  assert.equal(io.calls.yesNoDefault[0].defYes, true, 'padrão da pergunta é Sim');
});

test('banco novo, interativo, Sim: pergunta nome, e-mail, senha 2x (oculta) e empresa', async () => {
  const io = scriptedIO({
    defaults: [true],
    lines: ['', TEST_EMAIL, ''],          // nome (Enter=Admin), e-mail, empresa (Enter=Empresa 1)
    secrets: [TEST_PASS, TEST_PASS],
  });
  const admin = await setup.chooseAdmin(io);
  assert.deepEqual(admin, { name: 'Admin', email: TEST_EMAIL, password: TEST_PASS, company: 'Empresa 1' });
});

test('Sim: senhas não conferem => pede de novo; senha 123456 e curta são recusadas', async () => {
  const io = scriptedIO({
    defaults: [true],
    lines: ['Ana', TEST_EMAIL],
    secrets: ['123456', 'curta', TEST_PASS, 'Outra-Senha-2026', TEST_PASS, TEST_PASS],
  });
  const admin = await setup.chooseAdmin(io, 'Empresa Teste');
  assert.equal(admin.password, TEST_PASS);
  assert.equal(admin.company, 'Empresa Teste');
  assert.equal(admin.name, 'Ana');
});

test('Sim: e-mail inválido é recusado e pergunta de novo', async () => {
  const io = scriptedIO({ defaults: [true], lines: ['', 'sem-arroba', TEST_EMAIL, ''], secrets: [TEST_PASS, TEST_PASS] });
  const admin = await setup.chooseAdmin(io);
  assert.equal(admin.email, TEST_EMAIL);
});

test('não interativo com SETUP_ADMIN_EMAIL e SETUP_ADMIN_PASSWORD: cria com eles', async () => {
  await withEnv({ SETUP_ADMIN_EMAIL: TEST_EMAIL, SETUP_ADMIN_PASSWORD: TEST_PASS, SETUP_ADMIN_NAME: undefined, SETUP_COMPANY_NAME: undefined }, async () => {
    const admin = await setup.chooseAdmin(null);
    assert.deepEqual(admin, { name: 'Admin', email: TEST_EMAIL, password: TEST_PASS, company: 'Empresa 1' });
  });
});

test('não interativo sem SETUP_ADMIN_*: padrão admin@admin.com / 123456 (com aviso, sem senha aleatória)', async () => {
  await withEnv({ SETUP_ADMIN_EMAIL: undefined, SETUP_ADMIN_PASSWORD: undefined }, async () => {
    assert.equal(await setup.chooseAdmin(null), null);
  });
});

test('não interativo com só e-mail (sem senha): erro claro, não cria nada', async () => {
  await withEnv({ SETUP_ADMIN_EMAIL: TEST_EMAIL, SETUP_ADMIN_PASSWORD: undefined }, async () => {
    assert.throws(() => setup.adminFromEnv(process.env), setup.SetupError);
  });
});

test('não interativo com senha fraca no ambiente: erro, sem eco da senha', () => {
  const e = (() => { try { setup.adminFromEnv({ SETUP_ADMIN_EMAIL: TEST_EMAIL, SETUP_ADMIN_PASSWORD: '123456' }); return null; } catch (x) { return x; } })();
  assert.ok(e instanceof setup.SetupError);
  assert.ok(!e.message.includes('123456'), 'mensagem não ecoa a senha');
});

test('seeds leem SEED_* do ambiente com fallback para o padrão antigo', () => {
  const user = fs.readFileSync(path.join(ROOT, 'backend', 'src', 'database', 'seeds', '20200904070006-create-default-user.ts'), 'utf8');
  const company = fs.readFileSync(path.join(ROOT, 'backend', 'src', 'database', 'seeds', '20200904070005-create-default-company.ts'), 'utf8');
  assert.match(user, /process\.env\.SEED_ADMIN_PASSWORD \|\| "123456"/);
  assert.match(user, /process\.env\.SEED_ADMIN_EMAIL \|\| "admin@admin\.com"/);
  assert.match(user, /process\.env\.SEED_ADMIN_NAME \|\| "Admin"/);
  assert.match(company, /process\.env\.SEED_COMPANY_NAME \|\| "Empresa 1"/);
});

test('script --create-admin existe e recusa senha padrão e e-mail inválido sem tocar no banco', () => {
  const src = fs.readFileSync(path.join(ROOT, 'backend', 'src', 'scripts', 'setupAdmin.ts'), 'utf8');
  assert.match(src, /password === "123456"/);
  assert.match(src, /e-mail já existe/);
  assert.match(src, /profile: "admin"/);
  assert.match(src, /process\.exitCode = code/);
  assert.match(src, /CREATE_ADMIN_LIST/);
});

/* ------------------------------ 4. --create-admin: não interativo e erros */

test('--create-admin não interativo sem SETUP_ADMIN_*: erro claro', async () => {
  await withEnv({ SETUP_ADMIN_EMAIL: undefined, SETUP_ADMIN_PASSWORD: undefined }, async () => {
    await assert.rejects(() => setup.runCreateAdmin(null, { backend: {}, frontend: {}, root: {} }), setup.SetupError);
  });
});

/* ---------------------------------------- 5. persistência: senha fora dos arquivos */

test('nenhum arquivo gerado contém a senha de teste (valores e segredos)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-admin-'));
  const files = { backend: path.join(dir, 'b.env'), frontend: path.join(dir, 'f.env'), root: path.join(dir, 'r.env') };
  await withEnv({ SETUP_ADMIN_EMAIL: TEST_EMAIL, SETUP_ADMIN_PASSWORD: TEST_PASS }, async () => {
    const admin = setup.adminFromEnv(process.env);
    const state = setup.loadState(files);
    const values = { backend: {}, frontend: {}, root: {} };
    await withEnv({ SETUP_ADMIN_EMAIL: undefined, SETUP_ADMIN_PASSWORD: undefined }, () => setup.resolveValues(values, { mode: 'defaults' }));
    setup.applyValues(state, values, files);
    for (const f of Object.values(files)) {
      if (fs.existsSync(f)) assert.ok(!fs.readFileSync(f, 'utf8').includes(TEST_PASS), `senha ausente de ${path.basename(f)}`);
    }
    assert.ok(admin.password === TEST_PASS); // só em memória, para o env do processo
  });
});

/* ------------------------------------------------ 6. entrada oculta */

function ioWithStreams(terminal) {
  const input = new PassThrough();
  const output = new PassThrough();
  let captured = '';
  output.on('data', (d) => { captured += d.toString(); });
  input.isTTY = terminal;
  const io = setup.createIO({ input, output, terminal });
  return { io, input, output, get captured() { return captured; } };
}

test('entrada oculta em terminal: a senha digitada não aparece na saída', async () => {
  const h = ioWithStreams(true);
  const p = h.io.askSecret('Senha: ');
  h.input.write('Segredo-Oculto-77\r');
  const v = await p;
  assert.equal(v, 'Segredo-Oculto-77');
  assert.ok(!h.captured.includes('Segredo-Oculto-77'), 'não ecoa a senha');
  h.io.close();
});

test('entrada sem terminal (pipe): lê a linha e não ecoa o valor', async () => {
  const h = ioWithStreams(false);
  const p = h.io.askSecret('Senha: ');
  h.input.write('Segredo-Pipe-88\n');
  assert.equal(await p, 'Segredo-Pipe-88');
  assert.ok(!h.captured.includes('Segredo-Pipe-88'));
  h.io.close();
});

test('yesNoDefault: Enter devolve o padrão; s/n explícitos', async () => {
  const h = ioWithStreams(false);
  const p1 = h.io.yesNoDefault('Continuar? (S/n)', true);
  h.input.write('\n');
  assert.equal(await p1, true);
  const p2 = h.io.yesNoDefault('Continuar? (S/n)', true);
  h.input.write('n\n');
  assert.equal(await p2, false);
  h.io.close();
});

/* ------------------------------------------ 7. wrappers (somente Windows) */

const isWin = process.platform === 'win32';
// Os testes de wrapper rodam uma CÓPIA (setup.cmd + setup.js) em diretório temporário: nunca o repo real.
const WRAP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-admin-wrap-'));
fs.copyFileSync(path.join(ROOT, 'setup.cmd'), path.join(WRAP_DIR, 'setup.cmd'));
fs.copyFileSync(path.join(ROOT, 'setup.js'), path.join(WRAP_DIR, 'setup.js'));
const CMD = path.join(WRAP_DIR, 'setup.cmd');
const CMD_ENV = { ...process.env, PATH: path.dirname(process.execPath) + ';' + (process.env.SystemRoot || 'C:\\Windows') + '\\System32' };

// Sentinela: se setup.js/setup.cmd sumirem do repo durante os testes, o run falha aqui (não só depois).
after(() => {
  for (const f of ['setup.js', 'setup.cmd']) {
    if (!fs.existsSync(path.join(ROOT, f))) throw new Error(`SENTINELA: ${f} sumiu do repo durante os testes`);
  }
});

// Linha que começa com "" (simulação de duplo clique) segue crua; as demais recebem aspas externas.
function runCmdLine(cmdLine, extraEnv = {}) {
  const arg = cmdLine.startsWith('""') ? cmdLine : `"${cmdLine}"`;
  return spawnSync('cmd.exe', ['/d', '/c', arg], {
    cwd: WRAP_DIR, env: { ...CMD_ENV, ...extraEnv }, encoding: 'utf8', input: '', timeout: 60000, windowsVerbatimArguments: true,
  });
}

test('wrapper: flag desconhecida recusada com exit 2 (argumento não é ecoado)', { skip: !isWin }, () => {
  const r = runCmdLine(`"${CMD}" --foo`, { SETUP_NO_PAUSE: '1' });
  assert.ok(!r.stdout.includes('--foo'), 'o argumento não aparece na saída');
  assert.equal(r.status, 2);
  assert.ok(r.stdout.includes('argumento nao exibido'));
});

test('wrapper: metacaracteres na flag não executam comando (sem PWNED)', { skip: !isWin }, () => {
  const r = runCmdLine(`"${CMD}" "--skip-up&&echo PWNED"`, { SETUP_NO_PAUSE: '1' });
  assert.equal(r.status, 2);
  assert.ok(!/^PWNED\s*$/m.test(r.stdout), 'comando injetado não executou');
});

test('wrapper: --create-admin está na whitelist (não é recusada)', { skip: !isWin }, () => {
  const r = runCmdLine(`"${CMD}" --create-admin --help`, { SETUP_NO_PAUSE: '1' });
  assert.notEqual(r.status, 2);
});

// O padrão do Explorer é cmd /c ""<caminho>" " (sem argumentos). Com argumentos não é duplo clique: não pausa.
// A pausa do duplo clique verdadeiro é testada em tests/wrapper.test.js.
test('wrapper: cmd /c ""caminho" --help" (com argumentos) não pausa', { skip: !isWin }, () => {
  const r = runCmdLine(`""${CMD}" --help"`, {});
  assert.equal(r.status, 0);
  assert.ok(!r.stdout.includes('Codigo de saida'), 'sem pausa fora do padrão exato do Explorer');
});

// Terminal: o setup roda chamado por outro .cmd (a linha de comando do cmd não traz o caminho do setup).
test('wrapper: chamado de um terminal (sem caminho na linha de comando) não pausa', { skip: !isWin }, () => {
  const invoke = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'setup-inv-')), 'invoke.cmd');
  fs.writeFileSync(invoke, `@echo off\r\ncall "${CMD}" --help\r\nexit /b %ERRORLEVEL%\r\n`);
  const r = spawnSync('cmd.exe', ['/d', '/c', invoke], { cwd: WRAP_DIR, env: CMD_ENV, encoding: 'utf8', input: '', timeout: 60000 });
  assert.ok(!r.stdout.includes('Codigo de saida'), 'sem pausa fora do duplo clique');
  assert.equal(r.status, 0);
});

test('wrapper: --non-interactive nunca pausa, mesmo com duplo clique', { skip: !isWin }, () => {
  const r = runCmdLine(`""${CMD}" --non-interactive --help"`, {});
  assert.ok(!r.stdout.includes('Codigo de saida'));
});

test('wrapper: SETUP_NO_PAUSE desliga a pausa', { skip: !isWin }, () => {
  const r = runCmdLine(`""${CMD}" --help"`, { SETUP_NO_PAUSE: '1' });
  assert.ok(!r.stdout.includes('Codigo de saida'));
});

test('setup.cmd está em CRLF no working tree', () => {
  const buf = fs.readFileSync(path.join(ROOT, 'setup.cmd'));
  const lf = buf.toString('latin1').split('\n').length - 1;
  const crlf = buf.toString('latin1').split('\r\n').length - 1;
  assert.equal(lf, crlf, 'todas as quebras são CRLF');
});
