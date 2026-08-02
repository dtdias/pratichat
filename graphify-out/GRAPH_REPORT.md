# Graph Report - C:/Projetos/pratichat  (2026-08-01)

## Corpus Check
- Large corpus: 716 files · ~198,201 words. Semantic extraction will be expensive (many Claude tokens). Consider running on a subfolder.

## Summary
- 2697 nodes · 6784 edges · 358 communities (223 shown, 135 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 96 edges (avg confidence: 0.65)
- Token cost: 18,000 input · 13,000 output

## Community Hubs (Navigation)
- Contact List Modal UI
- Contact List Tables UI
- Chat Controller Service
- Database Models & Baileys
- WhatsApp Controller
- Frontend App Shell
- Announcement Modal UI
- Contact Controller
- Queue Integration & Typebot
- Campaign Controller
- Quick Message Controller
- Files Controller
- Attendant Status Widgets
- Company Controller
- Contact List Item Controller
- User Controller
- Graphify Docs (references)
- Ticket Note Controller
- WhatsApp Messaging
- Contact Drawer UI
- Contact List Controller
- Announcement Controller
- Pricing & Payments UI
- UI Permissions & Tabs
- Dashboard Reports
- Plan Controller
- Help Controller
- Tag Controller
- Ticket Controller
- Frontend Lint Config
- Prompt Controller
- Ticket Tags
- Message Controller
- Queue Option Controller
- Schedule Controller
- Invoice Controller
- Queue Integration Controller
- Frontend App Config
- Auth & Sessions
- Settings Service
- WhatsApp Ticket Messaging
- API Route Registration
- Auth Middleware & Routes
- Campaign Settings
- Phone Contact Import
- File Upload Service
- Contact List Item Model
- Baileys Chat Model
- Backend Dev Dependencies
- Subscription & Notifications
- Redis Cache Layer
- Queue Controller
- Message Input UI
- Frontend Dependencies
- TypeScript Config
- Form Components UI
- Backend Runtime Deps
- NPM Scripts (backend)
- Superadmin Routes
- Checkout Components UI
- Checkout Flow UI
- Contact List Item UI
- Settings Controller
- Campaign Shipping Model
- Ticket Tracking Model
- ORM Base Columns
- Queue Settings UI
- App Bootstrap
- PWA Manifest
- Checkout Success UI
- i18n Locale Files
- Root Package Config
- Color Contrast Utils
- Ticket Header UI
- Socket Manager
- Debounce Utility
- Env Token Auth
- Socket Test Stub
- Legacy Express Server
- Queue Integration Logos
- Campaign Routes
- Contact List Routes
- Express Typings
- Currency Input UI
- Dark Mode Toggle
- Recording Timer UI
- Notifications Volume UI
- Input Components UI
- Graphify OpenCode Plugin
- bcryptjs group
- body-parser group
- bull group
- cookie-parser group
- cors group
- date-fns group
- dotenv group
- express group
- express-async-errors group
- fluent-ffmpeg group
- gn-api-sdk-typescript group
- @hapi/boom group
- jsonwebtoken group
- microsoft-cognitiveservices-sp group
- multer group
- mustache group
- mysql2 group
- node-cache group
- node-cron group
- nodemailer group
- openai group
- pg group
- pino group
- pino-pretty group
- puppeteer group
- qrcode-terminal group
- reflect-metadata group
- request group
- @sentry/node group
- sequelize group
- sequelize-cli group
- sequelize-typescript group
- socket.io group
- @types/fs-extra group
- uuid group
- @whiskeysockets/baileys group
- xlsx group
- eslint group
- eslint-config-airbnb-base group
- eslint-config-prettier group
- eslint-import-resolver-typescr group
- eslint-plugin-prettier group
- factory-girl group
- jest group
- prettier group
- ts-jest group
- @types/bcryptjs group
- @types/bluebird group
- @types/cookie-parser group
- @types/cors group
- @types/express group
- @types/factory-girl group
- @types/jest group
- @types/jsonwebtoken group
- @types/multer group
- @types/mustache group
- @types/supertest group
- @types/uuid group
- @types/validator group
- @types/yup group
- typescript group
- @typescript-eslint/parser group
- 20230828144000-create-prompts. group
- 20230828144100-add-column-prom group
- store.d.ts group
- qrcode-terminal.d.ts group
- bootstrap group
- chart.js group
- chartjs-plugin-datalabels group
- context group
- @date-io/date-fns group
- @emotion/styled group
- formik group
- formik-material-ui group
- date-fns group
- gn-api-sdk-node group
- i18next group
- i18next-browser-languagedetect group
- jsonwebtoken group
- markdown-to-jsx group
- material-ui-color group
- @material-ui/core group
- @material-ui/icons group
- @material-ui/lab group
- @material-ui/pickers group
- @material-ui/styles group
- mic-recorder-to-mp3 group
- @mui/x-date-pickers group
- qrcode.react group
- query-string group
- react-big-calendar group
- react-bootstrap group
- react-chartjs-2 group
- react-copy-to-clipboard group
- react-csv group
- react-currency-format group
- react-dom group
- react-icons group
- react-modal-image group
- react-number-format group
- react-qr-code group
- react-query group
- react-router-dom group
- react-scripts group
- react-text-mask group
- react-toastify group
- react-trello group
- recharts group
- socket.io-client group
- styled-components group
- @testing-library/jest-dom group
- @testing-library/react group
- text-mask-addons group
- use-debounce group
- use-sound group
- uuid group
- yup group
- Apple Touch Icon (iOS web app  group
- WhatsApp chat wallpaper (dark  group
- Android Chrome favicon (192x192 PWA app 
- Favicon (16x16 browser tab icon)
- Favicon (32x32 browser tab icon)
- Atendechat HTML Entry
- Windows tile icon (150x150, mstile)

## God Nodes (most connected - your core abstractions)
1. `toastError()` - 153 edges
2. `AppError` - 134 edges
3. `getIO()` - 114 edges
4. `Ticket` - 107 edges
5. `Company` - 100 edges
6. `User` - 96 edges
7. `api` - 94 edges
8. `Whatsapp` - 86 edges
9. `Queue` - 67 edges
10. `Contact` - 61 edges

## Surprising Connections (you probably didn't know these)
- `show()` --calls--> `ShowQueueIntegrationService()`  [EXTRACTED]
  backend/src/controllers/QueueIntegrationController.ts → backend/src/services/QueueIntegrationServices/ShowQueueIntegrationService.ts
- `update()` --calls--> `getIO()`  [EXTRACTED]
  backend/src/controllers/ScheduleController.ts → backend/src/libs/socket.ts
- `createSubscription()` --references--> `Company`  [EXTRACTED]
  backend/src/controllers/SubscriptionController.ts → backend/src/models/Company.ts
- `update()` --calls--> `getIO()`  [EXTRACTED]
  backend/src/controllers/TagController.ts → backend/src/libs/socket.ts
- `show()` --calls--> `ShowTicketService()`  [EXTRACTED]
  backend/src/controllers/TicketController.ts → backend/src/services/TicketServices/ShowTicketService.ts

## Import Cycles
- 3-file cycle: `backend/src/queues.ts -> backend/src/services/WbotServices/wbotClosedTickets.ts -> backend/src/services/WbotServices/wbotMessageListener.ts -> backend/src/queues.ts`
- 3-file cycle: `backend/src/models/Company.ts -> backend/src/models/Contact.ts -> backend/src/models/Schedule.ts -> backend/src/models/Company.ts`
- 3-file cycle: `backend/src/models/Company.ts -> backend/src/models/Queue.ts -> backend/src/models/QueueIntegrations.ts -> backend/src/models/Company.ts`
- 3-file cycle: `backend/src/models/Company.ts -> backend/src/models/Ticket.ts -> backend/src/models/Prompt.ts -> backend/src/models/Company.ts`
- 3-file cycle: `backend/src/models/Company.ts -> backend/src/models/Ticket.ts -> backend/src/models/QueueIntegrations.ts -> backend/src/models/Company.ts`
- 3-file cycle: `backend/src/models/Company.ts -> backend/src/models/Whatsapp.ts -> backend/src/models/Prompt.ts -> backend/src/models/Company.ts`
- 3-file cycle: `backend/src/models/Company.ts -> backend/src/models/Whatsapp.ts -> backend/src/models/QueueIntegrations.ts -> backend/src/models/Company.ts`
- 3-file cycle: `backend/src/models/Prompt.ts -> backend/src/models/Queue.ts -> backend/src/models/Whatsapp.ts -> backend/src/models/Prompt.ts`
- 4-file cycle: `frontend/src/components/CheckoutPage/CheckoutPage.js -> frontend/src/pages/Financeiro/index.js -> frontend/src/components/SubscriptionModal/index.js -> frontend/src/components/CheckoutPage/index.js -> frontend/src/components/CheckoutPage/CheckoutPage.js`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/UserRating.ts -> backend/src/models/Ticket.ts -> backend/src/models/Prompt.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/UserRating.ts -> backend/src/models/Ticket.ts -> backend/src/models/QueueIntegrations.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/User.ts -> backend/src/models/Whatsapp.ts -> backend/src/models/Prompt.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Prompt.ts -> backend/src/models/Queue.ts -> backend/src/models/User.ts -> backend/src/models/Whatsapp.ts -> backend/src/models/Prompt.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/User.ts -> backend/src/models/Whatsapp.ts -> backend/src/models/QueueIntegrations.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/Contact.ts -> backend/src/models/Ticket.ts -> backend/src/models/Prompt.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/Contact.ts -> backend/src/models/Ticket.ts -> backend/src/models/QueueIntegrations.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/Contact.ts -> backend/src/models/Whatsapp.ts -> backend/src/models/Prompt.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/Contact.ts -> backend/src/models/Whatsapp.ts -> backend/src/models/QueueIntegrations.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/Message.ts -> backend/src/models/Contact.ts -> backend/src/models/Schedule.ts -> backend/src/models/Company.ts`
- 4-file cycle: `backend/src/models/Company.ts -> backend/src/models/Message.ts -> backend/src/models/Queue.ts -> backend/src/models/QueueIntegrations.ts -> backend/src/models/Company.ts`

## Hyperedges (group relationships)
- **graphify Build Pipeline** — _opencode_skills_graphify_skill_graphify, _opencode_skills_graphify_skill_ast_extraction, _opencode_skills_graphify_skill_semantic_extraction, _opencode_skills_graphify_skill_community_detection [EXTRACTED 1.00]
- **Graph Maintenance Modes** — _opencode_skills_graphify_references_update_incremental, _opencode_skills_graphify_references_update_manifest, _opencode_skills_graphify_references_hooks_post_commit_hook, _opencode_skills_graphify_references_addwatch_watch [INFERRED 0.75]
- **Graph Query Workflow** — _opencode_skills_graphify_references_query, _opencode_skills_graphify_references_query_query_expansion, _opencode_skills_graphify_references_query_bfs_dfs, _opencode_skills_graphify_references_query_save_result [EXTRACTED 1.00]

## Communities (358 total, 135 thin omitted)

### Community 0 - "Contact List Modal UI"
Cohesion: 0.05
Nodes (61): ContactListModal(), ContactListSchema, useStyles, ContactModal(), ContactSchema, useStyles, FileListSchema, FilesModal() (+53 more)

### Community 1 - "Contact List Tables UI"
Cohesion: 0.07
Nodes (59): MainContainer(), useStyles, MainHeader(), useStyles, MainHeaderButtonsWrapper(), useStyles, TableRowSkeleton(), useStyles (+51 more)

### Community 2 - "Chat Controller Service"
Cohesion: 0.06
Nodes (58): checkAsRead(), FindParams, index(), IndexQuery, messages(), remove(), saveMessage(), show() (+50 more)

### Community 3 - "Database Models & Baileys"
Cohesion: 0.08
Nodes (37): dbConfig, models, Queue, AllowNull, AutoIncrement, BelongsTo, BelongsToMany, Column (+29 more)

### Community 4 - "WhatsApp Controller"
Cohesion: 0.05
Nodes (57): index(), QueryParams, remove(), show(), store(), update(), WhatsappData, remove() (+49 more)

### Community 5 - "Frontend App Shell"
Cohesion: 0.06
Nodes (43): react, App(), queryClient, AnnouncementsPopover(), reducer(), useStyles, BackdropLoading(), useStyles (+35 more)

### Community 6 - "Announcement Modal UI"
Cohesion: 0.07
Nodes (45): AnnouncementModal(), AnnouncementSchema, useStyles, ButtonWithSpinner(), useStyles, CampaignModal(), CampaignSchema, useStyles (+37 more)

### Community 7 - "Contact Controller"
Cohesion: 0.06
Nodes (51): ContactData, ExtraInfo, getContact(), index(), IndexGetContactQuery, IndexQuery, list(), remove() (+43 more)

### Community 8 - "Queue Integration & Typebot"
Cohesion: 0.08
Nodes (55): randomValue(), VerifyCurrentSchedule(), ShowQueueIntegrationService(), Session, typebotListener(), provider(), convertTextToSpeechAndSaveToFile(), convertWavToAnotherFormat() (+47 more)

### Community 9 - "Campaign Controller"
Cohesion: 0.08
Nodes (38): cancel(), deleteMedia(), findList(), FindParams, index(), IndexQuery, mediaUpload(), remove() (+30 more)

### Community 10 - "Quick Message Controller"
Cohesion: 0.08
Nodes (40): deleteMedia(), findList(), FindParams, index(), IndexQuery, mediaUpload(), findList(), FindParams (+32 more)

### Community 11 - "Files Controller"
Cohesion: 0.08
Nodes (38): IndexQuery, remove(), removeAll(), store(), update(), uploadMedias(), Files, AutoIncrement (+30 more)

### Community 12 - "Attendant Status Widgets"
Cohesion: 0.08
Nodes (30): CardCounter(), useStyles, TableAttendantsStatus(), useStyles, NotificationsPopOver(), useStyles, TicketListItem(), useStyles (+22 more)

### Community 13 - "Company Controller"
Cohesion: 0.08
Nodes (36): CompanyData, index(), indexPlan(), IndexQuery, listPlan(), remove(), SchedulesData, show() (+28 more)

### Community 14 - "Contact List Item Controller"
Cohesion: 0.08
Nodes (32): upload(), findList(), FindParams, IndexQuery, remove(), show(), store(), StoreData (+24 more)

### Community 15 - "User Controller"
Cohesion: 0.07
Nodes (38): index(), IndexQuery, list(), ListQueryParams, remove(), show(), store(), update() (+30 more)

### Community 16 - "Graphify Docs (references)"
Cohesion: 0.06
Nodes (44): graphify Reference: Add a URL and Watch a Folder, URL Ingest (graphify add), Folder Watch (--watch), graphify Reference: Extra Exports and Benchmark, Token Reduction Benchmark, FalkorDB Export, MCP Server Export, Neo4j Export (+36 more)

### Community 17 - "Ticket Note Controller"
Cohesion: 0.09
Nodes (32): findFilteredList(), index(), IndexQuery, list(), QueryFilteredNotes, remove(), show(), store() (+24 more)

### Community 18 - "WhatsApp Messaging"
Cohesion: 0.10
Nodes (37): GetWhatsappWbot(), MessageData, SendMessage(), calculateDelay(), DispatchCampaignData, getCampaign(), getCampaignValidConfirmationMessages(), getCampaignValidMessages() (+29 more)

### Community 19 - "Contact Drawer UI"
Cohesion: 0.09
Nodes (28): ContactDrawer(), useStyles, ContactDrawerSkeleton(), ContactForm(), ContactSchema, useStyles, ContactTag(), useStyles (+20 more)

### Community 20 - "Contact List Controller"
Cohesion: 0.09
Nodes (31): findList(), FindParams, index(), IndexQuery, remove(), show(), store(), StoreData (+23 more)

### Community 21 - "Announcement Controller"
Cohesion: 0.10
Nodes (31): deleteMedia(), findList(), FindParams, index(), IndexQuery, mediaUpload(), remove(), show() (+23 more)

### Community 22 - "Pricing & Payments UI"
Cohesion: 0.12
Nodes (25): Pricing(), useStyles, CompaniesManager(), CompaniesManagerGrid(), CompanyForm(), useStyles, OnlyForSuperUser(), PlanManagerForm() (+17 more)

### Community 23 - "UI Permissions & Tabs"
Cohesion: 0.10
Nodes (22): Can(), check(), TabPanel(), TagsFilter(), Ticket(), useStyles, TicketAdvancedLayout, TicketsManager() (+14 more)

### Community 24 - "Dashboard Reports"
Cohesion: 0.09
Nodes (28): index(), IndexQuery, reportsDay(), reportsUsers(), IndexQuery, resetPasswords(), store(), sequelize (+20 more)

### Community 25 - "Plan Controller"
Cohesion: 0.11
Nodes (28): index(), IndexQuery, list(), remove(), show(), store(), StorePlanData, update() (+20 more)

### Community 26 - "Help Controller"
Cohesion: 0.11
Nodes (26): findList(), index(), IndexQuery, remove(), show(), store(), StoreData, update() (+18 more)

### Community 27 - "Tag Controller"
Cohesion: 0.10
Nodes (18): IndexQuery, kanban(), remove(), store(), update(), AppError, Data, ShowService() (+10 more)

### Community 28 - "Ticket Controller"
Cohesion: 0.08
Nodes (29): index(), IndexQuery, kanban(), remove(), show(), showFromUUID(), TicketData, update() (+21 more)

### Community 29 - "Frontend Lint Config"
Cohesion: 0.06
Nodes (31): env, es2021, jest, node, extends, typescript, parser, parserOptions (+23 more)

### Community 30 - "Prompt Controller"
Cohesion: 0.11
Nodes (27): index(), IndexQuery, remove(), show(), store(), TokenPayload, update(), Prompt (+19 more)

### Community 31 - "Ticket Tags"
Cohesion: 0.09
Nodes (27): remove(), store(), Tag, AutoIncrement, BelongsTo, BelongsToMany, Column, CreatedAt (+19 more)

### Community 32 - "Message Controller"
Cohesion: 0.14
Nodes (21): index(), IndexQuery, MessageData, remove(), send(), store(), SetTicketMessagesAsRead(), CreateOrUpdateContactService() (+13 more)

### Community 33 - "Queue Option Controller"
Cohesion: 0.12
Nodes (24): FilterList, index(), remove(), show(), store(), update(), QueueOption, AllowNull (+16 more)

### Community 34 - "Schedule Controller"
Cohesion: 0.11
Nodes (25): deleteMedia(), index(), IndexQuery, mediaUpload(), remove(), store(), update(), Schedule (+17 more)

### Community 35 - "Invoice Controller"
Cohesion: 0.12
Nodes (21): index(), IndexQuery, show(), StorePlanData, update(), UpdateInvoiceData, Invoices, AutoIncrement (+13 more)

### Community 36 - "Queue Integration Controller"
Cohesion: 0.11
Nodes (24): index(), IndexQuery, remove(), show(), store(), update(), QueueIntegrations, AutoIncrement (+16 more)

### Community 37 - "Frontend App Config"
Cohesion: 0.08
Nodes (25): browserslist, development, production, eslintConfig, extends, name, nomeEmpresa, private (+17 more)

### Community 38 - "Auth & Sessions"
Cohesion: 0.17
Nodes (17): me(), remove(), store(), update(), createAccessToken(), createRefreshToken(), SendRefreshToken(), FindUserFromToken() (+9 more)

### Community 39 - "Settings Service"
Cohesion: 0.10
Nodes (20): CheckSettings(), Setting, AutoIncrement, BelongsTo, Column, CreatedAt, ForeignKey, PrimaryKey (+12 more)

### Community 40 - "WhatsApp Ticket Messaging"
Cohesion: 0.15
Nodes (17): GetTicketWbot(), Session, GetWbotMessage(), Message, BelongsTo, Column, CreatedAt, Default (+9 more)

### Community 41 - "API Route Registration"
Cohesion: 0.13
Nodes (10): routes, contactRoutes, routes, promptRoutes, queueOptionRoutes, queueRoutes, tagRoutes, ticketRoutes (+2 more)

### Community 42 - "Auth Middleware & Routes"
Cohesion: 0.13
Nodes (12): isAuth(), TokenPayload, routes, forgotsRoutes, invoiceRoutes, queueIntegrationRoutes, settingRoutes, subscriptionRoutes (+4 more)

### Community 43 - "Campaign Settings"
Cohesion: 0.14
Nodes (17): index(), store(), StoreData, CampaignSetting, AutoIncrement, BelongsTo, Column, CreatedAt (+9 more)

### Community 44 - "Phone Contact Import"
Cohesion: 0.23
Nodes (11): store(), CheckContactOpenTickets(), GetDefaultWhatsApp(), GetDefaultWhatsAppByUser(), getWbot(), ShowBaileysService(), CreateTicketService(), Request (+3 more)

### Community 45 - "File Upload Service"
Cohesion: 0.11
Nodes (11): publicFolder, routes, upload, filesRoutes, upload, messageRoutes, upload, routes (+3 more)

### Community 46 - "Contact List Item Model"
Cohesion: 0.13
Nodes (16): index(), ContactListItem, AllowNull, AutoIncrement, BelongsTo, Column, CreatedAt, Default (+8 more)

### Community 47 - "Baileys Chat Model"
Cohesion: 0.14
Nodes (14): BaileysChats, AutoIncrement, Column, CreatedAt, Default, ForeignKey, PrimaryKey, Table (+6 more)

### Community 48 - "Backend Dev Dependencies"
Cohesion: 0.12
Nodes (17): devDependencies, chance, eslint-plugin-import, nodemon, supertest, ts-node-dev, @types/chance, @types/node (+9 more)

### Community 49 - "Subscription & Notifications"
Cohesion: 0.12
Nodes (12): cert, app, createSubscription(), webhook(), Subscriptions, AllowNull, AutoIncrement, Column (+4 more)

### Community 50 - "Redis Cache Layer"
Cohesion: 0.19
Nodes (13): REDIS_OPT_LIMITER_DURATION, REDIS_OPT_LIMITER_MAX, REDIS_URI_CONNECTION, cacheLayer, del(), delFromParams(), delFromPattern(), encryptParams() (+5 more)

### Community 51 - "Queue Controller"
Cohesion: 0.24
Nodes (11): index(), QueueFilter, remove(), show(), update(), DeleteQueueService(), ListQueuesService(), Request (+3 more)

### Community 52 - "Message Input UI"
Cohesion: 0.22
Nodes (11): ActionButtons(), CustomInput(), EmojiOptions(), FileInput(), MessageInputCustom(), Mp3Recorder, useStyles, RecordingTimer() (+3 more)

### Community 53 - "Frontend Dependencies"
Cohesion: 0.13
Nodes (15): axios, emoji-mart, dependencies, axios, emoji-mart, moment, @mui/material, react-color (+7 more)

### Community 54 - "TypeScript Config"
Cohesion: 0.17
Nodes (11): compilerOptions, emitDecoratorMetadata, esModuleInterop, experimentalDecorators, forceConsistentCasingInFileNames, module, outDir, skipLibCheck (+3 more)

### Community 55 - "Form Components UI"
Cohesion: 0.26
Nodes (6): AddressForm(), countries, CheckboxField(), DatePickerField(), InputField(), SelectField()

### Community 56 - "Backend Runtime Deps"
Cohesion: 0.18
Nodes (11): @adiwajshing/keyed-db, dependencies, @adiwajshing/keyed-db, cron, @ffmpeg-installer/ffmpeg, http-graceful-shutdown, yup, yup (+3 more)

### Community 57 - "NPM Scripts (backend)"
Cohesion: 0.18
Nodes (11): scripts, build, db:migrate, db:seed, dev:server, lint, posttest, pretest (+3 more)

### Community 58 - "Superadmin Routes"
Cohesion: 0.25
Nodes (6): isSuper(), routes, upload, companyRoutes, routes, planRoutes

### Community 59 - "Checkout Components UI"
Cohesion: 0.25
Nodes (4): PaymentDetails(), products, ReviewOrder(), PaymentDetails()

### Community 60 - "Checkout Flow UI"
Cohesion: 0.31
Nodes (3): CheckoutPage(), ContactModal(), useStyles

### Community 61 - "Contact List Item UI"
Cohesion: 0.33
Nodes (7): ContactListItemModal(), ContactSchema, useStyles, useContactLists(), ContactListItems(), reducer(), useStyles

### Community 62 - "Settings Controller"
Cohesion: 0.33
Nodes (6): index(), update(), ListSettingsService(), Request, Request, UpdateSettingService()

### Community 63 - "Campaign Shipping Model"
Cohesion: 0.22
Nodes (9): CampaignShipping, AutoIncrement, BelongsTo, Column, CreatedAt, ForeignKey, PrimaryKey, Table (+1 more)

### Community 64 - "Ticket Tracking Model"
Cohesion: 0.22
Nodes (9): TicketTraking, AutoIncrement, BelongsTo, Column, CreatedAt, ForeignKey, PrimaryKey, Table (+1 more)

### Community 65 - "ORM Base Columns"
Cohesion: 0.22
Nodes (9): AutoIncrement, BelongsTo, Column, CreatedAt, ForeignKey, PrimaryKey, Table, UpdatedAt (+1 more)

### Community 66 - "Queue Settings UI"
Cohesion: 0.33
Nodes (6): ColorPicker(), QueueModal(), QueueSchema, useStyles, SchedulesForm(), useStyles

### Community 67 - "App Bootstrap"
Cohesion: 0.25
Nodes (5): app, bodyparser, messageQueue, sendScheduledMessages, routes

### Community 68 - "PWA Manifest"
Cohesion: 0.25
Nodes (7): background_color, display, icons, name, short_name, start_url, theme_color

### Community 69 - "Checkout Success UI"
Cohesion: 0.36
Nodes (5): CheckoutSuccess(), CheckoutWrapper, Container, SuccessContent, Total

### Community 70 - "i18n Locale Files"
Cohesion: 0.36
Nodes (4): messages, messages, messages, messages

### Community 71 - "Root Package Config"
Cohesion: 0.29
Nodes (6): author, description, license, main, name, version

### Community 72 - "Color Contrast Utils"
Cohesion: 0.52
Nodes (6): contrastColor(), getContrast(), getLuminance(), getRGB(), getsRGB(), getTextColor()

### Community 73 - "Ticket Header UI"
Cohesion: 0.53
Nodes (4): TicketHeader(), useStyles, TicketHeaderSkeleton(), useStyles

### Community 75 - "Debounce Utility"
Cohesion: 0.50
Nodes (4): debounce(), findAndClearTimeout(), Timeout, timeouts

### Community 76 - "Env Token Auth"
Cohesion: 0.50
Nodes (3): envTokenAuth(), TokenPayload, authRoutes

### Community 78 - "Legacy Express Server"
Cohesion: 0.50
Nodes (3): app, express, path

### Community 79 - "Queue Integration Logos"
Cohesion: 1.00
Nodes (4): Dialogflow logo (queue-integration partner avatar), n8n logo (queue-integration partner avatar), Typebot logo (queue-integration partner avatar), Webhook icon (queue-integration partner avatar)

## Knowledge Gaps
- **508 isolated node(s):** `es2021`, `node`, `jest`, `airbnb-base`, `plugin:@typescript-eslint/recommended` (+503 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **135 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `dependencies` connect `Backend Runtime Deps` to `Root Package Config`, `bcryptjs group`, `body-parser group`, `bull group`, `cookie-parser group`, `cors group`, `date-fns group`, `dotenv group`, `express group`, `express-async-errors group`, `fluent-ffmpeg group`, `gn-api-sdk-typescript group`, `@hapi/boom group`, `jsonwebtoken group`, `microsoft-cognitiveservices-sp group`, `multer group`, `mustache group`, `mysql2 group`, `node-cache group`, `node-cron group`, `nodemailer group`, `openai group`, `pg group`, `pino group`, `pino-pretty group`, `puppeteer group`, `qrcode-terminal group`, `reflect-metadata group`, `request group`, `@sentry/node group`, `sequelize group`, `sequelize-cli group`, `sequelize-typescript group`, `socket.io group`, `@types/fs-extra group`, `uuid group`, `@whiskeysockets/baileys group`, `xlsx group`?**
  _High betweenness centrality (0.082) - this node is a cross-community bridge._
- **Why does `ImportContacts()` connect `Contact List Item Controller` to `Contact List Controller`, `xlsx group`, `Contact List Item Model`?**
  _High betweenness centrality (0.079) - this node is a cross-community bridge._
- **Why does `xlsx` connect `xlsx group` to `Backend Runtime Deps`, `Contact List Item Controller`?**
  _High betweenness centrality (0.079) - this node is a cross-community bridge._
- **What connects `es2021`, `node`, `jest` to the rest of the system?**
  _508 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Contact List Modal UI` be split into smaller, more focused modules?**
  _Cohesion score 0.05173572228443449 - nodes in this community are weakly interconnected._
- **Should `Contact List Tables UI` be split into smaller, more focused modules?**
  _Cohesion score 0.0719562243502052 - nodes in this community are weakly interconnected._
- **Should `Chat Controller Service` be split into smaller, more focused modules?**
  _Cohesion score 0.05555555555555555 - nodes in this community are weakly interconnected._