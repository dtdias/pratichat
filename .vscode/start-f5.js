const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const backendDir = path.join(root, "backend");
const frontendDir = path.join(root, "frontend");
const children = [];
let stopping = false;

function stopChild(child) {
  if (!child || child.exitCode !== null) return;

  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
      stdio: "ignore"
    });
  } else {
    child.kill("SIGTERM");
  }
}

function stopAll(code = 0) {
  if (stopping) return;
  stopping = true;
  children.forEach(stopChild);
  setTimeout(() => process.exit(code), 250);
}

function startChild(label, command, args, cwd) {
  const child = spawn(command, args, {
    cwd,
    env: process.env,
    stdio: "inherit",
    windowsHide: false
  });

  children.push(child);
  child.on("error", error => {
    console.error(`[F5] Falha ao iniciar ${label}: ${error.message}`);
    stopAll(1);
  });
  child.on("exit", (code, signal) => {
    if (stopping) return;
    console.log(`[F5] ${label} encerrou (code=${code}, signal=${signal || "-"}).`);
    stopAll(code || 1);
  });
}

function startDockerContainer(name) {
  const inspect = spawnSync("docker", ["container", "inspect", name], {
    stdio: "ignore"
  });

  if (inspect.error || inspect.status !== 0) {
    console.warn(`[F5] Container ${name} nao existe. Consulte EXECUTAR.md.`);
    return;
  }

  const start = spawnSync("docker", ["start", name], { stdio: "inherit" });
  if (start.error || start.status !== 0) {
    console.warn(`[F5] Nao foi possivel iniciar container ${name}.`);
  }
}

if (!fs.existsSync(path.join(backendDir, ".env"))) {
  console.error("[F5] backend/.env nao encontrado. Consulte EXECUTAR.md.");
  process.exit(1);
}

if (!fs.existsSync(path.join(frontendDir, "build", "index.html"))) {
  console.error("[F5] frontend/build nao encontrado. Execute o build do frontend.");
  process.exit(1);
}

startDockerContainer("pratichat-postgres");
startDockerContainer("pratichat-redis");

const npmCommand = process.platform === "win32" ? "cmd.exe" : "npm";
const npmArgs = process.platform === "win32"
  ? ["/d", "/s", "/c", "npm run dev:server"]
  : ["run", "dev:server"];
startChild("backend", npmCommand, npmArgs, backendDir);
startChild("frontend", process.execPath, ["server.js"], frontendDir);

process.on("SIGINT", () => stopAll(0));
process.on("SIGTERM", () => stopAll(0));
