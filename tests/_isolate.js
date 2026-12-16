'use strict';

// Isolamento dos testes. Nenhum teste pode resolver o projeto Docker "pratichat" (a instalação real).
// Cada arquivo de teste usa o próprio projeto pratichat-test-<pid>-<aleatório>, e o ambiente herdado
// perde as variáveis que mudam o comportamento do setup (SETUP_*, COMPOSE_*, DOCKER_*, SEED_*, ...).
// Uso: require('./_isolate').applyToProcess() ANTES de require('../setup.js');
//      isolatedEnv({...}) como env de qualquer processo filho.

const crypto = require('crypto');

const TEST_PREFIX = 'pratichat-test-';
const DANGEROUS = /^(SETUP_|SEED_|CREATE_ADMIN_|RENAME_|COMPOSE_|DOCKER_|HOST_UID$|HOST_GID$)/;
const TEST_PROJECT = `${TEST_PREFIX}${process.pid}-${crypto.randomBytes(3).toString('hex')}`;

function assertTestProject(name) {
  if (typeof name !== 'string' || !name.startsWith(TEST_PREFIX) || name === 'pratichat') {
    throw new Error(`ISOLAMENTO: projeto de teste inválido "${name}" (esperado prefixo ${TEST_PREFIX})`);
  }
  return name;
}

// Ambiente para filhos: herda o resto, sem variáveis perigosas, com projeto de teste obrigatório.
function isolatedEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (!DANGEROUS.test(k)) env[k] = v;
  }
  env.COMPOSE_PROJECT_NAME = TEST_PROJECT;
  const merged = { ...env, ...extra };
  assertTestProject(merged.COMPOSE_PROJECT_NAME);
  return merged;
}

// Aplica o isolamento ao próprio processo de teste (antes de carregar setup.js).
function applyToProcess() {
  for (const k of Object.keys(process.env)) {
    if (DANGEROUS.test(k)) delete process.env[k];
  }
  process.env.COMPOSE_PROJECT_NAME = TEST_PROJECT;
  return TEST_PROJECT;
}

module.exports = { TEST_PREFIX, TEST_PROJECT, DANGEROUS, isolatedEnv, applyToProcess, assertTestProject };
