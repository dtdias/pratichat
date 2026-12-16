'use strict';

// setup.cmd (Windows): detecção de duplo clique pelo padrão exato do Explorer, whitelist sem reexpansão de %*,
// e injeções. Roda o setup.cmd real numa cópia temporária (só setup.cmd + setup.js, sem backend/: nada é gravado).
// Rodar: node --test tests/wrapper.test.js   (somente Windows; em outros sistemas os testes são pulados)

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const isWin = process.platform === 'win32';

// Sentinela: se setup.js/setup.cmd sumirem do repo durante os testes, o run falha aqui.
after(() => {
  for (const f of ['setup.js', 'setup.cmd']) {
    if (!fs.existsSync(path.join(ROOT, f))) throw new Error(`SENTINELA: ${f} sumiu do repo durante os testes`);
  }
});

function makeCopy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-wrap-'));
  fs.copyFileSync(path.join(ROOT, 'setup.cmd'), path.join(dir, 'setup.cmd'));
  fs.copyFileSync(path.join(ROOT, 'setup.js'), path.join(dir, 'setup.js'));
  return path.join(dir, 'setup.cmd');
}

const BASE_ENV = () => {
  const env = { ...process.env, PATH: `${path.dirname(process.execPath)};${process.env.SystemRoot || 'C:\\Windows'}\\System32` };
  delete env.SETUP_NO_PAUSE;
  delete env.SETUP_PAUSE;
  return env;
};

// Forma do Explorer: cmd.exe /d /c ""<caminho>" "   (duplo clique, sem argumentos).
function explorer(cmd, env = {}) {
  return spawnSync('cmd.exe', ['/d', '/c', `""${cmd}" "`], {
    env: { ...BASE_ENV(), ...env }, windowsVerbatimArguments: true, encoding: 'utf8', input: '', timeout: 60000,
  });
}

// Forma de terminal: cmd /c "<caminho>" <args>.
function terminalCmd(cmd, args, env = {}) {
  return spawnSync('cmd.exe', ['/d', '/c', `"${cmd}" ${args}`], {
    env: { ...BASE_ENV(), ...env }, windowsVerbatimArguments: true, encoding: 'utf8', input: '', timeout: 60000,
  });
}

// Linha completa em volta de aspas externas (cmd remove a 1a e a última aspa): permite argumentos com & e ^.
function rawLine(line, env = {}) {
  return spawnSync('cmd.exe', ['/d', '/c', `"${line}"`], {
    env: { ...BASE_ENV(), ...env }, windowsVerbatimArguments: true, encoding: 'utf8', input: '', timeout: 60000,
  });
}

// PowerShell: .\setup.cmd <args> a partir da pasta da cópia.
function powershellCall(cmd, args, env = {}) {
  const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return spawnSync(ps, ['-NoProfile', '-NonInteractive', '-Command', `& '${cmd}' ${args}`], {
    cwd: path.dirname(cmd), env: { ...BASE_ENV(), ...env }, encoding: 'utf8', input: '', timeout: 60000,
  });
}

const PAUSED = (r) => /Codigo de saida: \d+/.test(r.stdout) && /Pressione/.test(r.stdout);

/* ------------------------------------------------ duplo clique */

test('Explorer (cmd /c ""caminho" "): pausa e mostra o código de saída', { skip: !isWin }, () => {
  const r = explorer(makeCopy());
  assert.ok(PAUSED(r), `esperava pausa. stdout=${r.stdout.slice(-300)}`);
});

test('terminal cmd /c "caminho" --help: sem pausa', { skip: !isWin }, () => {
  const r = terminalCmd(makeCopy(), '--help');
  assert.equal(r.status, 0);
  assert.ok(!PAUSED(r), 'sem pausa fora do Explorer');
});

test('PowerShell .\\setup.cmd --help: sem pausa', { skip: !isWin }, () => {
  const r = powershellCall(makeCopy(), '--help');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!PAUSED(r), 'sem pausa no PowerShell');
});

test('SETUP_NO_PAUSE=1 desliga a pausa no duplo clique', { skip: !isWin }, () => {
  const r = explorer(makeCopy(), { SETUP_NO_PAUSE: '1' });
  assert.ok(!PAUSED(r));
});

test('SETUP_PAUSE=1 força a pausa num terminal', { skip: !isWin }, () => {
  const r = terminalCmd(makeCopy(), '--help', { SETUP_PAUSE: '1' });
  assert.ok(PAUSED(r), 'pausa forçada');
});

test('--non-interactive nunca pausa, nem com SETUP_PAUSE=1', { skip: !isWin }, () => {
  const r = terminalCmd(makeCopy(), '--non-interactive --help', { SETUP_PAUSE: '1' });
  assert.ok(!PAUSED(r));
});

test('caminho com outra caixa (C:\\ vs c:\\) ainda casa no Explorer', { skip: !isWin }, () => {
  const copy = makeCopy();
  const flipped = copy.replace(/^[A-Za-z]:/, (d) => (d === d.toUpperCase() ? d.toLowerCase() : d.toUpperCase()));
  const r = explorer(flipped);
  assert.ok(PAUSED(r), 'comparação sem diferenciar maiúsculas');
});

/* ------------------------------------------------ whitelist e injeção */

const INJECTIONS = [
  ['"--skip-up&&echo PWNED"', '"--skip-up&&echo PWNED"'],
  ['--help^&echo X', 'help-caret'],
  ['%PATH%', 'path-expansion'],
];

for (const [arg, label] of INJECTIONS) {
  test(`whitelist recusa ${label} com exit 2 e sem executar`, { skip: !isWin }, () => {
    const cmd = makeCopy();
    const r = rawLine(`"${cmd}" ${arg}`, { SETUP_NO_PAUSE: '1' });
    assert.equal(r.status, 2, `exit 2. stdout=${r.stdout} stderr=${r.stderr}`);
    assert.ok(r.stdout.includes('opcao desconhecida'), 'mensagem de opção desconhecida');
    assert.ok(!/^PWNED\s*$/m.test(r.stdout), 'comando injetado não executou');
    assert.ok(!/^X\s*$/m.test(r.stdout), 'echo injetado não executou');
    assert.ok(!r.stdout.includes('Projeto compose'), 'setup.js não foi iniciado');
  });
}

test('whitelist aceita as opções conhecidas (--create-admin e --rename-company)', { skip: !isWin }, () => {
  const cmd = makeCopy();
  const r = terminalCmd(cmd, '--create-admin --rename-company --help', { SETUP_NO_PAUSE: '1' });
  assert.ok(!r.stdout.includes('opcao desconhecida'), 'nenhuma recusa');
});

test('setup.cmd não reexpande %* depois da whitelist (nenhum "call :run %*")', () => {
  const src = fs.readFileSync(path.join(ROOT, 'setup.cmd'), 'utf8');
  assert.ok(!/call\s+:run/i.test(src), 'sem call :run');
  assert.ok(!/%\*/.test(src), 'sem %* em lugar nenhum');
});

test('setup.cmd está em CRLF', () => {
  const buf = fs.readFileSync(path.join(ROOT, 'setup.cmd'));
  const lf = buf.toString('latin1').split('\n').length - 1;
  const crlf = buf.toString('latin1').split('\r\n').length - 1;
  assert.equal(lf, crlf);
});
