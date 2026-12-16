#!/bin/sh
# Wrapper do setup.js para Linux/macOS.
# Usa o Node do host (>= 18). Se não houver, roda setup.js num container node:20-alpine
# com o projeto montado e o Docker do host (/var/run/docker.sock).
set -eu

# Whitelist (mesmo critério do setup.cmd): só estas opções passam; o argumento não é ecoado.
for a in "$@"; do
  case "$a" in
    --edit|--non-interactive|--skip-up|--create-admin|--rename-company|--force-project|--help|-h) ;;
    *)
      echo "ERRO: opção desconhecida (argumento não exibido por segurança)." >&2
      echo "Opções válidas: --edit --non-interactive --skip-up --create-admin --rename-company --force-project --help" >&2
      exit 2 ;;
  esac
done

DIR=$(cd "$(dirname "$0")" && pwd)
# Git Bash no Windows: node.exe e docker.exe precisam de caminho Windows (C:/...), não /c/...
HOSTDIR=$DIR
if command -v cygpath >/dev/null 2>&1; then HOSTDIR=$(cygpath -m "$DIR"); fi

node_ok() {
  command -v node >/dev/null 2>&1 &&
    node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 18 ? 0 : 1)' >/dev/null 2>&1
}

if node_ok; then
  exec node "$HOSTDIR/setup.js" "$@"
fi

echo "Node >= 18 não encontrado no host: usando container node:20-alpine (requer Docker)." >&2
if ! command -v docker >/dev/null 2>&1; then
  echo "ERRO: Docker não encontrado. Instale o Docker Engine/Desktop ou o Node 18+." >&2
  exit 1
fi

# Modo container exige caminho absoluto POSIX (Linux/macOS). O repo é montado no MESMO caminho do host
# e é o diretório de trabalho: o compose grava esse caminho no label working_dir dos containers, igual ao
# de uma execução nativa. No Windows (Git Bash, caminho C:/...) o Docker recusa -w relativo a drive: use Node 18+.
case "$HOSTDIR" in
  /*) ;;
  *)
    echo "ERRO: modo container exige caminho absoluto Linux/macOS (aqui: $HOSTDIR)." >&2
    echo "No Windows use Node 18+ no PATH: node setup.js (ou setup.cmd)." >&2
    exit 1 ;;
esac

# O container roda como root (para instalar o cliente Docker) e o setup.js devolve a posse
# dos arquivos gerados ao usuário que chamou o script (HOST_UID/HOST_GID).
# COMPOSE_PROJECT_NAME é repassado para o compose não cair no projeto padrão por engano.
TTY_FLAG=-i
if [ -t 0 ]; then TTY_FLAG=-it; fi

exec docker run --rm $TTY_FLAG \
  -v "$HOSTDIR:$HOSTDIR" -w "$HOSTDIR" \
  -v /var/run/docker.sock:/var/run/docker.sock \
  --add-host=host.docker.internal:host-gateway \
  -e SETUP_IN_CONTAINER=1 -e COMPOSE_PROJECT_NAME \
  -e SETUP_ADMIN_NAME -e SETUP_ADMIN_EMAIL -e SETUP_ADMIN_PASSWORD -e SETUP_COMPANY_NAME -e SETUP_COMPANY_ID -e SETUP_ADMIN_SUPER \
  -e HOST_UID="$(id -u)" -e HOST_GID="$(id -g)" \
  node:20-alpine sh -c 'apk add --no-cache docker-cli docker-cli-compose docker-cli-buildx >/dev/null && exec node setup.js "$@"' sh "$@"
