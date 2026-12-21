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
| `WAHA_OUT_OF_HOURS_WINDOW_MS` | 3000 | Janela do aviso de fora do expediente (1 por ticket) |
| `WAHA_INTEGRATION_TIMEOUT_MS` | 10000 | Timeout do POST para N8N/webhook |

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
- Limite de taxa de log de tarefas (`logBackgroundError`): a chave é tarefa + nome do erro + código. Um erro de outro tipo na mesma tarefa não é suprimido pelo primeiro.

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
- Não cria a mensagem de novo, não roda a automação (só para mensagem recebida) e não confirma campanha.
- A segunda entrega do mesmo eco não repete o fechamento (marcadores `inbound:done:*`).

## Automação de entrada (2b)

Roda no efeito `automation`, só para mensagem recebida (`fromMe=false`). Módulo: `services/InboundMessage/automation/`. Ordem (igual ao listener do Baileys):

1. `#` (texto inteiro, com espaços aparados): zera fila e chatbot e reenvia o menu de filas.
2. Avaliação pendente (ticket com usuário e `ratingAt`, atendimento não finalizado): resposta que é só um dígito de 1 a 5 (ver "Avaliação" nas diferenças) grava `UserRating`, envia a mensagem de encerramento e fecha o ticket. Resposta não numérica não é avaliação e segue o fluxo. O pedido de avaliação é enviado pelo fechamento do ticket (`UpdateTicketService`), não aqui.
3. Expediente da empresa (`scheduleType = company`): mensagem de fora do horário, no máximo 1 por janela de `WAHA_OUT_OF_HOURS_WINDOW_MS` (3 s) por ticket (`SET NX PX` no Redis). Não segue.
4. Expediente da fila já atribuída (`scheduleType = queue`): mesma regra. Não segue.
5. Integração da conexão (ticket sem fila, com chatbot ativo): dispara a integração e não segue.
6. Integração ativa no ticket (`useIntegration`, com fila): a mensagem vai para a integração e não segue (sem menu).
7. Ticket sem fila em conexão com filas: menu de filas. Marca `chatbotAt` se estiver vazio.
8. Expediente da fila atribuída agora (mesma regra do passo 4).
9. Conexão SEM filas: saudação da conexão, uma vez. Não repete se a última mensagem enviada já contém a saudação (regra do legado). Conexão com filas nunca recebe a saudação da conexão.
10. Chatbot de opções (ticket com fila e `chatbot` ativo): navegação em dois níveis. Opção inválida reenvia o menu do nível atual. `0` volta um nível. A mensagem que escolheu a fila não é lida como opção.

**Só modo texto.** Botões e listas do legado não foram portados (a UI só oferece texto).

**Escolha de fila** (menu): fila com opções entra com `chatbot` ativo, e o chatbot envia o menu no mesmo passo. Fila sem opções envia a saudação da fila. Fila fora do expediente envia a mensagem de expediente com o rodapé "# Voltar ao Menu Principal" e não entra na fila.

**Limite do bot** (`maxUseBotQueues` e `timeUseBotQueues`): mesmo critério do legado, com duas diferenças:
- A janela é `chatbotAt + N minutos`. O legado usava `setMinutes(getMinutes() + N)`, que conta errado.
- O contador `Ticket.amountUsedBotQueues` não é incrementado em nenhum lugar do código atual. Como no legado, o limite não dispara na prática (o valor é sempre 0).

**Avaliação e Baileys:** a avaliação do WAHA é a implementação única do pipeline (`automation/rating.ts`). A cópia do listener do Baileys segue como estava (não foi extraída, para não mexer no caminho do Baileys nesta etapa).

### Integrações N8N/webhook: formato novo (breaking)

Antes (Baileys), a integração recebia o `WAMessage` inteiro. No WAHA e no pipeline novo, o POST é o DTO abaixo, com o payload original do WAHA em `raw`.

| Campo | Formato novo | Equivalente no Baileys |
|---|---|---|
| `id` | id da mensagem | `key.id` |
| `chatId` | JID do chat (`…@c.us`, `…@g.us`) | `key.remoteJid` |
| `fromMe` | boolean | `key.fromMe` |
| `body` | texto ou legenda | `message.conversation` / `extendedTextMessage.text` / legenda |
| `type` | `mediaType` (`image`, `audio`, `locationMessage`…) ou `chat` | tipo de `message` (`imageMessage`…) |
| `media` | `{url, mimetype, filename}` ou `null` | `imageMessage`, `audioMessage`… |
| `quotedId` | id da mensagem citada ou `null` | `contextInfo.stanzaId` |
| `contact` | `{id, name, number, isGroup}` | `pushName` e JID |
| `ticket` | `{id, status, queueId, userId}` | (não existia) |
| `whatsappId` | id da conexão | (não existia) |
| `timestamp` | epoch em segundos | `messageTimestamp` |
| `raw` | payload original do WAHA | o `WAMessage` inteiro |

Fluxos N8N existentes precisam ser ajustados: o nó que lia `key`/`message` deve passar a ler `chatId`/`body`/`type`. Para a mesma informação do Baileys, use `raw` com o payload do WAHA.

- Timeout: `WAHA_INTEGRATION_TIMEOUT_MS` (padrão **4 s**). Falha (timeout, 4xx/5xx, rede) vai para o log `waha_integration_failed` com resumo sanitizado, e o pipeline segue.
- **Decisão de bloqueio do shard:** o POST é feito com `await`, dentro do shard da conversa, para manter a ordem das mensagens do chat. Um destino lento atrasa só o shard dele (1/N dos chats) por no máximo 4 s por mensagem. Não há retry do POST (um POST repetido duplicaria o efeito no destino). A alternativa (disparar sem aguardar, em fila própria) foi descartada: quebraria a ordem entre a integração e as respostas automáticas do próprio pipeline.
- **Dados sensíveis:** o `raw` (payload original do WAHA) e o `media.url` (URL interna de mídia do WAHA) vão no POST. Eles carregam dados pessoais (número, nome, corpo da mensagem, metadados) e a URL interna. **O destino da integração precisa ser confiável** e estar sob o controle da empresa. Não envie para terceiros sem avaliar isso. A URL de mídia só serve para quem alcança o WAHA interno.
- Typebot e OpenAI: portados na etapa 3a (ver "Bots: OpenAI e Typebot (3a)"). Tipos de integração desconhecidos registram `waha_integration_pending`.

### Remoção do legado do WAHA

- `WahaInboundAutomationService.ts` foi removido. O efeito `automation` (2a) passou a chamar `processInboundAutomation` (2b). Não há automação dupla: o eco do envio não roda automação e a mensagem recebida roda uma vez.

### Idempotência da automação: marcadores por etapa

Cada efeito da automação é uma etapa com marcador no Redis: `inbound:done:<whatsappId>:<msgId>:<etapa>` (TTL `WAHA_INBOUND_DONE_TTL_S`). A etapa grava o marcador DEPOIS do efeito. No retry (mesmo id da mensagem), as etapas já marcadas são puladas e a decisão já tomada é preservada.

| Etapa | Valor gravado | Efeito |
|---|---|---|
| `reset` | `1` | `#` (do cliente ou do atendente): zera fila e chatbot |
| `rating` | `1` | resposta de avaliação consumida |
| `ooh` | `sent` / `debounced` | aviso de expediente (empresa ou fila) |
| `integration_conn` / `integration_ticket` | `1` | POST da integração |
| `queue_choice` | `single` ou `chosen:<id>` | fila atribuída. Marca que a mensagem foi CONSUMIDA como escolha de fila |
| `queue_ooh` | `1` | fila escolhida fora do expediente |
| `queue_greeting_single` | `1` | saudação da fila única (conexão com 1 fila) |
| `queue_greeting` / `queue_integration` | `1` | saudação da fila escolhida; integração da fila |
| `menu` | `1` | menu de filas para opção inválida |
| `chatbot_choice` | id da opção atual ou `null` | opção do chatbot aplicada (ou nenhuma) |
| `chatbot_menu` | `1` | menu do nível atual enviado |
| `greeting` | `sent` / `skipped` | saudação da conexão sem filas |

**Garantias testadas** (`automation/__tests__/retry.spec.ts`):
- Falha no envio do menu depois da escolha de fila: o retry envia só o menu que faltou e NÃO avança o chatbot. A mensagem "2" não é relida como opção (o marcador `queue_choice` diz que ela foi consumida pela escolha de fila, e `chatbot_choice` impede reaplicar a opção).
- Falha de banco antes da decisão do chatbot, depois da escolha: o retry NÃO avança o chatbot (mesma garantia, só pelo `queue_choice`). Um mutante que ignora o marcador faz esse teste falhar.
- Falha depois do menu de opções inválidas: o retry NÃO reenvia o menu (`menu`).
- Falha no envio do aviso de expediente: o retry envia 1 vez (a janela é liberada se o envio falha) e não repete depois.

**Retry depois da escolha de fila (passo 7):** quando `queue_choice` já foi gravado para a mensagem, o passo 7 é reentrado mesmo com o ticket já atribuído, e os `runStep` internos pulam o que saiu. Assim, uma falha na saudação de fila sem opções não deixa a saudação nem a integração de fora. A integração (`queue_integration`) é chamada 1x: o passo 6 não a repete nesta mensagem (`!queueChoiceDone`). Testes em `retry.spec.ts` ("retry depois da escolha de fila: saudação e integração da fila que faltaram"), com regressão para fila com opções. Mutante (passo 7 antigo) faz o teste falhar.

**Migração: `#` do atendente.** O `#` enviado pelo atendente reseta fila e chatbot (como o Baileys), mas NÃO reenvia o menu. O menu sai na próxima mensagem do cliente. Risco herdado do legado: o `#` reseta mesmo com o ticket atribuído a um atendente (`userId`). Quem migra deve saber que um `#` digitado por engano por um atendente tira o atendimento da fila.

**Limitação (crash no meio):** se o processo morrer entre o efeito e a gravação do marcador, o retry repete esse efeito. Vale para POST de integração e para avaliação (`UserRating`), que não são idempotentes no destino. A janela é de milissegundos, mas existe.

### Diferenças em relação ao legado (2b)

- Saudação da conexão: enviada com `formatBody` (variáveis de contato resolvidas). O legado mandava o texto cru. A comparação para não repetir também usa o texto formatado (`"Olá {{name}}"` não repete se a última mensagem enviada é `"Olá Ana"`).
- Avaliação: só um dígito de 1 a 5, com espaços opcionais (`^\s*[1-5]\s*$`). O legado usava `parseFloat` e aceitava respostas como `"2 ótimo"` e `"1.5"`, e clamp para `"7"`. Mudança intencional: essas respostas não são avaliação e seguem o fluxo.
- `#` do atendente (`fromMe`): reseta fila e chatbot, como o legado (decisão desta rodada). Não envia menu e não roda o resto da automação. (O legado também reenviava o menu nesse caso; aqui não, para não falar com o cliente no lugar do atendente.)
- Sem debounce de 1 s/3 s do legado para saudação e expediente da empresa. A saudação não repete pela regra da última mensagem enviada. O expediente é 1 por janela de 3 s por ticket. A mensagem é enviada na hora, não depois da janela.
- Ticket com integração ativa: a mensagem vai para a integração e não recebe menu (o legado seguia para o chatbot em alguns casos).
- Horário: comparação com fração de minuto (`18:00:30` já é depois de `18:00`), como o `moment` do legado.

## Bots: OpenAI e Typebot (3a)

Módulo `services/InboundMessage/bots/`. Os bots falam com o cliente só pelo `BotSender` (WAHA hoje). Despacho em `bots/dispatch.ts`.

### Onde são acionados (pipeline)

- **OpenAI da conexão** (passo 5b): conexão com prompt, ticket sem fila e sem atendente. Conexão com prompt da OpenAI e com filas: só a OpenAI responde; o cliente chega a uma fila apenas pela transferência do prompt (decisão do dono do produto; o legado também enviava o menu, gerando duas respostas). Marcador `openai_conn`.
- **Prompt da fila escolhida** (`queue_prompt_bind` + resposta): fila sem opções com prompt. A escolha grava `promptId` e `useIntegration` no ticket uma vez (`queue_prompt_bind`) e a OpenAI responde. Próximas mensagens: passo 6b (`openai_ticket`), sem repetir a vinculação.
- **Typebot**: integração de fila ou conexão do tipo `typebot` (passos 5, 6 e escolha de fila). O despacho chama `runTypebot`.
- **n8n/webhook**: continua no POST com o DTO novo (seção "Integrações").

### OpenAI (`bots/openai.ts`)

- Conversa por texto: prompt do sistema (nome do cliente só com letras), histórico de texto (`maxMessages`), pergunta. Modelo `gpt-3.5-turbo-1106`, `max_tokens` e `temperature` do prompt.
- Áudio do cliente: transcrição Whisper do arquivo salvo pelo pipeline (`Message.mediaUrl`, só o nome base, dentro da pasta pública).
- Transferência: se a resposta contém `Ação: Transferir para o setor de atendimento`, a ação sai do texto e o ticket vai para a fila do prompt (`queueId`), sem prompt e sem integração. Sem fila no prompt, só tira a ação.
- **Correção do legado**: o `UpdateTicketService` ignora `promptId`, `useIntegration` e `integrationId` no update (só aplica status, fila, atendente, canal, chatbot e opção). Por isso `transferToQueue` aplica a fila pelo serviço e a flag do bot direto no ticket (`ticket.update`). Sem isso a OpenAI continuava depois da transferência. O mesmo vale para o salto de fila do Typebot.
- **Etapas e retry** (marcadores no Redis, `inbound:done:<whatsappId>:<msgId>:<etapa>`): `openai_transcript` (transcrição do áudio), `openai_reply` (JSON com `promptId` e resposta; retry reutiliza, sem nova chamada à IA), `openai_transfer` (transferência aplicada uma vez), `openai_tts` (`{base, mp3}` do áudio), `openai_send` (envio feito; o retry não reenvia). Texto vazio após remover a ação (`TRANSFER_ACTION`) não é enviado (`openai_send` = `empty`).
- **Conteúdo guardado**: `openai_reply` (resposta da IA), `openai_transcript` (transcrição do áudio), `typebot_reply` e `billing_plan` (2ª via) gravam CONTEÚDO, que pode ter dado pessoal. Estes marcadores expiram em `WAHA_BOT_CONTENT_TTL_S` (padrão 3600 s = 1 h); os demais marcadores seguem `WAHA_INBOUND_DONE_TTL_S` (7 dias). Lista em `automation/steps.ts` (`CONTENT_STEPS`). Depois de 1 h, um retry atrasado refaz a chamada paga (documentado).
- **Histórico**: `selectHistory` pega as `maxMessages` mais recentes (consulta em ordem decrescente com limite, depois invertida para ordem cronológica), sem a mensagem atual. O legado pegava as mais antigas. Correção de legado, documentada.
- **Limites de tempo**: chat OpenAI 30 s (`OPENAI_CHAT_TIMEOUT_MS`), Whisper 60 s (`OPENAI_TRANSCRIBE_TIMEOUT_MS`), TTS Azure 20 s (`AZURE_TTS_TIMEOUT_MS`), ffmpeg 20 s (`FFMPEG_TIMEOUT_MS`; processo morto com `SIGKILL` pelo handle do filho). Timeout vira erro com código `ETIMEDOUT` (transitório para o retry).
- **Orçamento do job de bots**: `Budget` por tentativa, `WAHA_BOT_BUDGET_MS` (padrão 110000). Deve ficar abaixo do `lockDuration` do Bull (120000), senão o job expira com o lock ainda ativo. Esgotado, a chamada seguinte falha com `ETIMEDOUT` antes de chamar a API. **Tentativas por tipo de erro:** erro de etapa de bot (OpenAI, Typebot, integração, 2ª via) tem 2 tentativas em linha (`WAHA_BOT_RETRY_ATTEMPTS`, padrão 2); os demais erros de entrada seguem com 5 (`WAHA_INBOUND_RETRY_ATTEMPTS`). Bull attempts=1. Motivo: cada tentativa de bot pode gastar até o orçamento de 110 s, e o shard fica ocupado nesse tempo. **Pior caso de head-of-line** por shard: 2 × 110 s + 2 s de espera ≈ 3,7 min (antes, 5 × 110 s ≈ 9–10 min). O retry continua sem repetir efeito pago (marcadores). Escolha: limitar tentativas por tipo de erro, em vez de propagar um orçamento total pelo job (exigiria mudar o contrato do `runWithRetry` e dos bots).
- **Temporários do TTS** (`.wav` e `.mp3`): apagados em `finally` cobrindo síntese e envio, em todos os caminhos (inclusive falha de síntese e de envio).
- Voz: `voice = texto` envia texto. Outra voz: TTS Azure (`voiceKey`, `voiceRegion`), converte para mp3 (ffmpeg) e envia como voz (`sendMedia` do gateway). Os arquivos temporários são apagados mesmo se o envio falhar.
- `OPENAI_BASE_URL` troca a base da API (proxy ou ambiente de teste). Padrão: a da OpenAI.
- Erros: `safeOpenAiError` devolve só código, status e mensagem curta (sem o cabeçalho `Authorization`). A chave nunca vai para o log. Testado nos logs do E2E.

### Typebot (`bots/typebot.ts`)

- Contrato da API v1: `POST {url}/api/v1/typebots/{slug}/startChat` e `POST {url}/api/v1/sessions/{id}/continueChat`. **Risco:** depende da versão do Typebot; uma versão com outro contrato quebra a integração.
- Sessão no ticket: `typebotSessionId`, `typebotStatus`, `useIntegration`, `integrationId`. Expiração: `typebotExpires` (minutos sem atividade) zera a sessão.
- Palavras de `typebotKeywordFinish` (fecha o ticket: pede a avaliação antes, pelo fluxo legado) e `typebotKeywordRestart` (zera a sessão e envia `typebotRestartMessage`).
- Comando `#{...}` no fluxo: `stopBot` (devolve o ticket ao sistema) ou `queueId`/`userId` (transfere).
- Mensagens: texto (rich text formatado para WhatsApp: negrito, itálico, sublinhado, link), imagem, áudio (como voz), escolha (`▶️` por item). Cada mensagem tem presença "digitando" (`startTyping`/`stopTyping`) e atraso `typebotDelayMessage`.
- Falha de API (4xx/5xx/timeout em startChat ou continueChat): a sessão é zerada, o erro é relançado sem configuração/headers, e o pipeline registra. `TYPEBOT_TIMEOUT_MS` (15 s).
- Falha de **envio** ao WhatsApp não zera a sessão. Marcadores `typebot_reply` (resposta do start/continueChat) e `typebot_sent:<índice>` (item enviado). O retry reutiliza a resposta e continua do item seguinte, sem chamar o Typebot de novo.
- Reinício (`typebot_restart`) e encerramento (`typebot_finish`) gravam marcador: o retry não repete a ação.
- **Janela residual fechada (3b)**: a resposta da API (startChat e, se houver, continueChat) é gravada em `typebot_reply` ANTES de persistir a sessão no ticket. Se o processo cair entre as duas, o retry lê `typebot_reply`, não refaz o startChat e grava a sessão (idempotente). Teste: `typebot.spec.ts`, "janela residual fechada".
- Diferença: o legado tinha `isBot` no ticket, mas esse campo não existe no modelo (o update era ignorado). Não foi portado.

### Dependências e isolamento

- SDK da Azure e ffmpeg são carregados só na hora do TTS (não pesam nos testes).
- Nenhum teste chama API externa: OpenAI, Typebot e Azure são fakes ou stubs.
- Dados pessoais e URL: o log de erro não leva a chave da OpenAI, o cabeçalho `Authorization`, nem a configuração do axios. Não foi feita revisão de PII de todos os logs do pipeline (fora do escopo da 3a).
- Mídia por URL (ex.: imagem do Typebot): `mediaUrl` grava a URL externa. Mídia do TTS grava só o nome do arquivo. Sem id devolvido pelo gateway, não grava Message (o eco do WAHA cria, sem duplicar).

## 2ª via de boleto e Pix: Asaas (3b-A)

Módulo `services/InboundMessage/bots/billing/`. Gatilho: ticket já atribuído à fila **"2ª Via de Boleto"** ou **"2 Via de Boleto"** (nomes do legado), mensagem do cliente (não `fromMe`), sem a escolha de fila desta mensagem. Passo 2b da automação (`automation/index.ts`), antes do expediente. O legado (`WbotServices/providers.ts`, Baileys) continua até a etapa 5.

**Escopo da 3b-A: só Asaas** (texto histórico; atualizado na 3b-B). MK-Auth foi portado na 3b-B (ver "2ª via MK-Auth"). IXC/"Religue de Confiança" ainda não: se a empresa só tem IXC configurado, nada é enviado e o log `billing_provider_pending` registra. Sem nenhum provedor: log `billing_not_configured`.

### Fluxo (legado preservado, com as correções abaixo)

1. CPF/CNPJ: separadores removidos (`.`, `-`, `/`, espaço, `,`), só dígitos, mais de 2 caracteres. Inválido (dígitos verificadores) → "Este CPF/CNPJ não é válido!" (1x). Não numérico ou de 2 caracteres ou menos → silêncio (legado).
2. "Aguarde! Estamos consultando na base de dados!" (1x).
3. Consultas ao Asaas (só GET, token no header `access_token`): cadastro por CPF; vencidas (`OVERDUE`); se não houver, a pendente mais antiga (`PENDING`, ordenada por vencimento); Pix (`pixQrCode`); código de barras (`identificationField`).
4. Monta o **plano** (lista de itens: texto, QR do Pix, encerramento) e grava em `billing_plan` ANTES de enviar. Cada item enviado tem marcador `billing_sent:<i>`.
5. Encerramento: `UpdateTicketService` com `status: closed`. Com `userRating` ligado, o legado pede a avaliação antes; o ticket fica `pending` até a resposta (comportamento preservado).

### Retry

- Consulta NÃO se repete: o plano fica no marcador. Falha de envio no meio → o retry segue do item que falhou.
- Erro transitório do ERP (rede, timeout, 5xx, 429) → propaga → retry em linha (2 tentativas, ver "Tentativas por tipo de erro"). Consulta é leitura: refazer não tem efeito externo.
- Erro não transitório (ex.: 400) → mensagem de erro e a conversa não fecha. Se o erro for no Pix ou no código de barras, o boleto já montado sai antes da mensagem de erro.

### Correções em relação ao legado

- Valor: o legado imprimia `R$ R$ 150,00` (prefixo duplicado). Agora `R$ 150,00`.
- Código de barras `invalid_action`: pula o código e fecha (igual).
- Pix com `success` falso: fica no boleto, sem fechar (igual).
- Erro do ERP no meio: legado era silencioso ou fechava (inconsistente); agora mensagem de erro e sem fechar.
- Sem pendente nem vencida: mensagem de erro (legado lançava exceção).
- `ipmkauth.value`/outros settings: leitura com null-check (`readSetting`), sem exceção.
- Validação de CPF/CNPJ: dígitos verificadores padrão (mesma regra para CPF; CNPJ com a regra padrão). Testes: `billing/__tests__/cpf.spec.ts`.
- Não roda para `fromMe` (legado rodava para toda mensagem da fila).
- Puppeteer (geração de PDF do legado) não foi portado: o bloco era código morto (a IIFE nunca era chamada).
- `sendMessageLink` não foi portado (só o caminho do Baileys tinha).

### QR do Pix (local)

`chart.googleapis.com` respondeu **404** no teste de 2026-12-18 (texto fictício, uma chamada GET): a API do Google foi descontinuada. O QR é gerado localmente com o pacote `qrcode@1.5.4` (+ `@types/qrcode@1.5.5`), em PNG temporário em `public/`, apagado em `finally`. Envio como imagem (`sendMedia` com `path`).

### Segurança

- Token do Asaas: só no header; erro do ERP sai como `erro no ERP (HTTP <status>)` ou `(<código>)`, sem URL, sem configuração e sem cabeçalhos. Teste E2E: o token não aparece nos logs do backend.
- Mensagem do cliente (CPF) não é gravada em log; os marcadores de plano (`billing_plan`, com nome e valores) expiram em `WAHA_BOT_CONTENT_TTL_S`.

### Configuração

- `ASAAS_BASE_URL` (padrão `https://www.asaas.com/api/v3`; usado no E2E com stub), `ASAAS_TIMEOUT_MS` (15 s por consulta, dentro do orçamento do bot).
- `BILLING_SEND_DELAY_MS` (padrão 2000, como o legado; 0 no E2E).

### Dados guardados e visibilidade

- **`billing_plan` guarda dado financeiro** (nome do cliente, número da fatura, valor, vencimento, link da fatura, código Pix e linha digitável) no Redis por **1 h** (`WAHA_BOT_CONTENT_TTL_S`). Não guarda credenciais: o token do Asaas nunca entra no plano.
- **Mudanças visíveis ao cliente em relação ao legado:**
  - valor sai com um só `R$` (o legado imprimia `R$ R$`);
  - erro do ERP no meio do fluxo: o ticket **fica aberto** com a mensagem "Ocorreu um erro! Digite # e fale com um Atendente" (o legado fechava ou era silencioso, conforme o caminho);
  - sem pendente nem vencida: mensagem de erro, sem fechar (o legado lançava exceção);
  - settings ausentes ou vazios não geram exceção: a 2ª via simplesmente não responde.
- **Gatilho:** continua pelo **nome da fila** ("2ª Via de Boleto" ou "2 Via de Boleto"), como no legado. Renomear a fila no sistema desliga a 2ª via sem aviso. Follow-up: vincular a fila a um tipo de bot.
- **Teste manual recomendado antes de produção:** conta **sandbox do Asaas** com um cliente de teste (CPF válido), uma fatura vencida e uma pendente. Os testes desta etapa usam stub; os campos da API real (`pixQrCode.payload`, `identificationField`, `invoiceUrl`) estão pendentes de confirmação.
- **Risco pré-existente (follow-up):** pode haver mais de uma linha em `Settings` para a mesma chave e empresa (a massa padrão cria a linha vazia e o cadastro cria outra). `findOne` lê a primeira. Se ela estiver vazia, o bot de 2ª via é pulado sem aviso. Sugestão: índice único em (`key`, `companyId`) e log `billing_not_configured` quando a fila de 2ª via não tem provedor configurado.

### Testes

- Unitários (sem ERP real): `billing/__tests__/asaas.spec.ts` (cliente, vencidas/pendentes, Pix, código de barras, erros, orçamento), `router.spec.ts` (gatilho, configuração, fluxo, retry sem nova consulta, QR temporário, erro sanitizado), `cpf.spec.ts`.
- E2E com stub do Asaas (`asaas-stub-3b.js`, porta 3102): 12 cenários (menu, vencida, pendente, retry no meio do plano, ERP 503 no Pix, CPF inválido, não localizado, fromMe, token nos logs).

## 2ª via MK-Auth (3b-B)

Módulo `bots/billing/mkauth.ts` (plano, mesmo modelo do Asaas) e `router.ts` (provedor e desbloqueio). Mesmo gatilho (fila "2ª Via de Boleto" / "2 Via de Boleto").

### Escolha do provedor (um por mensagem)

1. **Asaas** se o setting `asaas` está preenchido (prioridade, como na 3b-A).
2. **MK-Auth** se `ipmkauth`, `clientidmkauth` e `clientsecretmkauth` estão **todos** preenchidos.
3. Senão: se IXC está configurado (`ipixc` + `tokenixc`): IXC (ver "2ª via IXC e Religue (3b-C)").
4. Senão: log **`billing_not_configured`** (fila de 2ª via sem nenhum provedor configurado). Skipped: o fluxo normal segue.

Mudança em relação ao legado: o legado respondia com **todos** os provedores configurados (MK-Auth, Asaas e IXC, em sequência). Agora responde um só, por ordem de prioridade.

### Fluxo MK-Auth

- Autenticação: `GET {ipmkauth}/api/` com Basic (`clientidmkauth`/`clientsecretmkauth`) → token. O token vai no header `Authorization: Bearer` das consultas. **Nunca** vai para marcador nem para log.
- Consulta: `GET /api/cliente/show/{cpf}`. Resposta `"NULL"` → "Cadastro não localizado". 404 → "Não consegui encontrar seu cadastro" (legado).
- Plano: cadastro, boleto (fatura, valor, vencimento, link), linha digitável, Pix copia-e-cola (QR local, como no Asaas). Encerramento.
- **Desbloqueio de confiança** (cliente com `bloqueado: "sim"`): é uma **AÇÃO no ERP** (`GET /api/cliente/desbloqueio/{uuid}`, o mesmo método do legado). Regras:
  - o marcador `mkauth_unlock` é checado antes; se já existe, **nenhuma chamada** ao ERP é feita de novo;
  - o resultado (`ok` ou `failed`) é gravado **logo após a chamada** e **antes** dos textos de resultado; retry só reenvia os textos;
  - erro no desbloqueio (inclusive rede ou timeout, em que o efeito pode ter ocorrido) vira `failed` e **não é repetido**: o cliente recebe "Opss! Algo de errado aconteceu! Digite # ..." e o **ticket fica aberto** para o atendente (o legado fechava). Sem encerramento nesse caso.
  - o desbloqueio refaz a autenticação (o token do plano não é guardado).
- Testes: `mkauth.spec.ts` (plano, erros, desbloqueio) e `routerMkauth.spec.ts` (escolha do provedor, desbloqueio 1x com falha de envio depois, falha do ERP sem repetir).

### Mudanças visíveis ao cliente (MK-Auth)

- Valor com um só `R$` (o legado imprimia `R$ R$` também aqui).
- **Mensagem de PDF removida:** o legado dizia "Agora vou te enviar o boleto em *PDF*" e enviava o texto `[object Object]` (bug). O PDF nunca era gerado (o bloco do puppeteer era código morto). Nenhuma promessa de PDF agora.
- Desbloqueio com falha: ticket aberto + mensagem de erro (ver acima).
- Data de vencimento: aceita `aaaa-mm-dd` (com ou sem hora) e devolve `dd/mm/aaaa`; outro formato sai como veio.
- Linha digitável ausente/null: o item não sai (sem "null"/"undefined") e o cliente recebe "Não consegui gerar a linha digitável agora. Use o link do boleto acima para pagar." (o Asaas trata o código de barras do mesmo jeito).
- Desbloqueio já feito na janela: aviso de desbloqueio recente com atendente (ver "Limite de desbloqueio por cliente"). Mudança em relação ao legado, que liberava de novo a cada mensagem.

### Segredos em GET /settings (corrigido na rodada 1)

- Chaves de credencial (`services/SettingServices/sensitiveSettings.ts`): `asaas`, `tokenixc`, `clientsecretmkauth`, `clientidmkauth`. `ipmkauth` e `ipixc` são endereços de ERP e seguem visíveis.
- **Login e demais respostas que trazem a empresa** (`POST /auth/login`, `POST /auth/refresh_token`, criação de usuário, `SerializeUser`): `company.settings` passa por `publicCompany` (mesma máscara) para **todos os perfis**, inclusive admin. Motivo: o frontend usa do login só `campaignsEnabled` (não sensível); credenciais saem só em `GET /settings`, e só para admin. `GET /auth/me`, `GET /users` e `GET /users/:id` já não trazem settings (`ShowUserService` e `ListUsersService` só incluem `Company` com `id` e `name`).
- Testes: `helpers/__tests__/SerializeUser.spec.ts` (atendente e admin: sem valor; demais campos intactos; empresa nula). E2E HTTP `e3c-session-http` (15/15): login, refresh, `/auth/me`, `/users/:id`, `/users` e `/settings` como admin e como atendente; grep do segredo no corpo: atendente = 0 em todas; admin = 0 em tudo, exceto `GET /settings` (por desenho).
- **Fora do escopo desta etapa (follow-up, não verificado a fundo):**
  - `GET /companies` (super) devolve os settings de todas as empresas;
  - rotas de Prompt (`apiKey`, `voiceKey`) e QueueIntegrations (`urlN8N` e tokens) podem expor credenciais a não-admin.
- `GET /settings`: **admin** recebe os valores. **Demais perfis** (atendente, supervisor) recebem essas chaves com `value: ""` e `configured: true|false`. Os demais settings saem como estão (o sistema precisa deles para o comportamento).
- Broadcast por socket (`company-<id>-settings`, após PUT): sai sem o valor de credencial, para todos os sockets da empresa.
- `PUT /settings/:key` continua só para admin (403 para os demais).
- Quem consome `GET /settings` fora da tela de Configurações (filas, tickets, campanhas) só lê chaves de comportamento: nenhuma delas é credencial, então nada quebra.
- Testes: `controllers/__tests__/SettingController.spec.ts` (admin vê, atendente mascarado, broadcast sem segredo, 403). E2E HTTP: `e3c-settings-http` (7/7, contra o backend real: admin e atendente).

### Tela de Configurações: só admin também pela URL

- Rota `/settings` no frontend com `adminOnly` (`routes/Route.js`): atendente ou supervisor que digita a URL é redirecionado para `/`. Enquanto o usuário carrega, a tela não renderiza. Teste: `routes/Route.adminOnly.test.js`.

### Limite de desbloqueio por cliente (proteção NOVA, não existe no legado)

- Antes da ação, reserva a janela: `SET ... NX` (via `cacheLayer.setIfAbsent`, com TTL em ms) na chave `<provedor>:unlock:<companyId>:<clientId>`. Para o MK-Auth: `mkauth:unlock:<companyId>:<uuid_cliente>`. TTL = `WAHA_TRUST_UNLOCK_WINDOW_S` (padrão **172800**, 48 h).
- Se a chave já existe, **não há chamada ao ERP** e o ticket fica aberto para o atendente (resultado `limited` no marcador `mkauth_unlock`). O **valor** da chave guarda o resultado da ação:
  - `ok` (o desbloqueio foi feito): "Já houve um desbloqueio recente para o seu acesso, então não consigo liberar de novo automaticamente. Digite *#* e fale com um atendente para verificarmos juntos.";
  - `failed` ou `pending` (falha do ERP, ou ação em curso): texto **neutro** "Não consigo liberar seu acesso automaticamente agora. Digite *#* e fale com um atendente.". Não afirma que houve desbloqueio.
- A reserva vale **mesmo se a tentativa falhar**: não há como saber se o ERP aplicou o efeito. Falha → atendente.
- Ao registrar o resultado, a janela é renovada por inteiro (a janela conta do último registro, até 48 h depois; a diferença é de segundos, o tempo da chamada ao ERP).
- Crash entre a reserva e o marcador: o retry vê a chave que ele mesmo gravou e responde `limited` (sem ERP). Efeito seguro: não há desbloqueio duplicado; o caso cai no atendente.
- Função reutilizável: `billing/trustUnlock.ts` (`reserveTrustUnlock(prefixo, companyId, clientId)`). O IXC (3b-C) usa a mesma função com outro prefixo.
- Testes: `routerMkauth.spec.ts` (2º desbloqueio em outra mensagem dentro da janela → 0 chamadas ao ERP; falha reserva a janela; empresas e clientes independentes) e E2E `M9` (2º pedido após desbloqueio feito → sem chamada, aviso "já houve") e `M10` (2º pedido após falha → sem chamada, aviso neutro).

### Frontend (Settings)

- Campos do MK-Auth reativados em `Settings/Options.js`: IP do MK-Auth, Client Id, Client Secret (senha). Gravam pelos keys `ipmkauth`, `clientidmkauth`, `clientsecretmkauth` (`PUT /settings/:key`, admin).
- Teste de render e de gravação: `Options.mkauth.test.js` (vitest, 6/6). Build do frontend: `vite build` OK.
- Bloco do IXC reativado na 3b-C (IP e Token, `ipixc` e `tokenixc`; token mascarado para não-admin). Teste: `Options.mkauth.test.js` (6/6 com o bloco IXC).
- Instalação do frontend: `npm ci --legacy-peer-deps` (há conflito de peer entre `@material-ui/core` 4 e React 18; é o estado atual do projeto).

## 2ª via IXC e Religue (3b-C)

Módulo `bots/billing/ixc.ts`, `http.ts` (`BillingHttp.send`, GET ou POST com corpo) e `router.ts`. Webservice v1 do IXC: `{ipixc}/webservice/v1/<recurso>`, Basic com `tokenixc`, header `ixcsoft: listar` nas listagens.

- **2ª via** (fila "2ª Via de Boleto"): IXC é o terceiro provedor (depois de Asaas e MK-Auth). Consulta: `cliente` (CPF/CNPJ), `fn_areceber` (fatura em aberto mais antiga), linha digitável, `get_pix` (QR local), `cliente_contrato` (status da internet, `A` = ativo). Bloqueado → item de desbloqueio.
- **Religue de Confiança / Liberação em Confiança** (fila nova no WAHA, só IXC): cliente → contrato. Ativo → "não está bloqueada" e fecha. Bloqueado → desbloqueio.
- **Desbloqueio** (AÇÃO no ERP): `POST desbloqueio_confianca` com `id` do contrato. Mesmas regras do MK-Auth: marcador `ixc_unlock` (JSON com resultado e mensagem do ERP) gravado logo após a chamada; retry não repete; falha → ticket aberto; limite de 48 h por cliente com `reserveTrustUnlock("ixc", ...)`.
- Após o desbloqueio, rádio (`GET radusuarios`, leitura): confirmou → "Fiz os procedimentos…"; senão → "retire o equipamento" + "veja se voltou". Erro no rádio = não confirmou (texto de retirar o equipamento).
- Erros de rede saem sem URL nem token (`safeHttpError`).

Mudanças em relação ao legado:
- **`get_boleto` como no legado, só se a fatura não estiver impressa** (`impresso !== "S"`). É uma escrita leve no ERP (marca o boleto como impresso); no IXC a `linha_digitavel` pode só existir depois. Fluxo: `get_boleto` (1x, marcador `ixc_printed:<fatura>`) → reconsulta `fn_areceber` → linha no plano. O PDF retornado é descartado (o bot não envia PDF). Se mesmo assim faltar a linha, o cliente recebe o texto alternativo "Não consegui gerar a linha digitável agora…". Erro transitório no `get_boleto` refaz a etapa (marcador não gravado); erro definitivo é registrado como feito e o plano segue. Retry do envio nunca repete o `get_boleto` (o plano é marcado).
- **Janela de 48 h antes do texto de desbloqueio:** na 2ª via e no religue, o estado da janela é lido ANTES de montar o plano. Se a janela já foi usada (`ok` ou `failed`), o cliente recebe só o texto de limite (ok: "já houve um desbloqueio recente…"; falha: texto neutro), sem "vi também … Vou desbloquear" e sem item de ação. Antes, o texto saía e só depois o limite aparecia.
- **Falha do desbloqueio consome a janela de 48 h** (como no MK-Auth): não há como saber se o ERP aplicou o efeito. Novo pedido na janela não chama o ERP.
- **Mensagem do ERP no marcador `ixc_unlock`:** a `mensagem` devolvida por `desbloqueio_confianca` fica guardada no marcador JSON por **7 dias** (TTL padrão de marcador; não é de conteúdo, então não usa o TTL de 1 h). Não é gravada em log (o log só recebe o erro sanitizado). Não foi verificado o conteúdo real que o IXC devolve nessa mensagem: a suíte usa texto de teste.
- `cliente_contrato` sem contrato: erro de consulta (OPSS). O legado tratava como bloqueado e desbloqueava com id indefinido.
- Limite de 48 h por cliente (proteção nova, como no MK-Auth).

Testes: `ixc.spec.ts` (13: planos, status, ação única, retry, limite na janela, falha sem repetir, erro sem segredo). `router.spec.ts` e `routerMkauth.spec.ts`: "IXC configurado sem suporte a corpo no HTTP do teste" → `billing_failed`, OPSS, `handled`.

E2E (stub IXC na porta 3104, banco isolado, backend dist): `ixc-run` 20/20 (2ª via completa com `get_boleto` 1x e linha após reconsulta; sem contrato; bloqueado; religue ativo; falha de desbloqueio; rádio em erro; falha de envio com retry sem novo `get_boleto` nem nova ação; 2º pedido 48 h após falha e após sucesso; 2ª via com janela já usada (ok e falha) sem o texto "vou desbloquear"; CPF inválido; não cadastrado; fromMe; token fora dos logs; `get_boleto` no máximo 1x por fatura). Sessão e settings HTTP com `tokenixc` configurado: 9/9 (atendente 0 ocorrências). Regressões com o código atual: 3b-A 12/12, 3b-B 12/12, 2b 15/15 (fixture da fila "Fora do horário" fechada em todos os dias; antes dependia do dia da semana), 3a 11/11.

## Limitações conhecidas

- **Janela de crash (a)**: a saudação legada depende do marcador `automation`, gravado depois do envio. Se o processo morrer entre o envio e a gravação do marcador, o retry pode enviar a saudação de novo. A mesma janela pode contar uma não lida a mais (entre a criação e o marcador `unread`).
- **Redis fora (b)**: a falha definitiva fica só no log (`waha_inbound_failed`). A lista `waha:inbound:failed` não grava sem Redis, então não há registro consultável nesse caso.
- Queda do Postgres ainda derruba o processo por defeito pré-existente em `queues.ts` (`handleVerifySchedules`, fila de agendamentos): rejeição não tratada no Bull. Fora desta etapa.

## Limites e pendências

- Ordem garantida só dentro do shard, e só enquanto o job não falha: um job que falha de vez não bloqueia o shard, mas deixa a mensagem sem entrega (fica no registro `waha:inbound:failed`, sem reprocessamento automático).
- Reenfileiramento manual de falhas não existe nesta etapa.
- O eco do envio (`processWahaMessage`, caminho de envio) continua gravando mensagens fromMe; o pipeline novo as trata como existentes. Ruído a ser tratado na 2b.
- OpenAI e Typebot: etapa 3a (ver "Bots: OpenAI e Typebot (3a)"). `providers.ts` (ainda no Baileys até a etapa 5): MK-Auth, Asaas, IXC e Religue portados (3b-A, 3b-B, 3b-C).
- Automação de entrada (2b): ver a seção seguinte. A automação legada do WAHA (`WahaInboundAutomationService`) foi removida nesta etapa.
