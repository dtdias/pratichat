import gracefulShutdown from "http-graceful-shutdown";
import app from "./app";
import { initIO } from "./libs/socket";
import { logger } from "./utils/logger";
import { StartAllWhatsAppsSessions } from "./services/WbotServices/StartAllWhatsAppsSessions";
import Company from "./models/Company";
import { startQueueProcess } from "./queues";
import { TransferTicketQueue } from "./wbotTransferTicketQueue";
import cron from "node-cron";
import { startWahaInboundProcessing } from "./services/WahaServices/wahaInboundProcessor";
import { errorLogFields } from "./services/WahaServices/safeError";
import { logBackgroundError, runGuarded } from "./utils/guardAsync";
import { bootWithRetry, BootDeps } from "./utils/bootRetry";

// Rejeição não tratada: o processo segue (só registra, com resumo sanitizado e limite de taxa).
// Motivo: queda do PostgreSQL/Redis não pode derrubar o backend por promessa solta.
process.on("unhandledRejection", (reason: unknown) => {
  logger.error({ event: "unhandled_rejection", ...errorLogFields(reason) }, "[process] rejeição não tratada");
});

// Exceção síncrona não tratada: o estado do processo fica indefinido. Decisão: registrar e encerrar
// com código 1 (o Docker com restart: unless-stopped sobe o backend de novo). Não continuar rodando.
process.on("uncaughtException", (error: Error) => {
  logger.fatal({ event: "uncaught_exception", ...errorLogFields(error) }, "[process] exceção não tratada; encerrando");
  setTimeout(() => process.exit(1), 500);
});

// Boot: falha de infraestrutura (banco, Redis) é repetida com backoff e, se persistir, encerra (exit 1).
const bootDeps: BootDeps = {
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
  log: (level, data, message) => logger[level](data, message),
  exit: code => setTimeout(() => process.exit(code), 500)
};

const server = app.listen(process.env.PORT, () => runGuarded("boot", async () => {
  // Workers da entrada WAHA: fila por shard (concorrência 1) com retry em linha
  startWahaInboundProcessing();

  const companies = await bootWithRetry("listar empresas", async () => Company.findAll(), bootDeps);
  if (!companies) return;

  // allSettled por empresa: uma empresa com falha ao reconectar não impede as filas de iniciarem
  const results = await Promise.allSettled(companies.map(c => StartAllWhatsAppsSessions(c.id)));
  results.forEach(result => {
    if (result.status === "rejected") {
      logger.error({ event: "boot_session_failed", ...errorLogFields(result.reason) }, "[boot] falha ao iniciar sessões de uma empresa");
    }
  });

  const queuesStarted = await bootWithRetry("iniciar filas", async () => {
    await startQueueProcess();
    return true;
  }, bootDeps);
  if (!queuesStarted) return;
  logger.info(`Server started on port: ${process.env.PORT}`);
}));

cron.schedule("* * * * *", async () => {

  try {
    // console.log("Running a job at 01:00 at America/Sao_Paulo timezone")
    logger.info(`Serviço de transferencia de tickets iniciado`);

    await TransferTicketQueue();
  }
  catch (error) {
    // com limite de taxa: durante queda do banco, o mesmo erro não entra a cada minuto
    logBackgroundError("TransferTicketQueue", error);
  }

});

initIO(server);
gracefulShutdown(server);
