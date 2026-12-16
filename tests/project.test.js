'use strict';

// Projeto Docker (COMPOSE_PROJECT_NAME), -p em todo compose, guarda de working_dir (docker mockado),
// preset de portas do .env da raiz com backup, parsing de --force-project e pausa do Windows.
// Rodar: node --test tests/project.test.js

const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

require('./_isolate').applyToProcess();
const setup = require('../setup.js');
const { TEST_PROJECT } = require('./_isolate');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'setup.js'), 'utf8');

// Mock do docker: registra cada chamada e devolve o resultado do handler (sem executar nada real).
function mockDocker(handler) {
  const calls = [];
  setup.setSpawnForTest((cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const r = handler(args, opts) || {};
    return { status: 0, stdout: '', stderr: '', error: undefined, ...r };
  });
  return calls;
}

afterEach(() => setup.setSpawnForTest(null));

// Muda process.env só durante fn (restaura depois, mesmo se falhar).
async function withEnv(vars, fn) {
  const saved = {};
  for (const k of Object.keys(vars)) {
    saved[k] = process.env[k];
    if (vars[k] === undefined) delete process.env[k];
    else process.env[k] = vars[k];
  }
  try { return await fn(); } finally {
    for (const k of Object.keys(saved)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

/* ------------------------------------------------ 1. nome do projeto */

test('projeto: vazio, espaços ou ausente cai em pratichat; valor real é mantido (trim)', () => {
  assert.equal(setup.projectFromEnv(undefined), 'pratichat');
  assert.equal(setup.projectFromEnv(''), 'pratichat');
  assert.equal(setup.projectFromEnv('   '), 'pratichat');
  assert.equal(setup.projectFromEnv(' fixtest-a '), 'fixtest-a');
  assert.equal(setup.DEFAULT_PROJECT, 'pratichat');
});

test('projeto: nome inválido é recusado (validateProjectName)', () => {
  for (const bad of ['Foo', 'a b', '-x', '_x', 'a/b', 'a;b']) {
    assert.throws(() => setup.validateProjectName(bad), setup.SetupError, bad);
  }
  for (const ok of ['pratichat', 'pratichat-fixtest-a', 'ok_1-x', '1abc']) {
    assert.doesNotThrow(() => setup.validateProjectName(ok), ok);
  }
});

test('projeto do processo de teste nunca é "pratichat"', () => {
  assert.ok(setup.PROJECT_NAME.startsWith('pratichat-test-'), setup.PROJECT_NAME);
  assert.equal(setup.PROJECT_NAME, TEST_PROJECT);
});

/* ------------------------------------------------ 2. -p em todo compose */

test('composeArgs: sempre compose -p <projeto> antes do subcomando', () => {
  assert.deepEqual(setup.composeArgs(['up', '-d']), ['compose', '-p', setup.PROJECT_NAME, 'up', '-d']);
});

test('código: o literal compose (aspas simples, duplas ou template) só aparece dentro de composeArgs', () => {
  const n = (SRC.match(/(['"`])compose\1/g) || []).length;
  assert.equal(n, 1, `ocorrências de compose entre aspas em setup.js: ${n}`);
  assert.ok(/function composeArgs\(args\) \{\s*return \['compose', '-p'/.test(SRC), 'o único literal é o de composeArgs');
});

test('countCoreRows (compose exec) leva -p <projeto>', () => {
  const calls = mockDocker(() => ({ stdout: 'CONTAGEM=0\n' }));
  setup.countCoreRows();
  const a = calls[0].args;
  assert.deepEqual(a.slice(0, 3), ['compose', '-p', setup.PROJECT_NAME]);
  assert.equal(a[3], 'exec');
});

test('seed e --create-admin (invocações montadas) levam -p <projeto>', () => {
  const seed = setup.seedInvocation(null, 'Empresa X');
  assert.deepEqual(seed.args.slice(0, 3), ['compose', '-p', setup.PROJECT_NAME]);
  const ca = setup.createAdminInvocation({ name: 'A', email: 'a@b.co', password: 'Senha-Fict-2026', companyId: 1, super: false });
  assert.deepEqual(ca.args.slice(0, 3), ['compose', '-p', setup.PROJECT_NAME]);
});

test('--create-admin não interativo executa docker compose -p <projeto> exec (mock)', async () => {
  const calls = mockDocker(() => ({ status: 0, stdout: '' }));
  const code = await withEnv({ SETUP_ADMIN_EMAIL: 'ana@exemplo.local', SETUP_ADMIN_PASSWORD: 'Senha-Fict-2026' },
    () => setup.runCreateAdmin(null, { backend: {}, frontend: {}, root: {} }));
  assert.equal(code, 0);
  assert.deepEqual(calls[0].args.slice(0, 3), ['compose', '-p', setup.PROJECT_NAME]);
});

/* ------------------------------------------------ 3. guarda de working_dir */

test('guarda: sem containers do projeto => livre, e o filtro usa o label do projeto', async () => {
  const calls = mockDocker(() => ({ stdout: '' }));
  const r = await setup.checkProjectOwner({ hostDir: 'C:\\Projetos\\pratichat-fix-setup', force: false, io: null });
  assert.equal(r.status, 'livre');
  const a = calls[0].args;
  assert.ok(a.includes(`label=com.docker.compose.project=${setup.PROJECT_NAME}`), a.join(' '));
  assert.ok(a.join(' ').includes(setup.WORKDIR_LABEL), 'lê o label working_dir');
});

test('guarda: mesmo diretório (caixa e barra final ignoradas no Windows) => mesmo-diretorio', async () => {
  mockDocker(() => ({ stdout: 'c:\\projetos\\PRATICHAT\\\n' }));
  const r = await setup.checkProjectOwner({ hostDir: 'C:\\Projetos\\pratichat', force: false, io: null });
  assert.equal(r.status, 'mesmo-diretorio');
});

test('guarda: outro diretório => recusa com mensagem clara, sem --force-project', async () => {
  mockDocker(() => ({ stdout: 'C:\\Projetos\\pratichat\n' }));
  await assert.rejects(
    () => setup.checkProjectOwner({ hostDir: 'C:\\Projetos\\pratichat-fix-setup', force: false, io: null }),
    (e) => {
      assert.ok(e instanceof setup.SetupError);
      assert.ok(e.message.includes('outro diretório'), e.message);
      assert.ok(e.message.includes('C:\\Projetos\\pratichat'), 'mostra o diretório da outra instalação');
      assert.ok(e.message.includes('--force-project'), 'cita a flag');
      assert.ok(e.message.includes('Nada foi alterado'), 'diz que nada foi alterado');
      return true;
    },
  );
});

test('guarda: container sem label de diretório também conta como outra instalação', async () => {
  mockDocker(() => ({ stdout: '\n' }));
  await assert.rejects(
    () => setup.checkProjectOwner({ hostDir: 'C:\\Projetos\\pratichat', force: false, io: null }),
    setup.SetupError,
  );
});

test('guarda: --force-project sem terminal => libera com aviso (flag é a confirmação)', async () => {
  mockDocker(() => ({ stdout: 'C:\\Outra\\pasta\n' }));
  const r = await setup.checkProjectOwner({ hostDir: 'C:\\Projetos\\pratichat', force: true, io: null });
  assert.equal(r.status, 'forcado');
});

test('guarda: --force-project no terminal pede s/N (não = cancela; s = segue)', async () => {
  mockDocker(() => ({ stdout: 'C:\\Outra\\pasta\n' }));
  const perguntas = [];
  const ioNao = { interactive: true, yesNo: async (q) => { perguntas.push(q); return false; } };
  await assert.rejects(
    () => setup.checkProjectOwner({ hostDir: 'C:\\Projetos\\pratichat', force: true, io: ioNao }),
    (e) => e instanceof setup.SetupError && e.message.includes('cancelado'),
  );
  assert.equal(perguntas.length, 1);
  assert.ok(perguntas[0].includes('(s/N)'));
  const ioSim = { interactive: true, yesNo: async () => true };
  const r = await setup.checkProjectOwner({ hostDir: 'C:\\Projetos\\pratichat', force: true, io: ioSim });
  assert.equal(r.status, 'forcado');
});

test('guarda: falha ao listar containers => erro (nunca "livre" por engano)', async () => {
  mockDocker(() => ({ status: 1, stderr: 'daemon fora' }));
  await assert.rejects(
    () => setup.checkProjectOwner({ hostDir: 'C:\\Projetos\\pratichat', force: false, io: null }),
    (e) => e instanceof setup.SetupError && e.message.includes('não consegui listar'),
  );
});

test('dirKey: barras, barra final e caixa do drive normalizados', () => {
  assert.equal(setup.dirKey('C:\\A\\B\\'), setup.dirKey('c:/a/b'));
  assert.notEqual(setup.dirKey('C:\\A\\B'), setup.dirKey('C:\\A\\C'));
});

/* ------------------------------------------------ 3b. modo container: label = caminho do host */

test('HOST_DIR é o ROOT do repo (sem caminho especial para o modo container)', () => {
  assert.equal(setup.HOST_DIR, path.resolve(__dirname, '..'));
  assert.ok(!SRC.includes('SETUP_HOST_DIR'), 'SETUP_HOST_DIR removido');
  const sh = fs.readFileSync(path.join(__dirname, '..', 'setup.sh'), 'utf8');
  assert.ok(!sh.includes('SETUP_HOST_DIR'), 'setup.sh não usa mais SETUP_HOST_DIR');
  assert.ok(sh.includes('-v "$HOSTDIR:$HOSTDIR" -w "$HOSTDIR"'), 'repo montado no mesmo caminho do host');
});

test('label igual ao host (modo nativo e modo container no mesmo caminho) => ok, nada perguntado', async () => {
  for (const inContainer of [false, true]) {
    mockDocker(() => ({ stdout: '/root/fixtest-c\n' }));
    const r = await setup.checkProjectOwner({ hostDir: '/root/fixtest-c', inContainer, force: false, io: null });
    assert.equal(r.status, 'mesmo-diretorio', `inContainer=${inContainer}`);
  }
});

test('label /app legado + modo container: sem terminal recusa, com instrução de --force-project', async () => {
  mockDocker(() => ({ stdout: '/app\n' }));
  await assert.rejects(
    () => setup.checkProjectOwner({ hostDir: '/root/fixtest-c', inContainer: true, force: false, io: null }),
    (e) => e instanceof setup.SetupError && e.message.includes('--force-project') && e.message.includes('/app'),
  );
});

test('label /app legado + modo container: terminal pede s/N; sim segue, não cancela', async () => {
  mockDocker(() => ({ stdout: '/app\n' }));
  const perguntas = [];
  const io = { interactive: true, yesNo: async (q) => { perguntas.push(q); return true; } };
  const r = await setup.checkProjectOwner({ hostDir: '/root/fixtest-c', inContainer: true, force: false, io });
  assert.equal(r.status, 'confirmado');
  assert.equal(r.legacy, true);
  assert.equal(perguntas.length, 1);
  assert.ok(perguntas[0].includes('(s/N)'));
});

test('label /app legado + modo container: terminal, resposta não => cancela sem alterar', async () => {
  mockDocker(() => ({ stdout: '/app\n' }));
  const io = { interactive: true, yesNo: async () => false };
  await assert.rejects(
    () => setup.checkProjectOwner({ hostDir: '/root/fixtest-c', inContainer: true, force: false, io }),
    (e) => e instanceof setup.SetupError && e.message.includes('cancelado'),
  );
});

test('label /app legado + --force-project sem terminal => libera com aviso', async () => {
  mockDocker(() => ({ stdout: '/app\n' }));
  const r = await setup.checkProjectOwner({ hostDir: '/root/fixtest-c', inContainer: true, force: true, io: null });
  assert.equal(r.status, 'forcado');
  assert.equal(r.legacy, true);
});

test('label /app fora do modo container NÃO é legado: é outro diretório => recusa', async () => {
  mockDocker(() => ({ stdout: '/app\n' }));
  await assert.rejects(
    () => setup.checkProjectOwner({ hostDir: '/root/fixtest-c', inContainer: false, force: false, io: null }),
    (e) => e instanceof setup.SetupError && e.message.includes('outro diretório'),
  );
});

test('outro caminho (mesmo no modo container) => recusa, mesmo com confirmação no terminal ausente', async () => {
  mockDocker(() => ({ stdout: '/root/outra-instalacao\n' }));
  await assert.rejects(
    () => setup.checkProjectOwner({ hostDir: '/root/fixtest-c', inContainer: true, force: false, io: null }),
    (e) => e instanceof setup.SetupError && e.message.includes('outro diretório'),
  );
});

test('outro caminho + --force-project no terminal: pergunta s/N (não => cancela)', async () => {
  mockDocker(() => ({ stdout: '/root/outra-instalacao\n' }));
  const io = { interactive: true, yesNo: async () => false };
  await assert.rejects(
    () => setup.checkProjectOwner({ hostDir: '/root/fixtest-c', inContainer: true, force: true, io }),
    (e) => e instanceof setup.SetupError && e.message.includes('cancelado'),
  );
});

test('checagem de Node é a primeira instrução executável de setup.js', () => {
  const i = SRC.indexOf("Number(process.versions.node.split('.')[0]) < 18");
  const req = SRC.indexOf("require('fs')");
  assert.ok(i > 0 && req > i, 'versão antes de qualquer require');
  assert.ok(!/\?\.|\?\?/.test(SRC.replace(/\/\/.*$/gm, '')), 'sem ?. nem ?? (parseável em Node 12+)');
});

/* ------------------------------------------------ 4. portas do .env da raiz e backup */

function tmpInstall({ backendEnv, rootEnv }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-ports-'));
  fs.mkdirSync(path.join(dir, 'backend'));
  fs.mkdirSync(path.join(dir, 'frontend'));
  fs.writeFileSync(path.join(dir, 'backend', '.env'), backendEnv);
  if (rootEnv !== null) fs.writeFileSync(path.join(dir, '.env'), rootEnv);
  return {
    dir,
    files: { backend: path.join(dir, 'backend', '.env'), frontend: path.join(dir, 'frontend', '.env'), root: path.join(dir, '.env') },
  };
}

const BACKEND_OK = 'BACKEND_URL=http://localhost:8081\nFRONTEND_URL=http://localhost:3001\nDB_MODE=embedded\n' +
  'DB_USER=user\nDB_PASS=senha\nDB_NAME=db_name\nJWT_SECRET=a1\nJWT_REFRESH_SECRET=a2\nREDIS_PASSWORD=b1\n' +
  'WAHA_API_KEY=c1\nWAHA_WEBHOOK_SECRET=d1\nWAHA_DASHBOARD_PASSWORD=e1\nLEGACY_SECRETS_ACCEPTED=true\n';

test('portas: BACKEND_HOST_PORT/FRONTEND_HOST_PORT do .env da raiz são preservadas (não viram derivadas da URL)', async () => {
  const t = tmpInstall({ backendEnv: BACKEND_OK, rootEnv: 'BACKEND_HOST_PORT=18081\nFRONTEND_HOST_PORT=13001\n' });
  const state = setup.loadState(t.files);
  const values = { backend: { ...state.backend.values }, frontend: { ...state.frontend.values }, root: { ...state.root.values } };
  await setup.resolveValues(values, { mode: 'collect' });
  assert.equal(values.root.BACKEND_HOST_PORT, '18081');
  assert.equal(values.root.FRONTEND_HOST_PORT, '13001');
});

test('portas: sem .env da raiz, a porta do backend vem da BACKEND_URL (fallback)', async () => {
  const t = tmpInstall({ backendEnv: BACKEND_OK.replace('http://localhost:8081', 'http://localhost:18082'), rootEnv: null });
  const state = setup.loadState(t.files);
  const values = { backend: { ...state.backend.values }, frontend: { ...state.frontend.values }, root: { ...state.root.values } };
  await setup.resolveValues(values, { mode: 'collect' });
  assert.equal(values.root.BACKEND_HOST_PORT, '18082');
  assert.equal(values.root.FRONTEND_HOST_PORT, '3001');
});

test('backup: regravar o .env da raiz cria .env.bak-<ts> com o conteúdo original e mantém as portas', async () => {
  const original = 'BACKEND_HOST_PORT=18081\nFRONTEND_HOST_PORT=13001\nDB_USER=velho\n';
  const t = tmpInstall({ backendEnv: BACKEND_OK, rootEnv: original });
  const state = setup.loadState(t.files);
  const values = { backend: { ...state.backend.values }, frontend: { ...state.frontend.values }, root: { ...state.root.values } };
  await setup.resolveValues(values, { mode: 'collect' });
  const written = setup.applyValues(state, values, t.files);
  assert.ok(written.some((w) => path.basename(w) === '.env'), `gravou a raiz: ${written}`);
  const rootNew = fs.readFileSync(t.files.root, 'utf8');
  assert.match(rootNew, /^BACKEND_HOST_PORT=18081$/m);
  assert.match(rootNew, /^FRONTEND_HOST_PORT=13001$/m);
  assert.doesNotMatch(rootNew, /^DB_USER=/m, 'chave legada da raiz removida');
  const baks = fs.readdirSync(t.dir).filter((f) => f.startsWith('.env.bak-'));
  assert.equal(baks.length, 1, `backups: ${baks}`);
  assert.equal(fs.readFileSync(path.join(t.dir, baks[0]), 'utf8'), original);
});

test('backup: dois backups no mesmo segundo não sobrescrevem o primeiro', async () => {
  const original = 'BACKEND_HOST_PORT=18081\nFRONTEND_HOST_PORT=13001\n';
  const t = tmpInstall({ backendEnv: BACKEND_OK, rootEnv: original });
  const state = setup.loadState(t.files);
  const values = { backend: { ...state.backend.values }, frontend: { ...state.frontend.values }, root: { ...state.root.values } };
  await setup.resolveValues(values, { mode: 'collect' });
  setup.applyValues(state, values, t.files);
  setup.applyValues(state, values, t.files);
  const baks = fs.readdirSync(t.dir).filter((f) => f.startsWith('.env.bak-'));
  assert.equal(baks.length, 2, `backups: ${baks}`);
  for (const b of baks) assert.equal(fs.readFileSync(path.join(t.dir, b), 'utf8'), original);
});

/* ------------------------------------------------ 5. flags e ajuda */

test('parseArgs: --force-project reconhecido; variante errada vai para unknown', () => {
  assert.equal(setup.parseArgs(['--force-project']).forceProject, true);
  assert.equal(setup.parseArgs(['--force-projekt']).forceProject, false);
  assert.deepEqual(setup.parseArgs(['--force-projekt']).unknown, ['--force-projekt']);
});

test('ajuda documenta COMPOSE_PROJECT_NAME, --force-project e a remoção dos volumes', () => {
  assert.ok(setup.HELP.includes('COMPOSE_PROJECT_NAME'));
  assert.ok(setup.HELP.includes('--force-project'));
  assert.ok(setup.HELP.includes('NÃO marque os volumes'));
});

/* ------------------------------------------------ 6. pausa no Windows */

test('pausa: só no Windows, sem argumentos, em terminal (duplo clique)', () => {
  const base = { env: {}, argv: [], platform: 'win32', stdoutIsTTY: true };
  assert.equal(setup.shouldPauseAtEnd(base), true);
  assert.equal(setup.shouldPauseAtEnd({ ...base, platform: 'linux' }), false);
  assert.equal(setup.shouldPauseAtEnd({ ...base, stdoutIsTTY: false }), false);
  assert.equal(setup.shouldPauseAtEnd({ ...base, argv: ['--help'] }), false);
  assert.equal(setup.shouldPauseAtEnd({ ...base, argv: ['--non-interactive'] }), false);
  assert.equal(setup.shouldPauseAtEnd({ ...base, env: { SETUP_NO_PAUSE: '1' } }), false);
});

test('pausa: SETUP_PAUSE=1 força (mesmo com argumentos)', () => {
  assert.equal(setup.shouldPauseAtEnd({ env: { SETUP_PAUSE: '1' }, argv: ['--help'], platform: 'linux', stdoutIsTTY: false }), true);
  assert.equal(setup.shouldPauseAtEnd({ env: { SETUP_PAUSE: '1', SETUP_NO_PAUSE: '1' }, argv: [], platform: 'win32', stdoutIsTTY: true }), false);
});
