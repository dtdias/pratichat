# Biblioteca de mídia do PratiChat

Capturas, GIFs e vídeos de demonstração, para reuso em documentação e apresentações.

> **Dados fictícios.** Empresa "Café Aurora", atendentes, contatos (telefones `+55 11 90000-0xxx`, e-mails `@exemplo.com.br`) e usuários (e-mails `@cafeaurora.exemplo`) e conversas são inventados. Nenhum dado real aparece. Conexão WhatsApp simulada no navegador, sem sessão real.

## Como as capturas foram feitas

- Ambiente: copia do projeto com dados de demonstração, navegador Chromium (Playwright), idioma pt-BR, sem toasts nem alertas visíveis.
- Desktop: 1440 × 900 em todas as telas, incluindo os dois dashboards. Tema escuro: via preferência do app.
- Mobile: 390 × 844 (largura de viewport, densidade 1×).
- GIFs: 960 px de largura, 10 fps, paleta de 64 cores, até 14,5 s, MP4 H.264.
- Vídeos: 1440 × 900, 30 fps, H.264 (yuv420p), sem áudio, faststart; poster no quadro de 8 s.

## Screenshots (`screenshots/`)

| Arquivo | Descrição | Dimensões | Duração | Tamanho | Tema | Dispositivo | Data | SHA-256 |
|---|---|---|---|---|---|---|---|---|
| `screenshots/agendamentos-claro.png` | Calendário de agendamentos de mensagens (visão mensal). | 1440×900 | — | 70 KB | claro | desktop | 2026-12-16 | `FCFB03673F03582F6A97AA1F77C5EBEB04AECEE97B300BD1A4B01C6DC49FA207` |
| `screenshots/atendimentos-claro.png` | Lista de atendimentos abertos e conversa aberta (tickets com tags e filas). | 1440×900 | — | 303 KB | claro | desktop | 2026-12-16 | `7B12F4A6013179BAB77B931ED7ACFDFDF36DE1F93755AD6EDB4F4692506A83A2` |
| `screenshots/atendimentos-escuro.png` | Mesma tela de atendimentos no tema escuro. | 1440×900 | — | 267 KB | escuro | desktop | 2026-12-16 | `216E2927F8E8C381727F2CB6F1B25896E456AAFB289BFBF6EDC32370766D8B20` |
| `screenshots/atendimentos-mobile-claro.png` | Lista de atendimentos no celular (390 × 844). | 390×844 | — | 67 KB | claro | mobile | 2026-12-16 | `52DE61C0C5D3FE4FC0BE4FB017282F224FCDFA4EED89570E0602EBD7098F19C7` |
| `screenshots/busca-tickets-claro.png` | Busca de tickets com termo digitado e resultados. | 1440×900 | — | 119 KB | claro | desktop | 2026-12-16 | `6616C30ABFD8A21C53EEED2F4BEA53BDD354443EA8EE30911D9AF093468B0C38` |
| `screenshots/campanhas-claro.png` | Campanhas em diferentes status: finalizada, em andamento, programada e inativa. | 1440×900 | — | 87 KB | claro | desktop | 2026-12-16 | `6EEAE9ACAE1D7D1B718B68B05ABC0F79EF68EF36801C027B24DADBA5BEC3A464` |
| `screenshots/chat-interno-claro.png` | Chat interno entre atendentes, com conversa aberta. | 1440×900 | — | 85 KB | claro | desktop | 2026-12-16 | `743E097FECFB9B60574F1D3B19E01EAC7419E30CA41DCB184920BF3F691B5BAC` |
| `screenshots/chat-interno-escuro.png` | Chat interno entre atendentes no tema escuro, com conversa aberta. | 1440×900 | — | 98 KB | escuro | desktop | 2026-12-16 | `F8CA610465C210BF883E0FF11B70E14CC39F3C679261938BD65B5A460DCAC283` |
| `screenshots/conexoes-claro.png` | Conexões do WhatsApp (sessão ativa, com ação de desconectar). | 1440×900 | — | 60 KB | claro | desktop | 2026-12-16 | `1676725D8F4EC3B18C86A8788C85C7DE4393FDB5534F9E61B849B0C5757A912E` |
| `screenshots/configuracoes-claro.png` | Configurações gerais da empresa (opções de atendimento). | 1440×900 | — | 72 KB | claro | desktop | 2026-12-16 | `67C37DCE300EE9C8D8D49D5369A2C3515970CD6C4D925E17D276868299F29BE8` |
| `screenshots/contato-detalhes-claro.png` | Conversa com o painel lateral de dados do contato aberto. | 1440×900 | — | 266 KB | claro | desktop | 2026-12-16 | `9EC4AC44B62AA4E32C6EBEC6C3B3F7B97E8EB57B64DC882BD0FFABFDE79C36EA` |
| `screenshots/contatos-claro.png` | Lista de contatos com número do WhatsApp e e-mail. | 1440×900 | — | 123 KB | claro | desktop | 2026-12-16 | `88CC449483ACE100E9E6515048074E0A84842D0E853B5A36B722FC53DE554DD0` |
| `screenshots/conversa-mobile-claro.png` | Conversa no celular (390 × 844). | 390×844 | — | 71 KB | claro | mobile | 2026-12-16 | `B56BEE264F41D6EA4B5513472C86D97D35A6AA56F49176A8864AB5330F67CBD1` |
| `screenshots/dashboard-claro.png` | Dashboard: cards de atendimento, tempos médios e desempenho por atendente (status online, estrelas). | 1440×900 | — | 104 KB | claro | desktop | 2026-12-16 | `33651ADC5455ACC41D0AFE7BE9C39B225EAE07B626598FD3D2DA1754A9CF13F4` |
| `screenshots/dashboard-escuro.png` | Dashboard no tema escuro. | 1440×900 | — | 110 KB | escuro | desktop | 2026-12-16 | `EC6B47610E9861509C836FC003B27D12BF90F1ADE3963F38B366A8269909FF95` |
| `screenshots/filas-claro.png` | Filas com cor e mensagem de saudação. | 1440×900 | — | 64 KB | claro | desktop | 2026-12-16 | `6369C90D1D067BA9D257BE38B78963EC0ADB500678440EC9C77F5F5529D9E641` |
| `screenshots/kanban-claro.png` | Kanban: tickets organizados em raias (tags do Kanban). | 1440×900 | — | 77 KB | claro | desktop | 2026-12-16 | `018BF3C98FD46C0FC951DEA0FD37FFB9C7DE52755F1ABE1B06850B63540B7E72` |
| `screenshots/kanban-escuro.png` | Kanban no tema escuro. | 1440×900 | — | 84 KB | escuro | desktop | 2026-12-16 | `6173D172A465DF8706D3E747A550E796F9F36781D53AAFDEAA38F490C6A84979` |
| `screenshots/login-claro.png` | Tela de login (e-mail e senha). | 1440×900 | — | 16 KB | claro | desktop | 2026-12-16 | `57FC9CD21009B6414AA8812CBD02A6FA64FCE56EB100262241C33A2B76540463` |
| `screenshots/respostas-rapidas-claro.png` | Respostas rápidas (atalhos como /pix e /bomdia). | 1440×900 | — | 65 KB | claro | desktop | 2026-12-16 | `9EDA40D718790686E34052BFBBAAF9374795C53FF7062F7962B9FEC8C8607161` |
| `screenshots/tags-claro.png` | Tags com cor e contagem de registros marcados. | 1440×900 | — | 83 KB | claro | desktop | 2026-12-16 | `8E8729379F84C903A0666AB2439525559E8A8FFC484CF809327EE9BE08505CEF` |
| `screenshots/tarefas-claro.png` | Lista de tarefas pessoais. | 1440×900 | — | 63 KB | claro | desktop | 2026-12-16 | `2296ED8224889A2C847D6B8CAC5DB490C91E1F02DA7CA2637DB439483F1B0DB4` |
| `screenshots/tickets-resolvidos-claro.png` | Tickets resolvidos (aba RESOLVIDOS). | 1440×900 | — | 123 KB | claro | desktop | 2026-12-16 | `2F8011D018EDBE2557ED0233F42B85AA866C1B8680B855B00D25829290236E9C` |
| `screenshots/transferencia-ticket-claro.png` | Modal de transferência de ticket (usuário, fila e conexão). | 1440×900 | — | 270 KB | claro | desktop | 2026-12-16 | `9396F651F682B6268FB91D708B79803BAC2AE60D798F95BF6F73A81661171463` |
| `screenshots/usuarios-claro.png` | Lista de usuários e perfis. | 1440×900 | — | 70 KB | claro | desktop | 2026-12-16 | `C040D081D5B108C6729EB3A81D50852BBC94BABE41962074AA9ACF0DB2920380` |

## GIFs (`gifs/`)

| Arquivo | Descrição | Dimensões | Duração | Tamanho | Tema | Dispositivo | Data | SHA-256 |
|---|---|---|---|---|---|---|---|---|
| `gifs/alternar-tema.gif` | Alternância entre tema claro e escuro. | 960×600 | 10.0 s | 1.03 MB | claro/escuro | desktop | 2026-12-16 | `4BA9B7226685D7EBBD54497D37D9970A14CBD1AB7C57ABA306DBD5E6736B3B31` |
| `gifs/demo-login-atendimentos.gif` | Demonstração: login, lista de atendimentos e abertura de conversas. | 960×600 | 14.5 s | 1.84 MB | claro | desktop | 2026-12-16 | `F64867E8A522F5ED02FBCFB49A5CD30A09FB7A79F54971D8C7A90A5F7B4BD5C7` |
| `gifs/kanban-mover-card.gif` | Arrastar um card entre raias do Kanban (move de verdade, via API). | 960×600 | 12.4 s | 951 KB | claro | desktop | 2026-12-16 | `1F2EE2C04321974E9FE19F3AA4DF0F25B6660BF1BB066E7B126294A84A176413` |
| `gifs/responder-atendimento.gif` | Abrir um ticket e enviar uma resposta. Envio simulado no navegador (POST respondido e mensagem gravada na base de demonstração). | 960×600 | 14.5 s | 1.38 MB | claro | desktop | 2026-12-16 | `D059B1DB1F171B3F60D39CC59ECD566D5701937932559956EA184F9C3040183C` |
| `gifs/transferir-ticket.gif` | Menu do ticket > Transferir, seleção da fila Suporte. Transferência não confirmada. | 960×600 | 13.2 s | 1.86 MB | claro | desktop | 2026-12-16 | `69372795D0FE3DD8642BC734E9F0725878BEE0AE5D58685BFE3EA3339F38AC80` |

## Vídeos (`videos/`)

| Arquivo | Descrição | Dimensões | Duração | Tamanho | Tema | Dispositivo | Data | SHA-256 |
|---|---|---|---|---|---|---|---|---|
| `videos/configuracao-inicial-poster.png` | Poster (quadro) do vídeo configuracao-inicial. | 1440×900 | — | 268 KB | claro | desktop | 2026-12-16 | `DD5FAB1FBE5B4D04D182B6BC334223BC28655B666EACF7979F08F6DA6CA8FB73` |
| `videos/configuracao-inicial.mp4` | Formulário "Adicionar fila" com o nome digitado, e tela de conexões (sem QR code escaneado). A fila e o usuário **não** são salvos neste vídeo. | 1440×900 | 88.5 s | 715 KB | claro | desktop | 2026-12-16 | `34EFC14F17EEE64211DACF82F22F5C5A02F8AA2737C1B8001CA868D71CCF6820` |
| `videos/fluxo-atendimento-poster.png` | Poster (quadro) do vídeo fluxo-atendimento. | 1440×900 | — | 375 KB | claro | desktop | 2026-12-16 | `599251CDAA597F52667D85E00EF8321AC9F87EB44BD7CCEF6CF500083EBEF248` |
| `videos/fluxo-atendimento.mp4` | Ticket pendente: aceitar, responder, aplicar tag "Orçamento" e clicar em FINALIZAR (no último quadro, a ação está em andamento). Envio simulado. | 1440×900 | 33.9 s | 591 KB | claro | desktop | 2026-12-16 | `2DB32E3FC2761280A0C61C69CD53A1CFB27D14A866B5AFDAE6A2D4FBC065B632` |
| `videos/tour-completo-poster.png` | Poster (quadro de 8 s) do vídeo tour-completo: mostra o dashboard sem dados de período. | 1440×900 | — | 387 KB | claro | desktop | 2026-12-16 | `520EC853C459A4A4AAA11169F24D7907D2105C478928709B865FA516F0E0FD85` |
| `videos/tour-completo.mp4` | Tour: login, dashboard, atendimentos, kanban, contatos, filas, conexões, agendamentos, campanhas e configurações. | 1440×900 | 74.8 s | 999 KB | claro | desktop | 2026-12-16 | `01F80D752B59A5BCEC2AE9F1409794CFFB034975FE5960B40A47B1D7A034973E` |

## Totais

- Screenshots: 25 arquivos, 2.75 MB.
- GIFs: 5 arquivos, 7.03 MB.
- Vídeos: 6 arquivos, 3.26 MB.
- Pasta inteira: 13.04 MB.

## Limites

- Envio de mensagem e transferência não passam pelo WhatsApp real: a resposta do envio é simulada e a mensagem é gravada na base de demonstração. Não há conexão real.
- Os vídeos não têm áudio.
- O tour (`tour-completo.mp4`) mostra a resposta simulada na versão de gravação anterior, com texto mais longo; o GIF `responder-atendimento.gif` e as capturas usam a versão curta.
- O vídeo `configuracao-inicial.mp4` não cria fila nem usuário (mostra o formulário preenchido e a tela de conexões).
- O poster do tour (`tour-completo-poster.png`) mostra o dashboard sem dados de período.
