# WhatsApp Gateway (WAHA)

Camada única de envio e consulta do WhatsApp. Implementada em
`backend/src/services/WhatsAppGateway/index.ts`, sobre o `WahaClient`
(`backend/src/services/WahaServices/WahaClient.ts`).

Só atende conexões com `provider = "waha"`. Para outra conexão, os métodos
lançam `WhatsAppGatewayError` com código `WAHA_PROVIDER_NOT_WAHA`. O ramo
legado (Baileys) continua nos chamadores, atrás de `isWahaProvider`, e sai na
etapa 5.

## Uso

```ts
import { WhatsAppGateway } from "../services/WhatsAppGateway";

await WhatsAppGateway.sendText(whatsapp, "+55 11 99999-0000", "oi", { replyTo: msgId });
await WhatsAppGateway.sendMedia(whatsapp, chatId, { type: "image", url, mimetype: "image/png", caption: "legenda" });
const { exists, chatId } = await WhatsAppGateway.checkExists(whatsapp, "5511999990000");
const url = await WhatsAppGateway.getProfilePicture(whatsapp, "5511999990000"); // string | null
```

`chatId` aceita número (com máscara) ou JID. Ver "Identificadores" abaixo.

## Métodos

| Método | Endpoint WAHA | Retorno |
|---|---|---|
| `sendText(wa, chatId, text, {replyTo?})` | `POST /api/sendText` | `{ id, raw }` |
| `sendMedia(wa, chatId, media)` | `sendImage` / `sendVideo` / `sendFile` / `sendVoice` | `{ id, raw }` |
| `sendSeen(wa, chatId)` | `POST /api/sendSeen` | `void` |
| `startTyping(wa, chatId)` / `stopTyping` | `POST /api/startTyping` / `stopTyping` | `void` |
| `checkExists(wa, number, opts?)` | `GET /api/contacts/check-exists` | `{ exists, chatId \| null }` |
| `getProfilePicture(wa, contactId, opts?)` | `GET /api/contacts/profile-picture` | `string \| null` |
| `getGroup(wa, groupId, {withParticipants?, ...opts})` | `GET /api/{session}/groups/{id}` (+ `/participants/v2`) | `{ id, subject, participants? }` |
| `getContacts(wa, {limit?, offset?, ...opts})` | `GET /api/contacts/all` | `{ contacts, limit, offset, hasMore }` |
| `getAllContacts(wa, {pageSize?, maxContacts?})` | idem, percorre páginas | `Array<{ id, name }>` |
| `rejectCall(wa, from, callId)` | `POST /api/{session}/calls/reject` | `void` |

`media.type`: `image`, `video`, `document`, `audio` (enviado como arquivo) e
`voice` (nota de voz, `convert: true`). Informe exatamente uma fonte: `url`,
`path` (lida e enviada em base64) ou `base64`.

## Opções de chamada: timeout e modo interativo

- `timeoutMs`: sobrescreve o timeout desta chamada.
- `interactive: true`: caminho de request do usuário. Usa `WAHA_INTERACTIVE_TIMEOUT_MS`
  (padrão 8000 ms). Antes da consulta, lê o status da sessão (`GET /api/sessions/{name}`,
  ~60 ms). Se não estiver `WORKING`, falha na hora com `WAHA_SESSION_NOT_WORKING`, sem
  esperar o timeout.
- Sem `interactive`: usa `WAHA_QUERY_TIMEOUT_MS` (padrão 20000 ms). Usado em jobs e importações.
  O padrão é maior que os ~10 s que o WAHA leva para responder 422 com sessão caída.

Hoje `interactive` é usado por `checkExists` e `getProfilePicture` nos ports de
criar/editar contato e de `/api/messages/send`.

## Erros

`WhatsAppGatewayError.code`:

- `WAHA_SESSION_NOT_WORKING`: sessão fora de `WORKING` (WAHA responde 422).
- `WAHA_SESSION_NOT_FOUND`: sessão inexistente.
- `WAHA_NOT_FOUND`: 404.
- `WAHA_TIMEOUT`: sem resposta dentro do tempo limite.
- `WAHA_UNREACHABLE`: conexão recusada ou DNS.
- `WAHA_HTTP_ERROR`: demais status HTTP.
- `WAHA_INVALID_INPUT`: número vazio, mídia sem fonte ou com duas fontes.
- `WAHA_PROVIDER_NOT_WAHA`: conexão não é WAHA.

Mensagens não incluem cabeçalhos nem a `WAHA_API_KEY`.

Nos requests do usuário, o erro do gateway vira `AppError` 503 (ver "Contrato HTTP"). O
code tipado vai para o log (`WAHA checkExists falhou: WAHA_TIMEOUT`, por exemplo).

## Contrato HTTP das validações (request do usuário)

| Caminho | Número inexistente | Sessão não WORKING / WAHA indisponível |
|---|---|---|
| `POST /api/messages/send` | 400, mensagem genérica (igual ao legado) | 503 `ERR_WAHA_SESSION_NOT_WORKING` / `ERR_WAHA_UNAVAILABLE` |
| `POST/PUT /api/contacts` | 400 `ERR_WAPP_INVALID_CONTACT` (igual ao legado) | 503 `ERR_WAHA_SESSION_NOT_WORKING` / `ERR_WAHA_UNAVAILABLE` |

`/api/messages/send` ganhou os 503. Ver o README, seção "API de envio de mensagens".

## Foto de perfil

`getProfilePicture` devolve `null` quando não há foto, quando a privacidade
bloqueia ou no 404. Outros erros são lançados. O port `GetProfilePicUrl`
devolve `""` em qualquer falha, como antes.

## Conexão explícita (empresa com mais de uma conexão)

`CheckContactNumber`, `CheckIsValidContact`, `GetProfilePicUrl`, `ResolveContactJid` e
`CheckWhatsappNumber` recebem a conexão como parâmetro opcional `whatsapp`. Sem ele, usam a
conexão padrão da empresa. `/api/messages/send` passa a conexão da rota. Assim, uma empresa
com padrão Baileys e rota WAHA (ou o inverso) valida pela conexão certa.

## Validação de números

- `ResolveContactJid` (criar/editar contato): WAHA faz **uma** consulta `checkExists`
  (interativa). Legado mantém `CheckIsValidContact` + `CheckContactNumber`.
- `CheckContactNumber`: número inexistente lança `Error("ERR_CHECK_NUMBER")`, sem ser `AppError`.
  Isso preserva o 400 genérico de `/api/messages/send`.
- `CheckWhatsappNumber` (listas de contato): não lança para número inexistente
  (`valid: false`). Erros de infraestrutura continuam lançados.
- `CheckIsValidContact`: `ERR_WAPP_INVALID_CONTACT` (400) ou 503 (sessão/WAHA).

### `isWhatsappValid` quando o WAHA cai

- Número respondido pelo WAHA: `isWhatsappValid` vira `true`/`false`.
- WAHA fora ou sessão caída durante a validação de lista: o valor **fica como estava**
  (não vira `false`). O erro vai para o log.
- A revalidação acontece na próxima edição do contato da lista ou na próxima importação.
  Não há job automático.

## Identificadores

`getWahaChatId` (WahaUtils):

- Número sem `@` vira `digitos@c.us` (ou `@g.us` com `isGroup`).
- `@s.whatsapp.net` vira `@c.us`.
- `@g.us` e `@lid` são preservados como vieram. Isso cobre IDs antigos de grupo com hífen
  (`5511…-1600…@g.us`).

## Importação de contatos do WAHA

`ImportContactsService` (WAHA) lê `/api/contacts/all`, paginado, e segue estas regras:

- Só entram contatos individuais (`@c.us`). **Ficam de fora:** grupos (`@g.us`), broadcast
  e ids `@lid` (o número não é telefone).
- Deduplica por número. Para quando uma página não traz id novo (WAHA que ignora offset não gera
  laço). Limite total: `WAHA_CONTACTS_IMPORT_MAX` (padrão 20000), com aviso no log ao atingir.
- Nome real existente **nunca** é sobrescrito. Só preenche quando o contato está sem nome ou o
  nome é igual ao número.
- `name === number` vindo do WAHA é tratado como sem nome.
- Lotes: uma consulta `findAll` (`IN`) por lote de 1000 números; `bulkCreate` com
  `ignoreDuplicates` para novos; `save` só nos contatos que mudam.
- A importação roda de forma síncrona no request. Com o limite padrão, o tempo cresce com o número
  de contatos.

## Limites

- `sendMedia` com `audio` vai como arquivo, não como nota de voz. Use `voice` para nota.
- Os campos de resposta de `contacts/all`, `contacts/profile-picture` e `groups/{id}` não têm
  schema no OpenAPI da imagem `gows-2026.7.2`. A normalização é tolerante, mas precisa de validação
  com sessão WORKING.
- `rejectCall` depende de suporte da engine GOWS a `calls/reject`, ainda não validado com sessão ativa.
- Não validado contra sessão WORKING nesta etapa: formato de sucesso de `checkExists` e demais
  respostas. Só erros e rotas foram validados na imagem isolada.
