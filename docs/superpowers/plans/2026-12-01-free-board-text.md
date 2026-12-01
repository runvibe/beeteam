# Textos no board Livre — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. A escolha de execução pode ser revisada pelo usuário; não iniciar implementação apenas por ler este plano.

**Goal:** Editar textos diretamente no Livre, com autosave recuperável, undo/redo e conversão atômica em nota.

**Architecture:** `BoardText` é um recurso de domínio separado, persistido pelo BackendService/UnitOfWork nos adapters SQLite/PostgreSQL. O frontend usa controller durável de escrita, histórico de comandos e uma camada de textos no canvas existente; câmera e posições de cards continuam nas preferências locais. HTTP e MCP compartilham contratos e serviços.

**Tech Stack:** Rust, SQLx, SQLite/PostgreSQL, React/TypeScript, TanStack Query, textarea nativo, IndexedDB e armazenamento nativo de rascunhos existentes. Sem biblioteca nova de editor, canvas ou colaboração.

**Spec:** [2026-12-01-free-board-text-design.md](../specs/2026-12-01-free-board-text-design.md). Ler integralmente antes de executar. Base inspecionada: `a407f3e`.

## Global Constraints

- Implementar somente após autorização. A entrega atual é documental; não reiniciar app, migrar banco ou instalar dependência.
- Conteúdo até 65536 bytes UTF-8, sem U+0000. Criação branca não persiste; conteúdo existente pode ficar vazio.
- Grade de 12 px; frame inicial 336 × 144; x/y ±999996, w 120–2400, h 48–1992; z inteiro seguro não negativo. Não alterar vizinhos nem o modo Auto.
- Estilo por bloco: fontSize 16/20/28/40/56, fontWeight 400/700, align left/center/right; color default/muted/accent/red/amber/green/blue.
- Autosave 600 ms, agrupamento de digitação 1000 ms; histórico por board/sessão limitado a 100 comandos ou 8 MiB. Rascunhos/requests pendentes persistem entre reinícios; histórico undo/redo não.
- UUIDv7 para identidades e keys; expectedVersion para toda mutação de recurso existente. Actor não é autenticação. Nenhuma chamada de inferência.
- Route → DTO → service → repository; serviços dependem de contracts.rs, não de pools/SQLx/HTTP. Módulos abaixo de 1000 linhas. Manter modelo de ownership/ordem mista atual.
- Conteúdo, estilo e frame de textos no banco; câmera/layout de cards locais. Conversão de conteúdo atômica no banco, aplicação local de posição recuperável por recibo.
- Reads paginados no banco: default 100, máximo 500, ordem por UUID; snapshots read-only. Writes usam UnitOfWork serial existente.
- Interface PT/EN, temas e foco preservados. Sem modal, IA, HTML executável, rich text por trecho, desenho ou CRDT.
- Dados reais nunca são fixtures. Não tocar `docs/plans/bee-team-desktop.md`. Nenhum push/release/restart é implícito na execução do plano.

## Review Focus

1. Composição IME ou colagem multibyte atravessando debounce/navegação: conteúdo e caret intactos — testes nas tarefas 1, 5 e 6.
2. Timeout depois de conversão confirmada no banco, antes de aplicar layout local: uma nota, texto sem duplicação e posição recuperável — tarefas 3, 5 e 8.
3. Outro cliente modifica a nota ou o texto antes de undo: conflito explícito, sem apagar trabalho remoto — tarefas 3 e 7.
4. Editor parcialmente fora da tela em zoom baixo, wheel dentro de texto longo ou atalho em outro editor: nenhuma captura indevida nem unmount de foco — tarefas 6 e 8.
5. Transferência legada/atual com texto convertido ou excluído e recibo incerto: preservar referências e replay nos quatro pares de drivers — tarefas 4 e 8.

## Mapa de módulos

Novos módulos de domínio: `src/dto/board_texts.rs`, `src/services/backend/board_texts.rs`, `src/services/backend/board_text_conversion.rs`, `src/services/backend/note_creation.rs`. DTO define dados/limites; serviço de textos trata lifecycle; conversão compõe a criação interna de nota na mesma UnitOfWork. `note_creation.rs` extrai a criação já existente, sem introduzir uma segunda política.

Persistência: integrar `board_texts` aos adapters `src/repositories/resources.rs`, `src/repositories/sqlite/resources.rs`, `records.rs`, `query.rs`, `reads.rs` e suas versões SQLite. Usar `TransactionStore::select` existente; estender contratos somente se uma operação não puder ser expressa sem carregar todas as linhas. Nenhuma route acessa storage.

Frontend novo em `frontend/src/features/board-text/`: `types.ts`, `save-controller.ts`, `draft-store.ts`, `history.ts`, `commands.ts`, `text-layer.tsx`, `text-item.tsx`, `text-editor.tsx`, `text-toolbar.tsx`, `conversion.ts`, `use-board-texts.ts`, `board-text.css`; API em `frontend/src/api/board-texts.ts`. Separar editor, estado durável, histórico e geometria. Reaproveitar tokens/transformação da câmera, não copiar o canvas.

## Task 1: Contratos e validação de textos

**Files:** criar `src/dto/board_texts.rs`, `frontend/src/features/board-text/types.ts`, `tests/board_texts_contracts.rs`; modificar `src/dto/mod.rs`, `src/dto/contracts.rs`, `docs/kanban-openapi.yaml`, `src/dto/api_info.rs`.

**Interfaces:** DTOs `BoardText`, `BoardTextSummary` (sem content: preview de até 512 caracteres Unicode, previewTruncated, identidade/metadados/style/frame), `TextStyle`, `TextFrame`, `CreateBoardText {content, style, frame}`, `UpdateBoardText {content?: string, style?: TextStyle, frame?: TextFrame}`, `ConvertBoardText {title, statusId}`, `ChangeConversion {conversionId, expectedNoteVersion}`. Envelope Command existente contém expectedVersion/actor/key. Função Rust `validate_text(content: &str, style: &TextStyle, frame: &TextFrame, creating: bool) -> Result<()>`. Capability `boards.free-text`. Formato wire de cada operação é o da tabela da spec; retornos de lifecycle são o snapshot do texto.

- [ ] Escrever `validates_unicode_frame_and_style`: aceitar exatamente 65536 bytes (incluindo emoji), rejeitar 65537/U+0000/NaN/campos desconhecidos; aceitar vazio em update, rejeitar em create; testar limites/múltiplos de 12 e enums fechados.
- [ ] Rodar `cargo test --locked --features mcp --test board_texts_contracts`; observar falha pelos contratos ainda ausentes.
- [ ] Definir schemas/DTOs e classificação explícita de mutações/replay: PATCH, delete, restore e conversion exigem UUIDv7/expectedVersion e entram no digest, inclusive expectedNoteVersion. Não usar apenas `path.contains("/notes")`.
- [ ] Rodar o teste até passar; gerar tipos frontend com `npm run generate:types` dentro de frontend. Testar que cliente antigo sem capability não expõe ferramenta Texto.
- [ ] Commit: `feat: define free board text contracts`.

## Task 2: Persistência e lifecycle HTTP/MCP

**Files:** criar `migrations/202612010001_board_texts.sql`, `migrations/sqlite/0015_board_texts.sql`, `src/services/backend/board_texts.rs`, `tests/board_texts_persistence.rs`, `tests/board_texts_http_mcp.rs`; modificar registros/adapters/reads/query do mapa, `src/services/backend/{mod,queries}.rs`, `src/routes/{backend,mcp_adapter,mcp}.rs` apenas onde necessário para wiring gerado, e as listas de recursos em changes/onboarding/transfer que precisarem reconhecer tabela. Confirmar numeração livre antes de criar migrações; nunca renumerar uma aplicada.

**Interfaces:** `board_texts::mutate(unit: &mut UnitOfWork, c: &Command) -> Result<Outcome>`; `board_texts::list(unit: &mut UnitOfWork, c: &Command) -> Result<Outcome>`. Operações create/get/list/update/delete/restore, com estado derivado de deletedAt/convertedAt. Envelope Record atual; recibo de conversão reservado como metadado interno, não editável por DTO.

- [ ] Escrever testes de create/update/delete/restore e replay; board arquivado/excluído; ator humano sem identidade fictícia; rejeição de update em texto convertido; listar active/deleted/converted/all sem atravessar boards.
- [ ] Rodar os novos testes com `BEE_TEST_DRIVER=sqlite`, `OTEL_ENABLED=false` e observar falhas; implementar migrações e serviços usando adapters atuais.
- [ ] Testar paginação 100/500 com mais de 500 registros: ordenar por UUID, nenhum preload global em GET, nenhuma espera pelo write lock. Contexto hidrata somente board/recurso necessário. Confirmar código de arquivamento/exclusão de board não considera texto como tarefa em execução.
- [ ] Testar summary com emoji e mais de 512 caracteres: preview não separa codepoint, previewTruncated é correto, content/recibo interno ausentes. GET retorna os 65536 bytes integrais; query não carrega documentos completos fora da página solicitada.
- [ ] Executar os mesmos testes em PostgreSQL >=18 isolado via `BEE_TEST_DATABASE_URL`, além do SQLite. Asserções de HTTP/MCP comparam versão, corpo, erros e replay, não apenas status.
- [ ] Commit: `feat: persist board texts across HTTP and MCP`.

## Task 3: Conversão em nota e inversão atômicas

**Files:** criar `src/services/backend/note_creation.rs`, `src/services/backend/board_text_conversion.rs`, `tests/board_texts_conversion.rs`; modificar `src/services/backend/{notes,board_texts,mod}.rs`, `src/dto/board_texts.rs`, `docs/kanban-openapi.yaml` e retenção de replay em `src/repositories/contracts.rs`/adapters se necessário para requests recuperáveis.

**Interfaces:** `note_creation::create_in(unit: &mut UnitOfWork, c: &Command, board_id: Uuid, input: CreateNote) -> Result<Uuid>` reutilizada por createNote e conversão. `board_text_conversion::mutate(unit: &mut UnitOfWork, c: &Command) -> Result<Outcome>` implementa convert/undo/redo. `plain_text_to_note_markdown(content: &str, bold: bool) -> Result<String>` conserva texto literal; resultado passa em validate_note_fields, sem truncar. Resposta `ConversionResult {text, note, conversionId, suggestedFrame}`; undo/redo retornam a mesma forma com snapshots atualizados.

- [ ] Escrever `conversion_is_atomic_and_replayable`: injetar falha antes do commit e timeout depois; assert uma nota/uma origem, mesma resposta no replay e nenhum provider chamado. Testar coluna arquivada após abrir o formulário.
- [ ] Escrever `conversion_undo_preserves_changed_note`: nota intacta permite undo/redo com mesmo UUID; update/move/archive/delete independente causa conflito sem mutação parcial. Texto alterado após undo invalida redo; keys antigas continuam retornando seus snapshots originais.
- [ ] Rodar testes vermelhos; extrair criação de nota sem alterar comportamento existente e implementar recibo interno com estados applied/undone, snapshot/digest, versões e conversionId. Usar `card_order::place` e apenas uma transação para cada ação.
- [ ] Testar strings com `<script>`, `#`, listas, links, asteriscos, barra invertida, espaços/quebras e texto no limite. Texto renderizado da nota mantém o conteúdo; output acima do limite de nota falha com erro sem perda. Não gerar HTML para estilos do canvas.
- [ ] Rodar `notes_lifecycle`, `notes_http_mcp`, `board_texts_conversion` e testes de ordem mista existentes nos dois drivers; commit `feat: convert board texts to notes atomically`.

## Task 4: Transferência e contratos gerados

**Files:** modificar `src/repositories/transfer/{archive,contracts,postgres,sqlite,postgres_restore,sqlite_restore,restore,seed}.rs`, `src/services/data_transfer/validation.rs`, `src/dto/data_transfer.rs`, `docs/data-transfer-openapi.json`, `docs/mcp-catalog.json`; criar `tests/board_texts_transfer.rs`; regenerar tipos frontend e material MCP derivado conforme scripts atuais.

**Interfaces:** formato de exportação 3 contém `board_texts` e metadados internos/replay; importador lê 1/2 com coleção vazia e 3 com validação completa. Conversões referenciam nota e board existentes, inclusive registros logicamente excluídos. Desconhecido/futuro é rejeitado.

- [ ] Escrever fixtures de formato 1/2/3 e falhas por referência cruzada/ausente, estilo inválido e recibo adulterado. Preservar texto, frame e snapshots de replay byte a byte onde o contrato exige.
- [ ] Rodar vermelho; implementar inclusão explícita da tabela, validação e descoberta de destino não vazio. Textos reais tornam destino não vazio; seed HQ intacta mantém exceção atual.
- [ ] Testar os quatro pares SQLite→SQLite, SQLite→PostgreSQL, PostgreSQL→SQLite e PostgreSQL→PostgreSQL, com origem convertida/excluída e retry de conversão após restore. Rodar regressões de cancelamento/commit incerto/lease, sem force/reset.
- [ ] Regenerar catálogo: `cargo run --locked --features mcp --example mcp_catalog`; revisar OpenAPI/capability/tipos e exemplos dos nove tools. Não anunciar capacidade ausente.
- [ ] Commit: `feat: transfer board texts and conversion receipts`.

## Task 5: Controller de autosave e rascunhos recuperáveis

**Files:** criar `frontend/src/api/board-texts.ts`, `frontend/src/features/board-text/{save-controller,draft-store,use-board-texts}.ts`, testes `save-controller.test.ts` e `draft-store.test.ts`; modificar `frontend/src/state/local-drafts.ts`, `src/dto/local_drafts.rs`, `src/services/local_drafts.rs`, `src/repositories/local_drafts.rs` e `desktop/src/local_drafts.rs` apenas para registrar o novo kind/workflow. Não disfarçar texto como draft de nota.

**Interfaces:** `BoardTextApi` espelha operações da tarefa 1; `TextBuffer {content, style, frame}`; `TextSaveController` expõe `snapshot()`, `subscribe(listener)`, `edit(buffer)`, `flush(): Promise<BoardText>`, `retry(): Promise<void>`, `resolveConflict(choice: "server" | "local"): Promise<void>`. `TextDraft` inclui boardId, draftId, textId opcional, baseVersion, revisão local, buffer e envelope pending imutável. `TextDraftStore.load/save/remove` segue isolamento e atomicidade da infraestrutura atual. Registro de controllers por profile/board/draftId retém controllers sujos sem componente montado.

- [ ] Testes com relógio fake: 599 ms sem envio, 600 ms um envio; IME em andamento não envia; autosave não substitui seleção nem dispara duas creates; branco novo não cria. Editar enquanto update está em voo preserva a revisão seguinte.
- [ ] Testar persistência local antes do request; timeout pós-commit/reload reutiliza corpo/key/version exatos; versão nova aguarda replay; erro local não aparece como `Salvo`; 409 conserva buffers e exige escolha explícita.
- [ ] Implementar controller, draft kind/workflow e discriminador `format: "board-text"`, validação de rascunho e resumo recuperável; atualizar detecção existente que hoje reconhece qualquer buffer/boardId como nota. UI não oferece descarte silencioso quando gravação local falha. Incluir recibo pendente de aplicação de layout/conversão.
- [ ] Executar `npx vitest run src/features/board-text/save-controller.test.ts src/features/board-text/draft-store.test.ts` em frontend e testes Rust de local_drafts; comparar browser/native com rascunhos de outro perfil, corrompidos e legados.
- [ ] Commit: `feat: autosave and recover free board text drafts`.

## Task 6: Edição no canvas e apresentação

**Files:** criar `frontend/src/features/board-text/{text-layer,text-item,text-editor,text-toolbar}.tsx`, `board-text.css`, `text-layer.test.tsx`, `text-editor.test.tsx`; modificar `frontend/src/features/board-grid/{grid,free-canvas}.tsx`, `free-geometry.ts` somente para utilitários comuns seguros; adicionar catálogo `board-text.en.json`/`board-text.pt.json` e registrar no loader i18n existente.

**Interfaces:** `BoardTextLayer({boardId, camera, viewport, readOnly, cardsZ, onCameraChange})`; viewport é RefObject<HTMLElement|null>, camera usa Camera existente, cardsZ é lista de z do modelo completo de cards. `TextEditor({buffer, onChange, onCompositionChange, onFinish})` não conhece API. `TextToolbar({selection, disabled, onCommand})` emite comandos tipados para controller/histórico, nunca writes diretos. A camada expõe bounds/complete para Fit e objetos focados/ativos para culling.

- [ ] Testes vermelhos: duplo clique somente em fundo, botão+clique/toque, Enter no centro, Escape cancela inserção, rascunho vazio sai sem request; seleção e editor não iniciam pan/drag.
- [ ] Implementar textarea simples com estilo do bloco, toolbar contextual, alça superior e resize encaixados em 12 px, sem qualquer auto-organização. Reusar transformação de coordenadas e regras de atalhos/links, sem encaminhar eventos do editor ao gesto do canvas.
- [ ] Testar composição/colagem/emoji e text selection; save/refetch não remonta editor. Fontes/cor/alinhamento são de bloco inteiro. Resize altera frame, não fontSize. Rolar conteúdo longo não move a câmera enquanto houver scroll interno disponível.
- [ ] Testar abertura de preview truncado: GET carrega documento completo antes de permitir editar; falha deixa retry inline e não converte preview em buffer editável. A coleção de 1000 objetos não dispara 1000 GETs. Modo readOnly permite leitor completo, sem mutações.
- [ ] Testar Fit com textos+cards e coleção incompleta, virtualização/foco, zoom 0.5/1/2 e zoom distante, readOnly, filtros de cards, menu fora da viewport e touch targets de 44 px. Sem textos em Kanban/Auto/contadores.
- [ ] Rodar testes, typecheck e `npm run audit:i18n`; validar screenshot light/dark e fluxo real em browser/WebView2 isolados. Commit `feat: edit text blocks directly on the free canvas`.

## Task 7: Histórico de comandos e undo/redo

**Files:** criar `frontend/src/features/board-text/{history,commands}.ts`, `history.test.ts`, `commands.test.ts`; integrar toolbar/editor/controller/camada da tarefa 6.

**Interfaces:** `TextCommand` union create/edit/style/move/resize/delete/convert, com targetId, before/after, seleção e recibos necessários; `TextHistory.record(command)`, `undo(): Promise<void>`, `redo(): Promise<void>`, `canUndo`, `canRedo`. `TextCommandExecutor.execute(command, direction: "forward" | "inverse"): Promise<void>` usa o controller e endpoints dedicados; nunca chama dois endpoints para simular inversão de conversão. Histórico por profile/board, não global entre boards.

- [ ] Testes vermelhos com 999/1000 ms, mudança de seleção, paste, Enter e IME: agrupamento conforme spec; autosave não aumenta a pilha; 101º comando/mais de 8 MiB remove o mais antigo; nova ação após undo limpa redo.
- [ ] Implementar inversões versionadas e recuperação da seleção. Testar undo enquanto request está em voo: resolver envelope original antes de gravar inversão; quando ainda não enviado, trocar somente buffer pendente.
- [ ] Testar create/delete/restore com mesmo UUID, geometria/style e texto vazio, 409 remoto e falha local. Conflito não pode pular para comando anterior nem escrever sobre versão nova.
- [ ] Integrar Ctrl/Cmd+Z, Shift+Z e Ctrl+Y apenas no contexto permitido. Testar inputs de filtro, editor de notas, busca do browser e IME sem captura; troca de board mantém pilhas separadas, reinício não promete histórico antigo.
- [ ] Rodar `npx vitest run src/features/board-text/history.test.ts src/features/board-text/commands.test.ts src/features/board-text/text-editor.test.tsx`; commit `feat: undo and redo board text actions`.

## Task 8: Conversão na UI, integração e entrega

**Files:** criar `frontend/src/features/board-text/conversion.ts`, `conversion.test.ts`, `conversion-panel.tsx`, `conversion-panel.test.tsx`; modificar `frontend/src/features/board-grid/{order,free-preferences}.ts` e testes para nova operação local `placeConvertedNote {id, frame}`, controller/draft/history; atualizar README, CHANGELOG Unreleased e evidência em `docs/evidence/2026-12-01-free-board-text.md`.

**Interfaces:** `TextConversionController.prepare(textId)`, `confirm({title,statusId}): Promise<ConversionResult>`, `reconcile(): Promise<void>`. `placeConvertedNote` insere geometria somente se ainda ausente, adapta mínimos da nota, preserva câmera e todos os outros UUIDs; replay não sobrescreve posição já editada. Histórico convert guarda receipt para usar undo/redo da tarefa 3. Para outros perfis, `getBoardText`/list state=converted fornece vínculo e suggestedFrame derivado para inserir apenas notas ainda sem posição local.

- [ ] Testes vermelhos: flush de composição/buffer antes de conversão, form inline com título/coluna, sem coluna ativa, duplo clique em confirmar, offline, board arquivado e coluna removida antes do commit.
- [ ] Implementar sequência: rascunho durável → flush confirmado → envelope de conversão durável → request único → guardar receipt → inserir posição local → confirmar receipt aplicado. Na falha local, preservar noteId e oferecer retry sem nova conversão. Changes/refetch não podem fazer sumir o único objeto visível enquanto o resultado estiver incerto.
- [ ] Testar crash em cada fronteira acima, reload e mudança de modo antes de concluir; nota aparece uma vez e origem não duplica. Undo/redo que falha no CAS mantém nota/texto sem alteração parcial. Conversão substitui apenas o objeto no Livre e não reordena cards existentes.
- [ ] Executar fluxo real isolado browser e WebView2: criar/editar/reabrir, texto longo e IME, offline/retry, snap+zoom, seleção, teclado, undo/redo, conversão, edição posterior da nota impedindo undo, transferir e reabrir. Fixture de 1000 cards + 1000 textos; medir DOM/long tasks e não montar um editor por objeto. Não usar banco do produto.
- [ ] Executar `cargo build --locked`, `cargo test --locked --features mcp` com SQLite isolado e suites novas/regressões em PostgreSQL >=18 isolado; `cargo test --manifest-path desktop/Cargo.toml --locked`; frontend typecheck, audit i18n e suíte completa estável. Estagiar frontend com `node scripts/build-distribution.mjs` no fluxo de distribuição existente, sem reiniciar serviço ativo apenas para packaging. Registrar limitação de ambiente como não validada, não como aprovação.
- [ ] Revisar diff, cobertura da spec e tamanho de módulos; regenerar contratos/catálogo se mudaram; documentar resultados separando unit/integration/build/runtime/aceitação humana. Commit `feat: finish free board text conversion and recovery`. Push, publicação e restart apenas quando solicitados.

## Self-review do plano

Cobertura: criação/edição/visualização na tarefa 6; domínio/limites na 1–2; autosave/recuperação na 5; histórico na 7; conversão atômica na 3 e apresentação/reconciliação na 8; backup/transferência na 4. Os cinco focos de revisão têm testes nomeados em suas tarefas. Nova API, recursos, drafts e preferências têm identidades distintas, sem restaurar ownership antigo nem transformar texto em tarefa.

Pontos de produto para revisão antes da execução: formatação por bloco; textos e sua posição compartilhados pelo banco enquanto cards permanecem locais; histórico undo/redo limitado à sessão e ao subsistema de textos; conversão não transporta cor/tamanho/alinhamento para HTML; undo de conversão não apaga nota modificada posteriormente. São escolhas explícitas da spec, não pendências a resolver silenciosamente durante a implementação.
