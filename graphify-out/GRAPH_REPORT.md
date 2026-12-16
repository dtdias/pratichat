# Graph Report - .  (2026-12-15)

## Corpus Check
- Large corpus: 730 files · ~193,112 words. Semantic extraction will be expensive (many Claude tokens). Consider running on a subfolder.

## Summary
- 2787 nodes · 7258 edges · 355 communities (231 shown, 124 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 172 edges (avg confidence: 0.72)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- FE Paginas CRUD + Modais
- FE Socket/i18n/toastError
- BE Company e Settings
- BE Contatos e Criacao Ticket
- BE Tickets e Tags
- BE Chat Interno
- BE Campanhas
- BE Envio Mensagens WAHA/Wbot
- FE Tela de Ticket
- BE Conexoes WhatsApp
- BE Socket e Sessao Baileys
- BE Fluxo Atualizar Ticket
- BE Mensagens Rapidas
- FE Dashboard e API client
- FE Auth e Assinatura
- BE Itens Lista Contatos
- FE Lista de Tickets
- BE Usuarios
- BE Notas de Ticket
- FE Empresas e Planos
- BE Arquivos
- BE Relatorios e Email
- BE Ajuda (Helps)
- BE Prompts OpenAI
- BE Listas de Contatos
- BE Planos
- FE Rotas
- BE ESLint Config
- BE Comunicados
- BE Filas Bull (queues.ts)
- BE Opcoes de Fila
- BE Agendamentos
- BE Listener Mensagens Wbot
- FE Dependencias npm
- BE Integracoes de Fila
- FE Input de Mensagem
- BE Faturas
- BE Rotas Express
- BE AppError
- FE Notas e Transferencia
- BE Autenticacao JWT
- FE Permissoes e Listas
- BE Tags e Kanban
- BE Cliente WAHA
- BE Webhook WAHA Inbound
- BaileysChats
- QueueController.ts
- handleMessage()
- Backend Express + TypeScript
- frontend/package.json
- devDependencies
- SubscriptionController.ts
- CampaignSetting
- upload.ts
- isAuth.ts
- cache.ts
- compilerOptions
- start-f5.js
- dependencies
- scripts
- isAuth()
- TicketTraking
- ReviewOrder.js
- SettingController.ts
- UserRating
- providers.ts
- development
- FormFields/index.js
- app.ts
- manifest.json
- App.js
- tokens.js
- languages/index.js
- backend/package.json
- UserQueue
- scripts
- contrastColor.js
- messageRoutes.ts
- MessageVariablesPicker/index.js
- TicketHeader/index.js
- ManagedSocket
- Debounce.ts
- authRoutes.ts
- Route.js
- DummySocket
- CreatePlanService.ts
- server.js
- campaignRoutes.ts
- contactListRoutes.ts
- express.d.ts
- ContactTag/index.js
- CurrencyInput/index.js
- SkipLink/index.js
- @adiwajshing/keyed-db
- docker-entrypoint.sh
- bcryptjs
- body-parser
- bull
- cookie-parser
- cron
- date-fns
- dotenv
- express-async-errors
- fluent-ffmpeg
- @hapi/boom
- http-graceful-shutdown
- jsonwebtoken
- microsoft-cognitiveservices-speech-sdk
- multer
- mustache
- mysql2
- node-cache
- node-cron
- nodemailer
- openai
- pg
- pino
- pino-pretty
- puppeteer
- qrcode-terminal
- reflect-metadata
- request
- @sentry/node
- sequelize
- sequelize-cli
- sequelize-typescript
- socket.io
- @types/fs-extra
- uuid
- xlsx
- yup
- eslint
- eslint-config-airbnb-base
- eslint-config-prettier
- eslint-import-resolver-typescript
- eslint-plugin-prettier
- factory-girl
- jest
- prettier
- ts-jest
- @types/bcryptjs
- @types/bluebird
- @types/cookie-parser
- @types/cors
- @types/express
- @types/factory-girl
- @types/jest
- @types/jsonwebtoken
- @types/multer
- @types/mustache
- @types/supertest
- @types/uuid
- @types/validator
- @types/yup
- typescript
- @typescript-eslint/parser
- 20230828144000-create-prompts.ts
- 20230828144100-add-column-promptid-into-
- store.d.ts
- contactRoutes.ts
- queueIntegrationRoutes.ts
- whatsappSessionRoutes.ts
- qrcode-terminal.d.ts
- bootstrap
- chart.js
- chartjs-plugin-datalabels
- @date-io/date-fns
- emoji-mart
- @emotion/react
- @emotion/styled
- formik
- formik-material-ui
- date-fns
- gn-api-sdk-node
- i18next
- i18next-browser-languagedetector
- jsonwebtoken
- jwt-decode
- @material-ui/icons
- @material-ui/lab
- @material-ui/pickers
- @material-ui/styles
- mic-recorder-to-mp3
- moment
- @mui/x-date-pickers
- qrcode.react
- query-string
- react-big-calendar
- react-bootstrap
- react-chartjs-2
- react-color
- react-copy-to-clipboard
- react-csv
- react-dom
- react-icons
- react-input-mask
- react-modal-image
- react-qr-code
- react-query
- react-router-dom
- react-toastify
- react-trello
- recharts
- styled-components
- @testing-library/jest-dom
- @testing-library/user-event
- text-mask-addons
- vite
- @vitejs/plugin-react

## God Nodes (most connected - your core abstractions)
1. `toastError()` - 153 edges
2. `AppError` - 134 edges
3. `getIO()` - 122 edges
4. `Ticket` - 113 edges
5. `User` - 112 edges
6. `Company` - 109 edges
7. `Whatsapp` - 106 edges
8. `api` - 94 edges
9. `Queue` - 86 edges
10. `Contact` - 73 edges

## Surprising Connections (you probably didn't know these)
- `MessageInput()` --indirect_call--> `filename()`  [INFERRED]
  frontend/src/components/MessageInput/index.js → backend/src/config/upload.ts
- `MessageInputCustom()` --indirect_call--> `filename()`  [INFERRED]
  frontend/src/components/MessageInputCustom/index.js → backend/src/config/upload.ts
- `Servico frontend (3001)` --conceptually_related_to--> `Frontend React + Material UI`  [INFERRED]
  docker-compose.yml → README.md
- `Servico backend (8081)` --conceptually_related_to--> `Backend Express + TypeScript`  [INFERRED]
  docker-compose.yml → README.md
- `Servico postgres` --conceptually_related_to--> `PostgreSQL 14 + Sequelize`  [INFERRED]
  docker-compose.yml → README.md

## Import Cycles
- 3-file cycle: `backend/src/queues.ts -> backend/src/services/WbotServices/wbotClosedTickets.ts -> backend/src/services/WbotServices/wbotMessageListener.ts -> backend/src/queues.ts`
- 3-file cycle: `backend/src/services/TicketServices/WahaInboundAutomationService.ts -> backend/src/services/WbotServices/SendWhatsAppMessage.ts -> backend/src/services/WahaServices/WahaMessageService.ts -> backend/src/services/TicketServices/WahaInboundAutomationService.ts`
- 3-file cycle: `backend/src/models/Company.ts -> backend/src/models/Contact.ts -> backend/src/models/Schedule.ts -> backend/src/models/Company.ts`
- 3-file cycle: `backend/src/models/Company.ts -> backend/src/models/Queue.ts -> backend/src/models/QueueIntegrations.ts -> backend/src/models/Company.ts`
- 3-file cycle: `backend/src/models/Company.ts -> backend/src/models/Ticket.ts -> backend/src/models/Prompt.ts -> backend/src/models/Company.ts`
- 3-file cycle: `backend/src/models/Company.ts -> backend/src/models/Ticket.ts -> backend/src/models/QueueIntegrations.ts -> backend/src/models/Company.ts`
- 3-file cycle: `backend/src/models/Company.ts -> backend/src/models/Whatsapp.ts -> backend/src/models/Prompt.ts -> backend/src/models/Company.ts`
- 3-file cycle: `backend/src/models/Company.ts -> backend/src/models/Whatsapp.ts -> backend/src/models/QueueIntegrations.ts -> backend/src/models/Company.ts`
- 3-file cycle: `backend/src/models/Prompt.ts -> backend/src/models/Queue.ts -> backend/src/models/Whatsapp.ts -> backend/src/models/Prompt.ts`
- 4-file cycle: `frontend/src/components/CheckoutPage/CheckoutPage.js -> frontend/src/pages/Financeiro/index.js -> frontend/src/components/SubscriptionModal/index.js -> frontend/src/components/CheckoutPage/index.js -> frontend/src/components/CheckoutPage/CheckoutPage.js`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/Contact.ts -> backend/src/models/Ticket.ts -> backend/src/models/Prompt.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/Contact.ts -> backend/src/models/Ticket.ts -> backend/src/models/QueueIntegrations.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/Contact.ts -> backend/src/models/Whatsapp.ts -> backend/src/models/Prompt.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/Contact.ts -> backend/src/models/Whatsapp.ts -> backend/src/models/QueueIntegrations.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/Message.ts -> backend/src/models/Contact.ts -> backend/src/models/Schedule.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/Message.ts -> backend/src/models/Queue.ts -> backend/src/models/QueueIntegrations.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/Message.ts -> backend/src/models/Ticket.ts -> backend/src/models/Prompt.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/Message.ts -> backend/src/models/Ticket.ts -> backend/src/models/QueueIntegrations.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/Queue.ts -> backend/src/models/Whatsapp.ts -> backend/src/models/Prompt.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/Queue.ts -> backend/src/models/Whatsapp.ts -> backend/src/models/QueueIntegrations.ts -> backend/src/models/Company.ts`

## Communities (355 total, 124 thin omitted)

### Community 0 - "FE Paginas CRUD + Modais"
Cohesion: 0.06
Nodes (80): AccessibleIconButton(), AnnouncementModal(), AnnouncementSchema, useStyles, ConfirmationModal(), HelpManagerForm(), HelpsManager(), HelpsManagerGrid() (+72 more)

### Community 1 - "FE Socket/i18n/toastError"
Cohesion: 0.05
Nodes (64): AnnouncementsPopover(), reducer(), useStyles, ColorPicker(), ContactListModal(), ContactListSchema, useStyles, DarkMode() (+56 more)

### Community 2 - "BE Company e Settings"
Cohesion: 0.05
Nodes (54): CompanyData, index(), indexPlan(), IndexQuery, listPlan(), remove(), SchedulesData, show() (+46 more)

### Community 3 - "BE Contatos e Criacao Ticket"
Cohesion: 0.05
Nodes (61): ContactData, ExtraInfo, getContact(), index(), IndexGetContactQuery, IndexQuery, list(), remove() (+53 more)

### Community 4 - "BE Tickets e Tags"
Cohesion: 0.06
Nodes (60): index(), IndexQuery, kanban(), remove(), show(), showFromUUID(), store(), TicketData (+52 more)

### Community 5 - "BE Chat Interno"
Cohesion: 0.06
Nodes (55): checkAsRead(), FindParams, index(), IndexQuery, messages(), remove(), saveMessage(), show() (+47 more)

### Community 6 - "BE Campanhas"
Cohesion: 0.06
Nodes (50): cancel(), deleteMedia(), findList(), FindParams, index(), IndexQuery, mediaUpload(), remove() (+42 more)

### Community 7 - "BE Envio Mensagens WAHA/Wbot"
Cohesion: 0.08
Nodes (41): GetTicketWbot(), Session, GetWbotMessage(), Message, BelongsTo, Column, CreatedAt, Default (+33 more)

### Community 8 - "FE Tela de Ticket"
Cohesion: 0.06
Nodes (37): ContactDrawer(), useStyles, ContactDrawerSkeleton(), ContactForm(), ContactSchema, useStyles, ContactModal(), ContactSchema (+29 more)

### Community 9 - "BE Conexoes WhatsApp"
Cohesion: 0.08
Nodes (45): QueryParams, remove(), show(), store(), update(), WhatsappData, remove(), store() (+37 more)

### Community 10 - "BE Socket e Sessao Baileys"
Cohesion: 0.06
Nodes (35): index(), authState(), KEY_MAP, Counter, CounterManager, CounterMap, initIO(), initWASocket() (+27 more)

### Community 11 - "BE Fluxo Atualizar Ticket"
Cohesion: 0.07
Nodes (41): IndexQuery, remove(), removeAll(), store(), update(), uploadMedias(), index(), IndexQuery (+33 more)

### Community 12 - "BE Mensagens Rapidas"
Cohesion: 0.08
Nodes (41): deleteMedia(), findList(), FindParams, index(), IndexQuery, mediaUpload(), findList(), FindParams (+33 more)

### Community 13 - "FE Dashboard e API client"
Cohesion: 0.08
Nodes (27): CardCounter(), useStyles, TableAttendantsStatus(), useStyles, filterOptions, TransferTicketModalCustom(), useStyles, useContacts() (+19 more)

### Community 14 - "FE Auth e Assinatura"
Cohesion: 0.08
Nodes (27): CampaignModal(), CampaignSchema, useStyles, CheckoutPage(), CheckoutSuccess(), CheckoutWrapper, Container, SuccessContent (+19 more)

### Community 15 - "BE Itens Lista Contatos"
Cohesion: 0.08
Nodes (35): findList(), FindParams, index(), IndexQuery, remove(), show(), store(), StoreData (+27 more)

### Community 16 - "FE Lista de Tickets"
Cohesion: 0.09
Nodes (30): ContactAvatar(), LocationPreview(), allowedElements, CustomLink(), elements, MarkdownWrapper(), MessagesList(), reducer() (+22 more)

### Community 17 - "BE Usuarios"
Cohesion: 0.07
Nodes (36): index(), IndexQuery, list(), ListQueryParams, remove(), show(), store(), update() (+28 more)

### Community 18 - "BE Notas de Ticket"
Cohesion: 0.09
Nodes (32): findFilteredList(), index(), IndexQuery, list(), QueryFilteredNotes, remove(), show(), store() (+24 more)

### Community 19 - "FE Empresas e Planos"
Cohesion: 0.10
Nodes (27): react, Pricing(), useStyles, CompaniesManager(), CompaniesManagerGrid(), CompanyForm(), useStyles, PlanManagerForm() (+19 more)

### Community 20 - "BE Arquivos"
Cohesion: 0.09
Nodes (30): Files, AutoIncrement, Column, CreatedAt, ForeignKey, HasMany, PrimaryKey, Table (+22 more)

### Community 21 - "BE Relatorios e Email"
Cohesion: 0.09
Nodes (28): index(), IndexQuery, reportsDay(), reportsUsers(), IndexQuery, resetPasswords(), store(), sequelize (+20 more)

### Community 22 - "BE Ajuda (Helps)"
Cohesion: 0.11
Nodes (26): findList(), index(), IndexQuery, remove(), show(), store(), StoreData, update() (+18 more)

### Community 23 - "BE Prompts OpenAI"
Cohesion: 0.11
Nodes (28): index(), IndexQuery, remove(), show(), store(), TokenPayload, update(), Prompt (+20 more)

### Community 24 - "BE Listas de Contatos"
Cohesion: 0.09
Nodes (30): findList(), FindParams, index(), IndexQuery, remove(), show(), store(), StoreData (+22 more)

### Community 25 - "BE Planos"
Cohesion: 0.11
Nodes (26): index(), IndexQuery, list(), remove(), show(), StorePlanData, update(), UpdatePlanData (+18 more)

### Community 26 - "FE Rotas"
Cohesion: 0.06
Nodes (30): TicketsContextProvider(), Annoucements, CampaignReport, Campaigns, CampaignsConfig, Chat, Connections, ContactListItems (+22 more)

### Community 27 - "BE ESLint Config"
Cohesion: 0.06
Nodes (31): env, es2021, jest, node, extends, typescript, parser, parserOptions (+23 more)

### Community 28 - "BE Comunicados"
Cohesion: 0.10
Nodes (29): deleteMedia(), findList(), FindParams, index(), IndexQuery, mediaUpload(), remove(), show() (+21 more)

### Community 29 - "BE Filas Bull (queues.ts)"
Cohesion: 0.12
Nodes (29): GetWhatsappWbot(), MessageData, SendMessage(), calculateDelay(), DispatchCampaignData, getCampaignValidConfirmationMessages(), getCampaignValidMessages(), getContact() (+21 more)

### Community 30 - "BE Opcoes de Fila"
Cohesion: 0.12
Nodes (24): FilterList, index(), remove(), show(), store(), update(), QueueOption, AllowNull (+16 more)

### Community 31 - "BE Agendamentos"
Cohesion: 0.11
Nodes (25): deleteMedia(), index(), IndexQuery, mediaUpload(), remove(), store(), update(), Schedule (+17 more)

### Community 32 - "BE Listener Mensagens Wbot"
Cohesion: 0.10
Nodes (28): parseToMilliseconds(), randomValue(), sleep(), convertTextToSpeechAndSaveToFile(), convertWavToAnotherFormat(), deleteFileSync(), downloadMedia(), filterMessages() (+20 more)

### Community 33 - "FE Dependencias npm"
Cohesion: 0.06
Nodes (31): context, dependencies, axios, context, markdown-to-jsx, material-ui-color, @material-ui/core, @mui/material (+23 more)

### Community 34 - "BE Integracoes de Fila"
Cohesion: 0.11
Nodes (25): index(), IndexQuery, remove(), show(), store(), update(), QueueIntegrations, AutoIncrement (+17 more)

### Community 35 - "FE Input de Mensagem"
Cohesion: 0.13
Nodes (19): filename(), MessageInput(), Mp3Recorder, useStyles, RecordingTimer(), useStyles, ActionButtons(), CustomInput() (+11 more)

### Community 36 - "BE Faturas"
Cohesion: 0.12
Nodes (21): index(), IndexQuery, show(), StorePlanData, update(), UpdateInvoiceData, Invoices, AutoIncrement (+13 more)

### Community 37 - "BE Rotas Express"
Cohesion: 0.10
Nodes (13): routes, forgotsRoutes, routes, promptRoutes, queueOptionRoutes, queueRoutes, subscriptionRoutes, tagRoutes (+5 more)

### Community 38 - "BE AppError"
Cohesion: 0.12
Nodes (8): AppError, Data, Data, Data, Data, Request, Request, Request

### Community 39 - "FE Notas e Transferencia"
Cohesion: 0.14
Nodes (18): ButtonWithSpinner(), useStyles, ContactNotes(), NoteSchema, useStyles, ContactNotesDialog(), NoteSchema, useStyles (+10 more)

### Community 40 - "BE Autenticacao JWT"
Cohesion: 0.17
Nodes (17): me(), remove(), store(), update(), createAccessToken(), createRefreshToken(), SendRefreshToken(), SerializeUser() (+9 more)

### Community 41 - "FE Permissoes e Listas"
Cohesion: 0.15
Nodes (15): Can(), check(), ContactListItemModal(), ContactSchema, useStyles, ModalUsers(), UserSchema, useStyles (+7 more)

### Community 42 - "BE Tags e Kanban"
Cohesion: 0.14
Nodes (13): IndexQuery, kanban(), remove(), store(), update(), CreateService(), DeleteService(), KanbanListService() (+5 more)

### Community 43 - "BE Cliente WAHA"
Cohesion: 0.16
Nodes (4): WahaClient, WahaMessageInput, WahaSession, wahaUrl()

### Community 44 - "BE Webhook WAHA Inbound"
Cohesion: 0.21
Nodes (16): handle(), getIO(), CreateOrUpdateContactService(), Request, CreateMessageService(), MessageData, Request, getChatId() (+8 more)

### Community 45 - "BaileysChats"
Cohesion: 0.15
Nodes (14): BaileysChats, AutoIncrement, Column, CreatedAt, Default, ForeignKey, PrimaryKey, Table (+6 more)

### Community 46 - "QueueController.ts"
Cohesion: 0.21
Nodes (13): index(), QueueFilter, remove(), show(), store(), update(), CreateQueueService(), DeleteQueueService() (+5 more)

### Community 47 - "handleMessage()"
Cohesion: 0.20
Nodes (18): VerifyCurrentSchedule(), FindOrCreateATicketTrakingService(), typebotListener(), getBodyButton(), getBodyMessage(), getQuotedMessageId(), getTypeMessage(), handleChartbot() (+10 more)

### Community 48 - "Backend Express + TypeScript"
Cohesion: 0.20
Nodes (18): Gerencianet PIX (pagamentos), Servico backend (8081), Servico frontend (3001), Servico postgres, Servico redis, Servico waha (gows-2026.7.2), Docker Compose stack, AccessibleIconButton (+10 more)

### Community 49 - "frontend/package.json"
Cohesion: 0.13
Nodes (15): devDependencies, jsdom, vitest, eslintConfig, extends, name, nomeEmpresa, private (+7 more)

### Community 50 - "devDependencies"
Cohesion: 0.12
Nodes (17): devDependencies, chance, eslint-plugin-import, nodemon, supertest, ts-node-dev, @types/chance, @types/node (+9 more)

### Community 51 - "SubscriptionController.ts"
Cohesion: 0.12
Nodes (12): cert, app, createSubscription(), webhook(), Subscriptions, AllowNull, AutoIncrement, Column (+4 more)

### Community 52 - "CampaignSetting"
Cohesion: 0.15
Nodes (15): index(), store(), StoreData, CampaignSetting, AutoIncrement, BelongsTo, Column, CreatedAt (+7 more)

### Community 53 - "upload.ts"
Cohesion: 0.14
Nodes (9): publicFolder, routes, upload, filesRoutes, upload, routes, upload, scheduleRoutes (+1 more)

### Community 54 - "isAuth.ts"
Cohesion: 0.14
Nodes (7): TokenPayload, routes, routes, invoiceRoutes, settingRoutes, ticketNoteRoutes, ticketRoutes

### Community 55 - "cache.ts"
Cohesion: 0.24
Nodes (10): cacheLayer, del(), delFromParams(), delFromPattern(), encryptParams(), get(), getFromParams(), getKeys() (+2 more)

### Community 56 - "compilerOptions"
Cohesion: 0.17
Nodes (11): compilerOptions, emitDecoratorMetadata, esModuleInterop, experimentalDecorators, forceConsistentCasingInFileNames, module, outDir, skipLibCheck (+3 more)

### Community 57 - "start-f5.js"
Cohesion: 0.20
Nodes (10): backendDir, children, frontendDir, fs, path, root, { spawn, spawnSync }, startChild() (+2 more)

### Community 58 - "dependencies"
Cohesion: 0.18
Nodes (11): dependencies, axios, cors, express, gn-api-sdk-typescript, @whiskeysockets/baileys, axios, cors (+3 more)

### Community 59 - "scripts"
Cohesion: 0.18
Nodes (11): scripts, build, db:migrate, db:seed, dev:server, lint, posttest, pretest (+3 more)

### Community 60 - "isAuth()"
Cohesion: 0.31
Nodes (6): isAuth(), isSuper(), routes, upload, companyRoutes, planRoutes

### Community 61 - "TicketTraking"
Cohesion: 0.18
Nodes (10): TicketTraking, AutoIncrement, BelongsTo, Column, CreatedAt, ForeignKey, PrimaryKey, Table (+2 more)

### Community 62 - "ReviewOrder.js"
Cohesion: 0.25
Nodes (4): PaymentDetails(), products, ReviewOrder(), PaymentDetails()

### Community 63 - "SettingController.ts"
Cohesion: 0.33
Nodes (6): index(), update(), ListSettingsService(), Request, Request, UpdateSettingService()

### Community 64 - "UserRating"
Cohesion: 0.22
Nodes (9): AutoIncrement, BelongsTo, Column, CreatedAt, ForeignKey, PrimaryKey, Table, UpdatedAt (+1 more)

### Community 65 - "providers.ts"
Cohesion: 0.42
Nodes (8): provider(), isNumeric(), makeid(), sendMessageImage(), sendMessageLink(), sleep(), timeout(), validaCpfCnpj()

### Community 66 - "development"
Cohesion: 0.22
Nodes (9): browserslist, development, production, >0.2%, last 1 chrome version, last 1 firefox version, last 1 safari version, not dead (+1 more)

### Community 67 - "FormFields/index.js"
Cohesion: 0.33
Nodes (4): CheckboxField(), DatePickerField(), InputField(), SelectField()

### Community 68 - "app.ts"
Cohesion: 0.25
Nodes (5): app, bodyparser, messageQueue, sendScheduledMessages, routes

### Community 69 - "manifest.json"
Cohesion: 0.25
Nodes (7): background_color, display, icons, name, short_name, start_url, theme_color

### Community 70 - "App.js"
Cohesion: 0.32
Nodes (5): App(), queryClient, SocketManager, ColorModeContext, Routes()

### Community 71 - "tokens.js"
Cohesion: 0.29
Nodes (6): colors, darkColors, getDesignTokens(), radius, spacing, typography

### Community 72 - "languages/index.js"
Cohesion: 0.36
Nodes (4): messages, messages, messages, messages

### Community 73 - "backend/package.json"
Cohesion: 0.29
Nodes (6): author, description, license, main, name, version

### Community 74 - "UserQueue"
Cohesion: 0.29
Nodes (6): Column, CreatedAt, ForeignKey, Table, UpdatedAt, UserQueue

### Community 75 - "scripts"
Cohesion: 0.29
Nodes (7): scripts, build, builddev, eject, preview, start, test

### Community 76 - "contrastColor.js"
Cohesion: 0.52
Nodes (6): contrastColor(), getContrast(), getLuminance(), getRGB(), getsRGB(), getTextColor()

### Community 77 - "messageRoutes.ts"
Cohesion: 0.40
Nodes (4): HeaderParams, tokenAuth(), messageRoutes, upload

### Community 78 - "MessageVariablesPicker/index.js"
Cohesion: 0.53
Nodes (4): MessageVariablesPicker(), useStyles, InputComponent(), OutlinedDiv()

### Community 79 - "TicketHeader/index.js"
Cohesion: 0.53
Nodes (4): TicketHeader(), useStyles, TicketHeaderSkeleton(), useStyles

### Community 81 - "Debounce.ts"
Cohesion: 0.50
Nodes (4): debounce(), findAndClearTimeout(), Timeout, timeouts

### Community 82 - "authRoutes.ts"
Cohesion: 0.50
Nodes (3): envTokenAuth(), TokenPayload, authRoutes

### Community 83 - "Route.js"
Cohesion: 0.60
Nodes (3): BackdropLoading(), useStyles, Route()

### Community 85 - "CreatePlanService.ts"
Cohesion: 0.50
Nodes (3): store(), CreatePlanService(), PlanData

### Community 86 - "server.js"
Cohesion: 0.50
Nodes (3): app, express, path

## Knowledge Gaps
- **532 isolated node(s):** `fs`, `path`, `{ spawn, spawnSync }`, `root`, `backendDir` (+527 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **124 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `filename()` connect `FE Input de Mensagem` to `upload.ts`?**
  _High betweenness centrality (0.352) - this node is a cross-community bridge._
- **Why does `toastError()` connect `FE Socket/i18n/toastError` to `FE Paginas CRUD + Modais`, `FE Input de Mensagem`, `FE Notas e Transferencia`, `FE Tela de Ticket`, `FE Permissoes e Listas`, `FE Dashboard e API client`, `FE Auth e Assinatura`, `FE Lista de Tickets`, `FE Empresas e Planos`?**
  _High betweenness centrality (0.261) - this node is a cross-community bridge._
- **Why does `MessageInput()` connect `FE Input de Mensagem` to `FE Socket/i18n/toastError`?**
  _High betweenness centrality (0.176) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `Ticket` (e.g. with `CreateMessageService()` and `FindNotesByContactIdAndTicketId()`) actually correct?**
  _`Ticket` has 3 INFERRED edges - model-reasoned connections that need verification._
- **Are the 17 inferred relationships involving `User` (e.g. with `checkAsRead()` and `saveMessage()`) actually correct?**
  _`User` has 17 INFERRED edges - model-reasoned connections that need verification._
- **What connects `fs`, `path`, `{ spawn, spawnSync }` to the rest of the system?**
  _532 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `FE Paginas CRUD + Modais` be split into smaller, more focused modules?**
  _Cohesion score 0.055997642204538754 - nodes in this community are weakly interconnected._