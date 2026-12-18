# Pipeline de entrada WAHA (etapa 2a)

Recebe os webhooks do WAHA, enfileira por chat e processa com retry em linha, idempotente.
Código: `backend/src/services/InboundMessage/` (regras), `backend/src/services/WahaServices/wahaInbound*.ts` (fila, worker, índice), `backend/src/controllers/WahaWebhookController.ts` (HTTP).

## Fluxo

1. WAHA → `POST /webhooks/waha`. Valida segredo (401) e sessão (404).
2. Mensagem, edição, chamada, ack e revogação: `enqueueWahaInbound` com timeout (`WAHA_INBOUND_ENQUEUE_TIMEOUT_MS`, padrão 3000). Responde **200** depois de enfileirar.
3. Se o enfileiramento estourar o timeout ou falhar (Redis parado/lento): **503** `{error: "Inbound queue unavailable, retry later"}` e log `error` (`waha_webhook_503`, com id do evento e sessão, sem conteúdo nem segredos). O WAHA reentrega.
4. Sessão, reação e demais: inline. Reação é ignorada com log debug.
5. Worker (um por shard): `processWahaInboundJobWithRetry`.

## Ordem por chat e head-of-line

- O Bull não tem grupos. O chat é mapeado para um dos `N` shards por hash (FNV-1a). Cada shard tem concorrência 1: mensagens do mesmo chat passam em série, na ordem de chegada.
- **Head-of-line:** as filas são globais da instalação. Um chat lento, ou um retry longo, ocupa o shard e atrasa cerca de 1/N de todos os chats. `N` é `WAHA_INBOUND_SHARDS` (padrão 8). Aumentar N reduz o impacto, ao custo de menos ordem compartilhada (o ganho é a separação por chat, não a ordem global).
- **Sem retry do Bull** (`attempts: 1`). Um retry do Bull recolocaria o job no fim da fila e reordenaria as mensagens do chat. O retry é feito em linha (abaixo), mantendo o shard ocupado.

## Retry em linha e falha definitiva

- Até `WAHA_INBOUND_RETRY_ATTEMPTS` tentativas (padrão 5), só para erros de infraestrutura (ver "Classificação de erro"), com espera `WAHA_INBOUND_RETRY_BASE_MS × 2^(tentativa-1)` (padrão 2 s): 2, 4, 8, 16 s. Total de ~30 s antes de desistir.
- Enquanto retenta, o shard fica ocupado: a 2ª mensagem do chat só roda depois que a 1ª conclui ou desiste (testado em `wahaInboundProcessor.spec.ts`).
- Falha definitiva: log `error` com `event=waha_inbound_failed`, `messageId`, `chatId`, `kind`, `attempts`, `error` (mensagem da exceção). **Nunca** o corpo da mensagem nem segredos. Depois o registro vai para a lista Redis `waha:inbound:failed` (LPUSH, LTRIM para 1000 entradas). Consulta: `LRANGE waha:inbound:failed 0 49` (ou `listInboundFailures(n)`). O job também fica `failed` no Bull (`removeOnFail: 1000`).

## Idempotência dos efeitos

Ordem em `processInboundMessage`:
1. Se a mensagem ainda não existe: cria contato, calcula as não lidas (sem gravar), cria ticket, cria a mensagem.
2. **Só depois de criar a mensagem** grava as não lidas (`contacts:<contactId>:unreads`) e marca o efeito `unread`.
3. Efeitos (campanha, automação legada, `ticket.fromMe`). Cada um, ao concluir, grava `inbound:done:<whatsappId>:<msgId>:<efeito>` com TTL (`WAHA_INBOUND_DONE_TTL_S`, padrão 7 dias).

Retry com a mensagem já criada: pula a criação, completa só os efeitos sem marcador. Se todos os marcadores existem, a entrega é `duplicate` e nada é repetido.

Efeitos e chaves: `unread`, `campaign`, `automation`.

Limite: se a falha ocorrer entre a criação da mensagem e a gravação do marcador `unread`, o retry conta a não lida uma vez a mais. A janela é de uma operação Redis.

## Chamadas (`call.received`)

- Se a `Message` com o id da chamada já existe, a entrega é ignorada (sem novo aviso e sem nova rejeição).
- Com o setting `call = disabled`: rejeita via `gateway.rejectCall` (se a engine suportar; erro vira log warn), avisa o contato e registra "chamada perdida" (`call_log`) no ticket. Diferença do Baileys: o Baileys age no evento de término (`terminate`); o WAHA age na oferta.

## Índice de conexões

- Mapa `nome da sessão → conexão`, TTL 30 s (`WAHA_CONNECTION_INDEX_TTL_MS`).
- Sessão desconhecida: cache negativo de 5 s (`WAHA_CONNECTION_NEGATIVE_TTL_MS`), para que um WAHA com sessão órfã não force um `findAll` por evento.

## Política de retry do WAHA (pesquisa, não verificada na imagem 11.1)

Fontes: documentação de Events/Webhooks/Sessions do WAHA, discussão #845 do repositório `devlikeapro/waha`, e documentação derivada (DeepWiki, Hookdeck). Os dados de default vêm de fontes secundárias.

- **Quando retenta:** resposta não-2xx e erros de rede. Não há timeout de webhook documentado.
- **Config por sessão:** `config.webhooks[].retries = {policy, delaySeconds, attempts}`. `policy`: `constant` (2, 2, 2, 2 s), `linear` (2, 4, 6, 8 s) ou `exponential` (2, 4.1, 8.4, 16.3 s, com ±20% de jitter).
- **Config global:** `WHATSAPP_HOOK_RETRIES_POLICY`, `WHATSAPP_HOOK_RETRIES_DELAY_SECONDS`, `WHATSAPP_HOOK_RETRIES_ATTEMPTS` (aplicam a todas as sessões; não aparecem em `GET /api/sessions`).
- **Default citado nas fontes secundárias:** 15 tentativas, `constant`, 2 s (≈30 s no total). Depois disso o evento é descartado pelo WAHA, sem reentrega posterior.
- **Cabeçalhos citados (fonte secundária):** `X-Webhook-Id` (repetido em reentrega), `X-Webhook-Request-Id`.

### Proposta (não aplicada)

`buildWahaSessionConfig` (`WahaUtils.ts`) hoje não envia `retries` no webhook. Proposta: incluir `retries: { policy: "exponential", delaySeconds: 2, attempts: 10 }`. Com exponential, as 10 tentativas cobrem cerca de 34 min antes de o WAHA desistir, janela bem maior que os ~30 s do default. Isso cobre uma queda do Redis ou do backend que dure minutos.

Esta mudança toca `WahaUtils.ts` e o fluxo de sessão. Não foi feita nesta etapa. Depende de aprovação, e deve ser testada numa sessão real (o E2E usa stub).

## Variáveis

| Variável | Padrão | Uso |
|---|---|---|
| `WAHA_INBOUND_SHARDS` | 8 | Número de filas (ordem por chat) |
| `WAHA_INBOUND_ENQUEUE_TIMEOUT_MS` | 3000 | Timeout do enfileiramento (depois, 503) |
| `WAHA_INBOUND_RETRY_ATTEMPTS` | 5 | Tentativas em linha por job |
| `WAHA_INBOUND_RETRY_BASE_MS` | 2000 | Base do backoff exponencial |
| `WAHA_INBOUND_DONE_TTL_S` | 604800 | TTL dos marcadores de efeito |
| `WAHA_CONNECTION_INDEX_TTL_MS` | 30000 | TTL do índice de conexões |
| `WAHA_CONNECTION_NEGATIVE_TTL_MS` | 5000 | Cache negativo de sessão desconhecida |
| `WAHA_INBOUND_LOCK_MS` | 120000 | Lock do job (renovado pelo Bull enquanto o worker vive) |
| `WAHA_INBOUND_MAX_STALLED` | 1 | Estagnações toleradas antes de falhar o job |

## Classificação de erro (o que é repetido)

Só **infraestrutura** é repetida (`isTransientError`), reconhecida por código ou nome, nesta ordem:

- Códigos de rede: `ECONNREFUSED`, `ECONNRESET`, `ETIMEDOUT`, `ECONNABORTED`, `EPIPE`, `EAI_AGAIN`, `EHOSTUNREACH`.
- Postgres (`error.original?.code ?? error.parent?.code`): `40P01`, `40001`, `57P01`, `57P03`, `53300` e classe `08xxx` (conexão).
- Nomes de conexão: `SequelizeConnectionError` e variantes, `MaxRetriesPerRequestError` (ioredis).
- WAHA: timeout, sem resposta, 5xx e 429.
- `AppError` com `cause` transitório (ex.: `ERR_SENDING_WAPP_MSG` com WAHA fora) é repetido. A `cause` é não enumerável, então não aparece em logs.
- Mensagem de texto só como último recurso, e só para erro sem código e sem nome próprio (`Error` genérico com frase de rede, ex.: `connection terminated`, `socket hang up`). Erro de negócio que cita "redis" ou "timeout" não é repetido.

Determinísticos (`AppError` de negócio, `SequelizeValidationError`, unique/FK, payload inválido, `TypeError`) vão direto para falha definitiva.

## Segurança: erros não vazam credenciais

Erro do axios carrega `config.headers` (com `X-Api-Key` do WAHA). Por isso:

- `SendWhatsAppMessage` não anexa o erro bruto ao `AppError`: usa `attachCause` (`cause` não enumerável) e manda ao Sentry só o resumo.
- Logs de entrada, do handler de erro (`app.ts`) e de `WahaMessageService` usam `sanitizeError` (`name`, `code`, `status` e mensagem de até 200 caracteres).
- O registro `waha:inbound:failed` grava só o resumo, sem `config` nem `headers`.
- Teste: `JSON.stringify` e o serializer do pino não contêm a chave de teste.
- Fora desta etapa e só reportado: `WahaSessionService.ts` manda erro bruto ao Sentry (linhas 163 e 222).

Erros **determinísticos** vão direto para falha definitiva (uma tentativa, registro e log): `AppError` de negócio, validação, `unique` e chave estrangeira do Sequelize, payload inválido e bugs (`TypeError`). Repetir não muda o resultado.

## Lock e stall das filas

- `lockDuration`: 120 s (`WAHA_INBOUND_LOCK_MS`). O Bull renova o lock do job ativo enquanto o worker vive (a cada metade do lock). O valor só expira se o processo morrer no meio do job.
- `maxStalledCount`: 1 (`WAHA_INBOUND_MAX_STALLED`). Um job que estagnou (worker morreu) mais de N vezes falha em vez de ser reexecutado sem fim.
- Pior caso de um job: 5 tentativas x (20 s de timeout WAHA + 30 s de getGroup/mídia) + esperas 2+4+8+16 s, cerca de 280 s. Como o lock é renovado, 120 s não corta um job saudável.

## Mídia

- Nome determinístico por conexão e id da mensagem: `waha-<whatsappId>-<id><ext>`. O retry reaproveita o arquivo já baixado (sem órfão a cada tentativa).
- Extensão derivada só de `[a-zA-Z0-9]` (fallback `.bin`). Id que some na sanitização usa hash SHA-256 truncado.
- Descarte só do arquivo baixado nesta tentativa (`downloaded: true`). Arquivo reaproveitado não é apagado.
- Download vai para `<nome>.part` e vira o arquivo final só ao concluir.
- Se a criação da mensagem falha depois do download, o arquivo da tentativa é removido (o retry baixa de novo).

## Ack

- Com id no envelope, a chave é o id do envelope.
- Sem id no envelope, a chave inclui o valor do ack (`<msgId>-ack<valor>-<ackName>`). Acks sucessivos da mesma mensagem (1, depois 2) não são descartados como duplicatas.

## Eco do envio e duplicatas

Mensagem enviada pelo próprio sistema (saudação, resposta do atendente) é gravada pelo caminho de envio (`processWahaMessage`). Quando o webhook trouxer o mesmo id, o pipeline cai no ramo "já existe":

- `fromMe`: atualiza `ticket.fromMe` e zera as não lidas do contato.
- Marcador de campanha (`‌`): fecha o ticket (`closeTicketOnCampaignMarker`).
- Não cria a mensagem de novo, não roda a automação legada (só para mensagem recebida) e não confirma campanha.
- A segunda entrega do mesmo eco não repete o fechamento (marcadores `inbound:done:*`).

## Limitações conhecidas

- **Janela de crash (a)**: a saudação legada depende do marcador `automation`, gravado depois do envio. Se o processo morrer entre o envio e a gravação do marcador, o retry pode enviar a saudação de novo. A mesma janela pode contar uma não lida a mais (entre a criação e o marcador `unread`).
- **Redis fora (b)**: a falha definitiva fica só no log (`waha_inbound_failed`). A lista `waha:inbound:failed` não grava sem Redis, então não há registro consultável nesse caso.
- Queda do Postgres ainda derruba o processo por defeito pré-existente em `queues.ts` (`handleVerifySchedules`, fila de agendamentos): rejeição não tratada no Bull. Fora desta etapa.

## Limites e pendências

- Ordem garantida só dentro do shard, e só enquanto o job não falha: um job que falha de vez não bloqueia o shard, mas deixa a mensagem sem entrega (fica no registro `waha:inbound:failed`, sem reprocessamento automático).
- Reenfileiramento manual de falhas não existe nesta etapa.
- O eco do envio (`processWahaMessage`, caminho de envio) continua gravando mensagens fromMe; o pipeline novo as trata como existentes. Ruído a ser tratado na 2b.
- Menu de filas, chatbot, `#`, limite do bot, expediente, saudação, avaliação e N8N/webhook: 2b. OpenAI, Typebot e providers: etapa 3. A automação legada (`processWahaInboundAutomation`) segue no efeito `automation` até a 2b.
