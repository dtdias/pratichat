# Segurança de credenciais: o que sai para cada perfil

Escopo: leitura HTTP, emits de socket e escritas. Os services e bots continuam usando os valores reais do banco; a máscara vale só para o que sai para o cliente.

## Mecanismos

- **Serializadores** (`backend/src/helpers/publicSecrets.ts`): `toPublicPrompt`, `toPublicWhatsapp`, `toPublicQueueIntegration`, `toPublicTicket`. Campo secreto vai vazio com `<campo>Configured` (true/false).
- **Fachada de emit** (`backend/src/libs/socket.ts`, `getIO`): todo `io.emit` e `io.to(...).emit` passa por `scrubSocketPayload`, que mascara prompt (`apiKey`, `voiceKey`), integração (`urlN8N`) e conexão (`token`, `session`) em qualquer nível do payload.
- **Escrita restrita** (`backend/src/middleware/isAdminOrSuper.ts`): perfil `admin` ou usuário com `super` no banco. Demais perfis recebem 403 `ERR_NO_PERMISSION`.

## Mascarado por campo

| Campo | Quem lê | Regra |
|---|---|---|
| `prompt.apiKey`, `prompt.voiceKey` | todos (inclusive admin) | vazio + `apiKeyConfigured` / `voiceKeyConfigured` |
| `whatsapp.token` | todos | vazio + `tokenConfigured` (é o bearer de `/api/messages/send`) |
| `whatsapp.session` | todos | vazio + `sessionConfigured` (estado de autenticação Baileys, coluna com creds e keys) |
| `whatsapp.qrcode` | todos (socket da empresa) | **não mascarado**: o QR de pareamento é exibido no modal de conexão. Expira e exige o celular do dono para parear. |
| `queueIntegration.urlN8N` | não admin, socket e tickets | vazia + `urlN8NConfigured`. Admin via HTTP recebe a URL completa (`reveal`). |
| `setting` de credencial (`asaas`, `tokenixc`, `clientsecretmkauth`, `clientidmkauth`) | não admin | vazio + `configured` (3b-B). Admin e super veem os valores (desenho da 3b-B). |
| `company.settings` em `GET /companies/list` | super | mesmo mascaramento de `setting` |

## Redação de `urlN8N` (defesa extra, sem exposição)

`redactUrlSecrets` cobre query com nome sensível e `user:senha@`. **Não cobre o caminho**: token em path de webhook não é redigido na função, mas a URL inteira já não sai para quem não é admin, então o caminho também fica protegido na leitura.

Na escrita, `mergeUrlSecrets` restaura o parâmetro guardado somente quando a URL nova tem **mesma origem (esquema, host, porta) e mesmo caminho** da guardada. Caso contrário: 400 `ERR_QUEUE_URL_SECRET_HOST_CHANGED` (para trocar o endereço, informe o token de novo). Nunca grava `***` nem o token antigo em outro endereço. Criação com `***`: 400.

## Escritas só para admin (ou super)

Rotas protegidas por `isAdminOrSuper` (além de `isAuth`):

- `POST /prompt`, `PUT /prompt/:promptId`, `DELETE /prompt/:promptId`
- `POST /queueIntegration`, `PUT /queueIntegration/:integrationId`, `DELETE /queueIntegration/:integrationId`
- `POST /whatsapp/`, `PUT /whatsapp/:whatsappId`, `DELETE /whatsapp/:whatsappId`
- `POST /whatsappsession/:whatsappId`, `PUT /whatsappsession/:whatsappId`, `DELETE /whatsappsession/:whatsappId` (iniciar, reiniciar e desconectar a conexão: tratado como escrita de conexão)
- `PUT /companies/:id/schedules` (também com escopo: admin só da própria empresa; super, qualquer)

Leitura continua liberada para qualquer usuário autenticado (sem segredo).

Frontend: `rules.js` (`prompts-page:actionButtons`, `queue-integration-page:actionButtons`, já existentes para conexões) esconde novo/editar/excluir para quem não é admin. Quem não é admin vê a lista, sem ações.

## Escopo de empresa

- `GET /companies/:id`: não super só lê a própria empresa (403 para outra). Antes, qualquer autenticado lia qualquer empresa.
- `GET /companies/:id` e `/companies/list` não expõem settings: `/companies/list` é super e mascara credenciais.

## Pendências e limites (não corrigidos nesta rodada)

1. **"Vazio = manter" em prompt, `voiceKey`, `token` WhatsApp e `urlN8N`**: não dá para apagar o valor pela UI. Backlog: ação explícita de "limpar".
2. **Caminho de URL com token** (`urlN8N`): não é redigido na função de redação; só fica oculto porque a URL inteira não sai para não admin.
3. **Admin vê credenciais de `setting`** (`GET /settings`): desenho da 3b-B. Se o admin não deve ver, é mudança de produto.
4. **`POST /companies/cadastro` é público** (sem `isAuth`): cria empresa sem autenticação. Não alterado: parece fluxo de cadastro intencional. Confirmar.
5. **`qrcode` no socket da empresa**: mantido (ver tabela).
6. **Limites de teste**: E2E cobre as rotas e emits listados no relatório; o bot real com a chave do OpenAI não foi chamado.
