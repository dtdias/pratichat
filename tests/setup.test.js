'use strict';

// Testes do setup.js com node:test (sem dependências).
// Rodar: node --test tests/

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

require('./_isolate').applyToProcess();
const setup = require('../setup.js');

const ROOT = path.join(__dirname, '..');

function withEnv(vars, fn) {
  const saved = {};
  for (const k of Object.keys(vars)) {
    saved[k] = process.env[k];
    if (vars[k] === undefined) delete process.env[k];
    else process.env[k] = vars[k];
  }
  const restore = () => {
    for (const k of Object.keys(saved)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  };
  return Promise.resolve().then(fn).finally(restore);
}

// Garante que nenhuma variável do schema venha do ambiente do teste.
const CLEAN_ENV = Object.fromEntries(setup.VARS.map((v) => [v.key, undefined]));

function emptyValues() {
  return { backend: {}, frontend: {}, root: {} };
}

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'setup-test-'));
}

// Valor público aparece como VALOR atribuído (KEY: valor / KEY=valor), não como palavra em comentário.
function publicValueAssigned(text, value) {
  const esc = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`[:=]\\s*["']?${esc}["']?\\s*(\\r?\\n|$)`, 'm').test(text);
}

/* ---------------------------------------------------------- .env parsing */

test('parseEnvMap lê KEY=VALUE, aspas e ignora comentários', () => {
  const m = setup.parseEnvMap([
    '# comentario',
    'A=1',
    'B="duas palavras"',
    "C='com aspas'",
    '  D = espaco ',
    '',
  ].join('\n'));
  assert.deepEqual(m, { A: '1', B: 'duas palavras', C: 'com aspas', D: 'espaco' });
});

test('setEnvValues preserva comentários, chaves desconhecidas e ordem', () => {
  const original = '# topo\nFOO=velho\n# meio\nDESCONHECIDA=mantida\nBAR=2\n';
  const out = setup.setEnvValues(original, { FOO: 'novo' });
  assert.equal(out, '# topo\nFOO=novo\n# meio\nDESCONHECIDA=mantida\nBAR=2\n');
});

test('setEnvValues acrescenta chaves novas no fim com cabeçalho', () => {
  const out = setup.setEnvValues('A=1\n', { NOVA: 'x' });
  assert.equal(out, 'A=1\n\n# Adicionado pelo setup.js\nNOVA=x\n');
});

test('setEnvValues preserva CRLF', () => {
  const out = setup.setEnvValues('A=1\r\nB=2\r\n', { B: '3' });
  assert.equal(out, 'A=1\r\nB=3\r\n');
});

test('setEnvValues é idempotente quando o valor já é o mesmo', () => {
  const text = 'A=1\n# c\nB=two\n';
  assert.equal(setup.setEnvValues(text, { A: '1', B: 'two' }), text);
});

test('encodeValue deixa valor seguro cru e põe aspas simples quando precisa', () => {
  assert.equal(setup.encodeValue('abc_123-XYZ'), 'abc_123-XYZ');
  assert.equal(setup.encodeValue('base64+/=='), 'base64+/==');
  assert.equal(setup.encodeValue('chave pix'), "'chave pix'");
  assert.equal(setup.encodeValue('ab$cd#e'), "'ab$cd#e'");
  assert.equal(setup.encodeValue(''), '');
});

test('encodeValue recusa aspas simples e quebra de linha', () => {
  assert.throws(() => setup.encodeValue("a'b"), setup.SetupError);
  assert.throws(() => setup.encodeValue('a\nb'), setup.SetupError);
});

test('valor com caracteres especiais sobrevive ao round-trip', () => {
  const text = setup.setEnvValues('', { MAIL_PASS: 'a b$c#d' });
  assert.equal(setup.parseEnvMap(text).MAIL_PASS, 'a b$c#d');
});

/* ----------------------------------------------------------- validação */

test('validate: URL normaliza barra final e rejeita esquema errado', () => {
  const spec = { kind: 'url' };
  assert.equal(setup.validate(spec, 'https://api.x.com.br/').value, 'https://api.x.com.br');
  assert.ok(setup.validate(spec, 'ftp://x').error);
  assert.ok(setup.validate(spec, 'nao-e-url').error);
});

test('validate: porta, inteiro, host, nome e e-mail', () => {
  assert.equal(setup.validate({ kind: 'port' }, '8081').value, '8081');
  assert.ok(setup.validate({ kind: 'port' }, '70000').error);
  assert.ok(setup.validate({ kind: 'port' }, 'abc').error);
  assert.equal(setup.validate({ kind: 'int', min: 1, max: 720 }, '24').value, '24');
  assert.ok(setup.validate({ kind: 'int', min: 1, max: 720 }, '0').error);
  assert.ok(setup.validate({ kind: 'int', min: 1, max: 720 }, '1000').error);
  assert.equal(setup.validate({ kind: 'host' }, 'host.docker.internal').value, 'host.docker.internal');
  assert.ok(setup.validate({ kind: 'host' }, 'http://x').error);
  assert.equal(setup.validate({ kind: 'name' }, 'pratichat').value, 'pratichat');
  assert.ok(setup.validate({ kind: 'name' }, 'bad-name').error);
  assert.equal(setup.validate({ kind: 'email' }, 'a@b.co').value, 'a@b.co');
  assert.ok(setup.validate({ kind: 'email' }, 'sem-arroba').error);
});

test('validate: choice aceita nome ou índice; text recusa aspas', () => {
  const spec = { kind: 'choice', choices: ['embedded', 'external'] };
  assert.equal(setup.validate(spec, '1').value, 'embedded');
  assert.equal(setup.validate(spec, 'external').value, 'external');
  assert.ok(setup.validate(spec, '3').error);
  assert.ok(setup.validate({ kind: 'text' }, "x'y").error);
});

/* ------------------------------------------------------- segredos */

test('segredos gerados são fortes, distintos e nunca valores públicos', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const a = emptyValues();
    const b = emptyValues();
    await setup.resolveValues(a, { mode: 'defaults' });
    await setup.resolveValues(b, { mode: 'defaults' });
    const secretKeys = ['JWT_SECRET', 'JWT_REFRESH_SECRET', 'REDIS_PASSWORD', 'WAHA_API_KEY',
      'WAHA_WEBHOOK_SECRET', 'WAHA_DASHBOARD_PASSWORD', 'DB_PASS'];
    for (const k of secretKeys) {
      assert.ok(a.backend[k] && a.backend[k].length >= 16, `${k} curto demais`);
      assert.ok(!setup.PUBLIC_VALUES.includes(a.backend[k]), `${k} é valor público`);
      assert.notEqual(a.backend[k], b.backend[k], `${k} repetido entre execuções`);
    }
    assert.equal(a.backend.DB_PASS.length, 48);
    assert.match(a.backend.JWT_SECRET, /^[A-Za-z0-9+/=]+$/);
  });
});

test('REDIS_URI é derivada de REDIS_PASSWORD', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const v = emptyValues();
    await setup.resolveValues(v, { mode: 'defaults' });
    assert.equal(v.backend.REDIS_URI, `redis://:${v.backend.REDIS_PASSWORD}@127.0.0.1:6379`);
  });
});

/* ----------------------------------------------------- modo do banco */

test('embutido (padrão): gera senha, sem perguntar; COMPOSE_PROFILES=embedded-db', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const v = emptyValues();
    const r = await setup.resolveValues(v, { mode: 'defaults' });
    assert.equal(v.backend.DB_MODE, 'embedded');
    assert.equal(v.backend.DB_USER, 'pratichat');
    assert.equal(v.backend.DB_NAME, 'pratichat');
    assert.equal(v.root.COMPOSE_PROFILES, 'embedded-db');
    assert.equal(r.needs.length, 0);
  });
});

test('externo sem DB_PASS em modo não interativo: erro claro (nunca gera senha)', async () => {
  await withEnv({ ...CLEAN_ENV, DB_MODE: 'external' }, async () => {
    const v = emptyValues();
    await assert.rejects(
      () => setup.resolveValues(v, { mode: 'defaults' }),
      (e) => e instanceof setup.SetupError && /DB_PASS/.test(e.message),
    );
  });
});

test('externo com variáveis de ambiente: sem perfil embutido e sem senha gerada', async () => {
  await withEnv({ ...CLEAN_ENV, DB_MODE: 'external', DB_HOST: 'db.exemplo.com', DB_PASS: 'minha-senha' }, async () => {
    const v = emptyValues();
    await setup.resolveValues(v, { mode: 'defaults' });
    assert.equal(v.backend.DB_HOST, 'db.exemplo.com');
    assert.equal(v.backend.DB_PASS, 'minha-senha');
    assert.equal(v.backend.DB_PORT, '5432');
    assert.equal(v.root.COMPOSE_PROFILES, '');
  });
});

test('COMPOSE_DB_HOST/PORT: postgres/5432 no embutido; valores do banco no externo', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const emb = emptyValues();
    await setup.resolveValues(emb, { mode: 'defaults' });
    assert.equal(emb.root.COMPOSE_DB_HOST, 'postgres');
    assert.equal(emb.root.COMPOSE_DB_PORT, '5432');
  });
  await withEnv({ ...CLEAN_ENV, DB_MODE: 'external', DB_HOST: 'banco.exemplo', DB_PORT: '6543', DB_PASS: 'x' }, async () => {
    const ext = emptyValues();
    await setup.resolveValues(ext, { mode: 'defaults' });
    assert.equal(ext.root.COMPOSE_DB_HOST, 'banco.exemplo');
    assert.equal(ext.root.COMPOSE_DB_PORT, '6543');
  });
});

test('externo: DB_HOST padrão é host.docker.internal, não localhost', async () => {
  await withEnv({ ...CLEAN_ENV, DB_MODE: 'external', DB_PASS: 'x' }, async () => {
    const v = emptyValues();
    await setup.resolveValues(v, { mode: 'defaults' });
    assert.equal(v.backend.DB_HOST, 'host.docker.internal');
  });
});

test('volume legado: usa credenciais antigas e NÃO gera senha nova', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const v = emptyValues();
    await setup.resolveValues(v, { legacy: true, mode: 'defaults' });
    assert.equal(v.backend.DB_MODE, 'embedded');
    assert.equal(v.backend.DB_USER, 'user');
    assert.equal(v.backend.DB_PASS, 'senha');
    assert.equal(v.backend.DB_NAME, 'db_name');
  });
});

test('decideSeed: só semeia banco verificado e vazio', () => {
  assert.equal(setup.decideSeed({ count: 0 }), 'semear');
  assert.equal(setup.decideSeed({ count: 3 }), 'ja-tem-dados');
  assert.equal(setup.decideSeed({ count: null, error: 'relation "Users" does not exist' }), 'nao-verificado');
  assert.equal(setup.decideSeed(null), 'nao-verificado');
});

/* -------------------------------------------------- opcionais (gates) */

test('grupos opcionais: recusados ficam vazios e não pedem nada', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const v = emptyValues();
    const r = await setup.resolveValues(v, { mode: 'defaults' });
    assert.equal(v.backend.MAIL_HOST, '');
    assert.equal(v.backend.GERENCIANET_CLIENT_SECRET, '');
    assert.equal(r.needs.length, 0);
  });
});

test('modo coleta: grupo ainda não decidido vira pendência (sem perguntar)', async () => {
  const v = emptyValues();
  const r = await setup.resolveValues(v, { mode: 'collect' });
  assert.ok(r.needs.some((n) => n.gate === 'mail'));
  assert.ok(r.needs.some((n) => n.gate === 'gerencianet'));
});

test('grupo SMTP com variável de ambiente é considerado configurado', async () => {
  await withEnv({ ...CLEAN_ENV, MAIL_HOST: 'smtp.exemplo.com', MAIL_PORT: '587', MAIL_USER: 'u@x.com',
    MAIL_PASS: 'p', MAIL_FROM: 'no-reply@x.com' }, async () => {
    const v = emptyValues();
    await setup.resolveValues(v, { mode: 'defaults' });
    assert.equal(v.backend.MAIL_HOST, 'smtp.exemplo.com');
    assert.equal(v.backend.MAIL_PORT, '587');
  });
});

test('variáveis sem uso no código não são perguntadas', () => {
  const keys = setup.VARS.map((v) => v.key);
  for (const k of ['USER_LIMIT', 'CONNECTIONS_LIMIT', 'CLOSED_SEND_BY_ME', 'GERENCIANET_SANDBOX']) {
    assert.ok(!keys.includes(k), `${k} não deveria estar no schema`);
  }
});

/* ------------------------------------------------------ modo edição */

test('textos de impacto: variáveis críticas têm aviso específico', () => {
  const impact = (k) => setup.VARS.find((v) => v.key === k).impact || '';
  assert.match(impact('DB_USER'), /volume/i);
  assert.match(impact('DB_PASS'), /volume/i);
  assert.match(impact('DB_NAME'), /volume/i);
  assert.match(impact('DB_MODE'), /NÃO são migrados/);
  assert.match(impact('JWT_SECRET'), /deslogados/);
  assert.match(impact('REDIS_PASSWORD'), /reiniciar/i);
  assert.match(impact('WAHA_API_KEY'), /reiniciados juntos/);
  assert.match(impact('WAHA_WEBHOOK_SECRET'), /401/);
  assert.match(impact('WAHA_WEBHOOK_SECRET'), /deleteWahaSession/);
  assert.match(impact('FRONTEND_URL'), /CORS/);
  assert.match(impact('BACKEND_URL'), /mídia/);
  assert.match(impact('VITE_BACKEND_URL'), /rebuild/);
});

test('shownValue mascara segredos e não mostra valor cru', () => {
  const secret = setup.VARS.find((v) => v.key === 'JWT_SECRET');
  const plain = setup.VARS.find((v) => v.key === 'BACKEND_URL');
  assert.equal(setup.shownValue(secret, 'abc123'), '********');
  assert.equal(setup.shownValue(plain, 'http://localhost:8081'), 'http://localhost:8081');
  assert.equal(setup.shownValue(plain, ''), '(vazio)');
});

test('describeChanges lista só o que mudou, com segredo mascarado', () => {
  const state = { backend: { values: { JWT_SECRET: 'antigo' } }, frontend: { values: {} }, root: { values: {} } };
  const values = { backend: { JWT_SECRET: 'novo' }, frontend: {}, root: {} };
  const lines = setup.describeChanges(state, values);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /backend\.JWT_SECRET: \*\*\*\*\*\*\*\* -> \*\*\*\*\*\*\*\*/);
  assert.ok(!lines[0].includes('antigo') && !lines[0].includes('novo'));
});

test('backup usa .env.bak-<AAAAMMDD-HHMMSS>', () => {
  assert.match(path.basename(setup.backupName('/x/.env')), /^\.env\.bak-\d{8}-\d{6}$/);
});

/* ------------------------------------------------------- argumentos */

test('parseArgs reconhece flags e aponta opção desconhecida', () => {
  assert.deepEqual(
    { ...setup.parseArgs(['--edit', '--non-interactive', '--skip-up']), unknown: [] },
    { edit: true, nonInteractive: true, skipUp: true, createAdmin: false, renameCompany: false, forceProject: false, help: false, unknown: [] },
  );
  assert.deepEqual(setup.parseArgs(['--bogus']).unknown, ['--bogus']);
  assert.equal(setup.parseArgs(['--help']).help, true);
});

test('versão do Compose: 2.40.3-desktop.1 ok; 1.29.2 não', () => {
  const ok = setup.parseVersion('2.40.3-desktop.1');
  assert.deepEqual(ok, [2, 40, 3]);
  assert.equal(setup.versionAtLeast(ok, [2, 20, 0]), true);
  assert.equal(setup.versionAtLeast(setup.parseVersion('1.29.2'), [2, 20, 0]), false);
  assert.equal(setup.versionAtLeast([2, 20, 0], [2, 20, 0]), true);
});

/* --------------------------------------------------- arquivos (temp) */

test('round-trip em diretório temporário: preserva comentários, chaves extras e faz backup', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const dir = tmpDir();
    const files = {
      backend: path.join(dir, 'backend.env'),
      frontend: path.join(dir, 'frontend.env'),
      root: path.join(dir, 'root.env'),
    };
    const legacyText = '# meu comentário\nBACKEND_URL=http://localhost:8081\nFRONTEND_URL=http://localhost:3001\nCHAVE_EXTRA=preservada\n';
    fs.writeFileSync(files.backend, legacyText);

    const state = setup.loadState(files);
    const values = { backend: { ...state.backend.values }, frontend: {}, root: {} };
    await setup.resolveValues(values, { mode: 'defaults' });
    const written = setup.applyValues(state, values, files);

    assert.ok(written.length >= 1);
    const after = fs.readFileSync(files.backend, 'utf8');
    assert.ok(after.startsWith('# meu comentário\n'));
    assert.ok(after.includes('CHAVE_EXTRA=preservada'));
    assert.match(after, /JWT_SECRET=/);
    const backups = fs.readdirSync(dir).filter((f) => f.startsWith('backend.env.bak-'));
    assert.equal(backups.length, 1);
    assert.equal(fs.readFileSync(path.join(dir, backups[0]), 'utf8'), legacyText);

    // Segunda execução: nada a regravar.
    const state2 = setup.loadState(files);
    const values2 = { backend: { ...state2.backend.values }, frontend: { ...state2.frontend.values }, root: { ...state2.root.values } };
    await setup.resolveValues(values2, { mode: 'defaults' });
    assert.deepEqual(setup.applyValues(state2, values2, files), []);

    if (process.platform !== 'win32') {
      const mode = fs.statSync(files.backend).mode & 0o777;
      assert.equal(mode, 0o600);
    }
  });
});

test('renderNewFile: arquivo novo sem segredos públicos e com grupos', async () => {
  await withEnv(CLEAN_ENV, async () => {
    const v = emptyValues();
    await setup.resolveValues(v, { mode: 'defaults' });
    const text = setup.renderNewFile('backend', v.backend);
    assert.match(text, /^# backend\/\.env/);
    assert.match(text, /# Redis/);
    for (const bad of setup.PUBLIC_VALUES) {
      assert.ok(!text.includes(`=${bad}\n`) && !text.includes(`=${bad}`), `valor público no .env: ${bad}`);
    }
  });
});

/* ---------------------------------------------------- compose e repo */

test('docker-compose.yml não tem segredos fixos nem valores públicos', () => {
  const compose = fs.readFileSync(path.join(ROOT, 'docker-compose.yml'), 'utf8');
  for (const bad of setup.PUBLIC_VALUES) {
    const hit = bad.length >= 10 ? compose.includes(bad) : publicValueAssigned(compose, bad);
    assert.ok(!hit, `valor público no compose: ${bad}`);
  }
  for (const bad of ['POSTGRES_PASSWORD: senha', '123456', 'local-client-secret']) {
    assert.ok(!compose.includes(bad), `segredo fixo no compose: ${bad}`);
  }
  assert.match(compose, /profiles: \["embedded-db"\]/);
  assert.match(compose, /required: false/);
  // env_file traz PORT=8081 do backend: o WAHA precisa de PORT fixo em 3000.
  assert.match(compose, /waha:[\s\S]*?PORT: "3000"/);
  // DB_HOST/DB_PORT do backend no environment (valem também para docker compose exec).
  assert.match(compose, /DB_HOST: \$\{COMPOSE_DB_HOST:\?/);
  assert.match(compose, /DB_PORT: \$\{COMPOSE_DB_PORT:\?/);
});

test('.env.example não traz segredos preenchidos', () => {
  const be = fs.readFileSync(path.join(ROOT, 'backend', '.env.example'), 'utf8');
  const fe = fs.readFileSync(path.join(ROOT, 'frontend', '.env.example'), 'utf8');
  for (const bad of setup.PUBLIC_VALUES) {
    const hit = bad.length >= 10
      ? be.includes(bad) || fe.includes(bad)
      : publicValueAssigned(be, bad) || publicValueAssigned(fe, bad);
    assert.ok(!hit, `valor público no example: ${bad}`);
  }
  for (const k of ['JWT_SECRET', 'DB_PASS', 'REDIS_PASSWORD', 'WAHA_API_KEY', 'WAHA_WEBHOOK_SECRET']) {
    assert.match(be, new RegExp(`^${k}=$`, 'm'), `${k} deveria estar vazio no example`);
  }
});

test('nenhum arquivo do repositório referencia o nome antigo .env.exemple', () => {
  const setupJs = fs.readFileSync(path.join(ROOT, 'setup.js'), 'utf8');
  assert.ok(!/\.env\.exemple/.test(setupJs));
  assert.ok(fs.existsSync(path.join(ROOT, 'frontend', '.env.example')));
  assert.ok(!fs.existsSync(path.join(ROOT, 'frontend', '.env.exemple')));
});
