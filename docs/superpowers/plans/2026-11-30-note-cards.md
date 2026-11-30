# Cards de nota — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Implementação autorizada e realizada posteriormente neste mesmo trabalho.

## Estado da execução

As funcionalidades deste plano foram implementadas. O [relatório de implementação e verificação](../../reports/2026-11-30-note-cards-and-manual-creation.md) registra as decisões finais, os testes executados e os limites de validação. As listas abaixo preservam o roteiro original; não são uma afirmação de execução manual de cada procedimento proposto.

**Goal:** Adicionar documentos de nota aos boards, editáveis visualmente e em Markdown, com salvamento confiável e sem IA.

**Architecture:** Nota é recurso separado de Task. HTTP/MCP compartilham Command/DTO/BackendService/UnitOfWork; SQLite e PostgreSQL fornecem persistência e consultas paginadas. React compõe página de nota, adaptador de editor e controlador de salvamento independentes.

**Tech Stack:** Rust/Axum/SQLx; SQLite e PostgreSQL >=18; React/TypeScript/TanStack Query; Milkdown/ProseMirror e CodeMirror 6 propostos, sujeitos à prova da tarefa 1; DOMPurify existente; Vitest e testes de navegador.

**Spec:** [Cards de nota — especificação](../specs/2026-11-30-note-cards-design.md). Ler ambos antes de implementar. Decisões técnicas/produto propostas estão marcadas na spec e podem ser revistas antes da execução.

## Global Constraints

- Sem IA, execução de provider, executor, progresso ou resumo de trabalho para notas.
- Markdown UTF-8 é a única fonte persistida; título 1–256 caracteres Unicode após trim; corpo até 262144 bytes UTF-8, inclusive vazio.
- Autosave após 800 ms, um request em voo por nota; mesma chave/versão/payload para retry incerto.
- Abrir/trocar modos sem editar não muda bytes nem versão; conteúdo visualmente incompatível mantém fonte e preview seguro somente leitura.
- Páginas próprias, sem modal de edição; temas, mobile, teclado e IME obrigatórios.
- Capability `boards.notes`; preservar contratos legados tasks/BoardView e restrições de execução de tarefas.
- Cards: notas primeiro, tarefas depois; ordenação independente por `(position,id)` em cada grupo, página padrão 20 e máximo 100.
- Route → dto → service → repository; nenhum arquivo fonte pode atingir 1000 linhas. Não criar camada paralela de persistência nem global write lock para leituras.
- SQLite/PostgreSQL têm migrações próprias; nunca editar migração aplicada, resetar produto ou usar banco de produto em testes.
- Testes PostgreSQL >=18 isolado com CREATEDB; `BEE_TEST_DRIVER=sqlite`, `BEE_TEST_DATABASE_URL` de teste e `OTEL_ENABLED=false` sem Jaeger.
- Transferência preserva conteúdo bruto, tombstones e replays, exige destino vazio e valida quatro pares de drivers.
- Não reiniciar serviço ativo para validar empacotamento; usar processo/porta/base isolados.

## Review Focus

- Fonte com HTML/comentários/diretivas não reconhecidos e colagem de documento externo: nenhuma perda silenciosa nem execução (tarefas 1 e 5).
- Composição IME, emoji no limite de bytes e digitação durante save lento: nenhum truncamento ou estado Salvo incorreto (tarefas 2 e 6).
- Criação com timeout, remount e retorno tardio: uma nota, envelope idempotente e rascunho mais novo preservado (tarefas 3 e 6).
- Paginação quando existem ambos os tipos, ranks iguais e filtros de executor: contagens/ordem consistentes, sem inventar semântica de tarefa (tarefa 4).
- Arquivamento de coluna/board, exclusão remota e restauração de backup antigo: nenhum dado órfão, ressuscitado ou perdido (tarefas 3 e 7).

## Mapa de integração

Arquivos existentes verificados: `docs/kanban-openapi.yaml` é lido por `src/dto/contracts.rs`; o router publica canônico `/api/v2` e alias `/api/v1` automaticamente; o gerador frontend lê `frontend/contracts/kanban-openapi.yaml`. Manter essas cópias sincronizadas e gerar os tipos, não editá-los à mão.

Backend existente: `src/services/backend/{mod,service,kanban,queries}.rs`; `src/repositories/{contracts,records,resources,reads,query}.rs`; adapters `src/repositories/sqlite/{resources,reads,query}.rs`; `src/routes/{backend,mcp,mcp_adapter,frontend}.rs`; `src/dto/{backend,contracts,mcp,api_info}.rs`; `src/services/data_transfer/` e `src/repositories/transfer/`.

Frontend existente: `frontend/src/features/boards.tsx`, `frontend/src/api/{types,http,http-transport,column-pages}.ts`, `frontend/src/routing/{location,entity-route}.ts`, `frontend/src/state/ui.ts`, `frontend/src/App.tsx`, `frontend/src/components/markdown.tsx` e `frontend/src/i18n/catalogs/`. Não acoplar uma nota a `TaskPage` ou ao runtime do chat.

Módulos novos propostos:
- `src/dto/notes.rs`: comandos tipados/limites e representação resumida.
- `src/services/backend/notes.rs`: criação, edição, lifecycle e movimento.
- `src/services/backend/board_cards.rs`: orchestration da leitura mista; regras de filtro de tipo.
- `src/repositories/board_cards.rs` e `src/repositories/sqlite/board_cards.rs`: SQL/snapshot de cards mistos.
- `frontend/src/api/notes.ts`: cliente tipado de notas e cards.
- `frontend/src/features/notes/{note-page,note-card,note-editor,note-toolbar,note-conflict}.tsx`: UI coesa por responsabilidade.
- `frontend/src/features/notes/{markdown-codec,editor-adapter,note-save-controller,note-draft-store}.ts`: conversão, edição e persistência local sem dependência do layout.
- `frontend/src/features/notes/notes.css`: estilos limitados à área de notas.

## Tarefa 1 — Provar fidelidade do editor e fixar dependências

**Arquivos:** criar `frontend/src/features/notes/{editor-adapter,markdown-codec}.ts`, `markdown-codec.test.ts`, `editor-adapter.test.ts`; alterar `frontend/package.json` e lockfile somente durante implementação.

**Interfaces:** `inspectMarkdown(source: string): {visualEditable: boolean; reasons: string[]}`; `NoteEditorAdapter` com `load(source)`, `getMarkdown()`, `focus()`, `destroy()` e callback `onChange(markdown, {userEdit, composing})`. Documento original permanece no controlador; eventos de load não são edições.

- [ ] Escrever corpus de testes com listas aninhadas, checklists, tabelas/escapes, links, código com crases internas, HTML/comentários/diretivas, emoji e acentos; verificar igualdade byte a byte sem edição e equivalência estrutural após edição visual suportada.
- [ ] Rodar `npm --prefix frontend run test -- src/features/notes/markdown-codec.test.ts src/features/notes/editor-adapter.test.ts`; confirmar falha por interfaces ausentes.
- [ ] Instalar versões compatíveis e fixadas no lockfile dos pacotes Milkdown necessários e CodeMirror 6; usar módulos OSS, sem recursos AI/collaboration/upload. Implementar adaptador e bloqueio visual seguro para fonte incompatível.
- [ ] Validar montagem/desmontagem React StrictMode, editor vazio e ida/volta de modo sem save; registrar versão escolhida e resultado do corpus na spec. Se houver perda não evitável, revisar a escolha antes das próximas tarefas de editor.
- [ ] Rodar os mesmos testes e typecheck, exigir PASS; commit `feat(notes): add loss-aware Markdown editor adapter`.

## Tarefa 2 — Recurso Note, migrações e leitura direcionada

**Arquivos:** criar `src/dto/notes.rs`, `src/services/backend/notes.rs`, migrações novas com sufixo `_notes.sql` nos diretórios atuais PostgreSQL e `migrations/sqlite/`; alterar `src/dto/mod.rs`, `src/repositories/{records,resources,reads,query}.rs`, adapters SQLite equivalentes; criar `tests/notes_persistence.rs`.

**Interfaces:** `Note` conforme spec; `validate_note_fields(title: &str, content: &str) -> Result<()>`; operações futuras `createNote/getNote/listNotes`. Nesta tarefa testar DTO e adapters diretamente; o despacho público será registrado na tarefa 3. Usar Record/Command/Outcome e contratos ResourceStore/TransactionStore existentes. Não expor pools aos serviços.

- [ ] Testar título vazio/256/257 Unicode, corpo 262144/262145 bytes, caracteres multibyte e leitura de Markdown/HTML bruto sem transformação. Testar armazenamento sem campos artificiais de autor/executor, IDs UUIDv7 e integridade de referência. Validações de criação em coluna/board arquivado são testes de serviço da tarefa 3.
- [ ] Rodar `cargo test --locked --features mcp -j 1 --test notes_persistence`; confirmar falha por recurso ausente.
- [ ] Adicionar notes à allowlist de records e aos codecs SQL dos dois drivers. Criar índices para board/status/archived/deleted/position/id; armazenar createdBy como metadata declarada. Reutilizar transação e time precision existentes.
- [ ] Implementar persistência/leitura filtrada e ordenada em snapshot, carregando somente contexto necessário; proteger contra leitura de nota cujo board foi excluído. Não introduzir read path baseado em preload global.
- [ ] Rodar teste nos dois drivers; `cargo build --locked --features mcp -j 1`; commit `feat(notes): persist board notes on SQLite and PostgreSQL`.

## Tarefa 3 — HTTP/MCP, lifecycle e precondições

**Arquivos:** alterar `docs/kanban-openapi.yaml`, `frontend/contracts/kanban-openapi.yaml`, `src/dto/{contracts,mcp}.rs`, `src/services/backend/{mod,notes,kanban}.rs`, `src/routes/mcp_adapter.rs` e módulo proprietário de capabilities em `src/services/`; criar `tests/notes_http_mcp.rs` e `tests/notes_lifecycle.rs`.

**Interfaces:** oito operations/rotas da tabela da spec, exceto implementação SQL mista da tarefa 4. DTOs `CreateNote {title,content,statusId}`, `UpdateNote {title?,content?}`, `MoveNote {statusId,beforeNoteId?}`, `ArchiveNote {archived,restoreStatusId?}`. Delete usa noteId e precondição do envelope. `getNote` retorna Note; mutações retornam Note conforme convenção de Outcome. MCP compartilha validação e transação.

- [ ] Escrever testes HTTP/MCP para mesmo erro/payload, criação sem executor, coluna de outro board/destino arquivado, PATCH atômico, retry com mesmo snapshot e colisão de chave, versão stale=412, contexto de ator inválido e acesso após exclusão.
- [ ] Escrever testes de mover nota para coluna final sem resumo, moverTask ainda proibido para mudança de status, beforeNoteId inválido/self, archive/restore em coluna desativada e bloqueio de desativar coluna com nota ativa.
- [ ] Rodar `cargo test --locked --features mcp -j 1 --test notes_http_mcp --test notes_lifecycle`; confirmar falhas antes da implementação.
- [ ] Registrar operações sem transportes conterem regras; implementar transições, leitura de board/coluna e reordenação de notas no UnitOfWork. Não emitir métricas/eventos de execução nem tomar controle de sessões. Preservar boundary loopback/origin existente.
- [ ] Publicar `boards.notes` somente quando backend completo for habilitado; gerar tipos com `npm --prefix frontend run generate:types` e catálogo com `cargo run --locked --features mcp --example mcp_catalog`. Validar cópias OpenAPI e schemas MCP.
- [ ] Rodar testes nos dois drivers e build; commit `feat(notes): expose versioned note lifecycle over HTTP and MCP`.

## Tarefa 4 — Cards mistos e compatibilidade de boards

**Arquivos:** criar módulos `board_cards` especificados no mapa, `tests/board_cards.rs`, `frontend/src/api/notes.ts` e `notes.test.ts`; modificar despacho de queries, contratos de repositório se necessário, `frontend/src/features/boards.tsx`, e extrair `frontend/src/features/board-card-column.tsx` se o limite de tamanho exigir; criar `frontend/src/features/notes/note-card.tsx`.

**Interfaces:** `BoardCard`, `NoteSummary`, `BoardCardsPage` da spec; operação `listBoardCards`; cliente `listBoardCards(boardId, {statusId,kind,title,updatedFrom,executorAgentId,blocked,offset,limit})`; query key inclui escopo, board, coluna e todos os filtros. Retornar noteTotal/taskTotal do mesmo snapshot. A listagem arquivada de notas usa listNotes.

- [ ] Testar 25 notas e 25 tarefas com páginas atravessando a fronteira dos grupos, ranks iguais, filtros por tipo/título/updatedFrom/executor/bloqueio e exclusão/arquivo entre carregamentos. Validar total/subtotais, ausência de body integral e preservação do BoardView legado.
- [ ] Rodar `cargo test --locked --features mcp -j 1 --test board_cards` e teste frontend `notes.test.ts`; confirmar falhas.
- [ ] Implementar UNION/contagens no banco dentro de snapshot; não unir duas páginas após paginação. Calcular excerpt seguro e limitado no módulo DTO/transformação a partir de projeção reduzida apropriada, sem enviar corpos integrais na resposta.
- [ ] Integrar fallback por capability e paginação por coluna; card nota abre rota própria. Preservar virtualização/carousel e navegação de tarefas. Exibir grupo e filtros conforme spec, invalidar origem e destino ao mover nota.
- [ ] Rodar testes backend nos dois drivers e regressões frontend `boards`, `kanban` e `column-pages`; commit `feat(boards): display paginated note and task cards`.

## Tarefa 5 — Página de nota e edição visual/código

**Arquivos:** criar componentes notes do mapa e `note-editor.test.tsx`, `note-page.test.tsx`, `note-paste.test.tsx`; alterar `frontend/src/{App.tsx,state/ui.ts,routing/location.ts}`, `src/routes/frontend.rs`, `tests/embedded_frontend.rs`; adicionar `notes.en.json`/`notes.pt.json` e registro em `frontend/src/i18n/resources.ts`.

**Interfaces:** `NoteEditor({value,onChange,mode,onModeChange,readOnly})` usa adaptador da tarefa 1; `NotePage` consome API da tarefa 3, buffer/controlador da tarefa 6 e ações da spec. Nenhum autosave dentro do adaptador visual. Composição pode usar controlador em memória até tarefa 6 integrar transporte real.

- [ ] Testar abrir editor sem modal, modo padrão visual, fonte idêntica sem editar, slash somente no contexto correto, toolbar via teclado, Escape, lista/tabela/código e troca de modo como checkpoint de undo.
- [ ] Testar colagem HTML com scripts/handlers/URLs perigosas, fragmentos Office simplificados, composição IME e fonte incompatível em modo visual somente leitura e nota arquivada sem controles de edição/movimento. Links HTTP(S) e imagens válidos preservam destino/alt.
- [ ] Rodar os testes frontend novos; confirmar falhas antes de implementar componentes.
- [ ] Implementar página, lazy loading, modo CodeMirror, sanitização de clipboard/preview/links, ações inline e tradução dos estados. Evitar usar renderizador existente que habilite embeds não previstos.
- [ ] Registrar rotas de criar e editar também no allowlist embedded; testar que notas/UUIDs válidos recebem SPA e assets/rotas inválidas/API/MCP não recebem HTML.
- [ ] Validar desktop/mobile, claro/escuro, teclado e rascunho vazio; commit `feat(notes): add visual and Markdown editing pages`.

## Tarefa 6 — Autosave e recuperação sem perda de conteúdo

**Arquivos:** criar `note-save-controller.ts`, `note-draft-store.ts`, `note-conflict.tsx` e respectivos testes na pasta notes; conectar `note-page.tsx` e navegação interna. Criar `src/dto/note_drafts.rs`, `src/services/note_drafts.rs`, `src/repositories/note_drafts.rs` para contrato/regras/armazenamento local e `desktop/src/note_drafts.rs` para transporte IPC; registrar módulos e comandos em `desktop/src/main.rs`. Extrair/reutilizar inicialização de `beeteam_installation` atualmente em `src/repositories/transfer/{postgres,sqlite}.rs`, sem ligar transferência administrativa.

**Interfaces:** `NoteDraftStore.load/save/remove(scope, draftId)` retorna Promise e armazena `{noteId?,baseVersion?,localRevision,title,content,pendingMutation?}`; pendingMutation inclui operation, idempotencyKey, expectedVersion e payload imutável. `NoteSaveController.edit`, `flush`, `retryPending`, `resolveConflict`, `discard`, `subscribe` e `dispose`; snapshots incluem buffer, estado e revisão confirmada. Transporte injetado permite testar sem rede. Web usa IndexedDB; desktop resolve namespace pela identidade persistente de instalação/perfil no serviço nativo. IPC aceita somente draftId e payload validado, sem paths ou escopo arbitrários; não fornecer acesso genérico a arquivos.

- [ ] Testar com relógio falso: 799 ms não envia, 800 ms envia; IME não envia parcial; request lento coalesce alterações; resposta antiga não marca revisão nova como salva.
- [ ] Testar criação com timeout e reload, retry exato de idempotência, duas instâncias concorrentes, 412 sem overwrite, 404 sem recriação, storage negado e nota no limite de bytes. Navegação/arquivo/exclusão não pode abandonar uma mutação desconhecida. Testar descarte somente de edições não enviadas e reconciliação tardia sem recriação. Testar reinício desktop com outra porta/origem recuperando o mesmo draft, instalação diferente sem acesso e origem/janela não autorizada rejeitada.
- [ ] Rodar `npm --prefix frontend run test -- src/features/notes/note-save-controller.test.ts src/features/notes/note-draft-store.test.ts`; confirmar falhas.
- [ ] Implementar adapters IndexedDB e nativo com tratamento explícito de erro, escopo, buffer único, serialização de writes e recuperação. No nativo, restringir IPC à janela/origem ativa e gravar por troca atômica em diretório dedicado com nomes derivados de IDs validados; limite do payload inclui envelope e documento conforme DTO. Testar interrupção durante gravação sem corromper o draft anterior. Abort de fetch não significa cancelamento de commit; manter envelope até resultado conhecido. Rascunho em memória não é anunciado como persistido.
- [ ] Integrar comparação inline e ações de saída da spec; servidor só é sobrescrito depois de resolução explícita com versão atual. Exibir “Salvo” somente após ACK da revisão atual.
- [ ] Rodar testes e verificar fluxo real offline/reload/reconexão e reinício desktop com nova origem; commit `feat(notes): add recoverable autosave and conflict handling`.

## Tarefa 7 — Transferência portátil e regressões de persistência

**Arquivos:** modificar `src/dto/data_transfer.rs`, `src/services/data_transfer/{validation,service}.rs`, `src/repositories/transfer/{contracts,json,archive,restore,postgres,sqlite,postgres_restore,sqlite_restore,seed}.rs` conforme os proprietários reais das constantes; estender `tests/transfer_roundtrip.rs` e criar `tests/notes_transfer.rs`.

**Interfaces:** formato novo inclui notes e mantém replays brutos; importador aceita formato legado conhecido com notes vazio. Migrar formato 1→2, documentar o valor exato e migrar validador/exportador/fixtures juntos. Se a constante mudar em paralelo, revisar o número antes de codificar. Não criar novo modo reset/cutover.

- [ ] Testar restauração de nota ativa/arquivada/excluída, Markdown bruto com HTML/comentários, versionamento, references e replay. Testar import legado sem notes, novo formato sem notes inválido e antigo importador rejeitando formato novo.
- [ ] Testar nota em board seed tornando destino não vazio, referência a coluna/board ausente rejeitada atomicamente e limites de corpo aplicado sem truncamento de dados.
- [ ] Rodar `cargo test --locked --features mcp -j 1 --test notes_transfer --test transfer_roundtrip`; confirmar falhas com fixtures novas.
- [ ] Implementar codecs/allowlists/validação e compatibilidade; preservar leases, confirmação de precisão, commit marker e tratamento de cancelamento existente.
- [ ] Validar os quatro pares de drivers e testes de cancelamento de upload/espera de writer lock; commit `feat(transfer): include notes in portable snapshots`.

## Tarefa 8 — Validação integrada e entrega

**Arquivos:** `README.md`, `CHANGELOG.md` (Unreleased em inglês), `docs/mcp-catalog.json`, relatório novo `docs/reports/YYYY-MM-DD-note-cards.md`; atualizar esta spec com versões escolhidas e evidência, sem marcar itens não executados.

- [ ] Criar teste de navegador de ponta a ponta em base isolada: nova nota → título/corpo → autosave → reload → edição visual/Markdown → mudança de coluna → arquivo/restauração → exclusão inline. Verificar que nenhum provider é acionado.
- [ ] Criar teste de navegador para offline, fechamento/remontagem, retorno de API lenta e conflito entre duas abas; comparar conteúdo final com as edições esperadas.
- [ ] Rodar `cargo build --locked --features mcp -j 1` e `cargo test --locked --features mcp -j 1 --no-fail-fast -- --test-threads=2` em SQLite e PostgreSQL >=18 isolado, além da matriz de transferência.
- [ ] Rodar `npm --prefix frontend run test -- --maxWorkers=4`, `npm --prefix frontend run build` e `npm --prefix frontend run audit:i18n`; exigir zero falhas, registrar avisos preexistentes separadamente.
- [ ] Gerar frontend embedded pelo `scripts/build-distribution.mjs`; com BEE_FRONTEND_DIST válido rodar `cargo test --locked --features mcp,embedded-ui -j 1 --test embedded_frontend`. Validar rotas reais com processo isolado, sem reiniciar app ativo.
- [ ] Inspecionar 390px e desktop, temas, foco/teclado/IME, empty/loading/error e documento de 256 KiB. Corrigir perda de dados, travamento de digitação ou overflow antes de entrega; medir parse/serialize sem rodar a cada tecla desnecessariamente.
- [ ] Atualizar README/changelog/relatório, conferir `git diff --check`, fontes abaixo de 1000 linhas, contratos gerados e nenhum arquivo alheio staged; commit `docs(notes): document note cards and validation`.

## Ordem e conclusão

Tarefas 1–4 firmam editor/contratos/persistência/board; 5–6 integram edição e salvamento; 7 é obrigatória antes de permitir notas em uma versão distribuída; 8 encerra a entrega. Não ativar capability para usuários enquanto transferência, lifecycle e editor não estiverem completos. Uma falha de fidelidade do editor é bloqueio de aceite, não motivo para descartar conteúdo.

Critérios da spec 1/6/8: tarefas 2–3; 2/3/4: tarefas 1/5; 5: tarefa 6; 7: tarefa 4; 9: tarefas 3/7/8; 10: tarefas 5/8. Todos permanecem pendentes neste plano.

## Integração com criação manual

O [plano de criação manual](2026-11-30-manual-creation.md) acrescenta entradas globais/contextuais e delega ao fluxo de nota nova definido aqui. A fundação de drafts da tarefa 6 deve compartilhar o store tipado/IPC da tarefa 2 daquele plano, caso ambos sejam executados; manter as fachadas de notes, sem duplicar a persistência nativa. Não criar dois controladores enviando POST para o mesmo draft de nota.
