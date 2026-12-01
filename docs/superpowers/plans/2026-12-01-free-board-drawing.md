# Free board drawing implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adicionar desenho livre, formas, setas, conectores e imagens ao Livre, preservando textos, notas, tarefas e dados existentes.

**Architecture:** Estender o canvas atual com controlador único de ferramentas e adaptadores SVG/DOM. BoardObject/BoardAsset usam DTOs, serviços e repositories existentes; histórico e lease são compartilhados com textos, sem unificar os contratos de domínio. Posições de cards continuam locais e endpoints são resolvidos por identidade.

**Tech Stack:** React/TypeScript, SVG/Pointer Events, IndexedDB Blob, bridge Tauri, Rust/SQLx, SQLite e PostgreSQL >=18. Sem nova biblioteca de editor nesta proposta.

**Spec:** `docs/superpowers/specs/2026-12-01-free-board-drawing-design.md`.

Status: implementado; validação final e revisão em andamento. Resultados executados e limitações estão em `docs/evidence/2026-12-01-free-board-drawing.md`; os cenários PostgreSQL dependem de ambiente isolado disponível. Sequência sugerida: nativa, uma tarefa por vez, porque ferramentas, histórico e recuperação compartilham interfaces sensíveis. Aceitação do plano não implica push, publicação ou restart.

## Global Constraints

- Sem IA, modais de edição ou alterações no estado de execução das tarefas.
- Coordenadas de mundo finitas em [-999996, 999996]; z inteiro entre 0 e 2^53-1. Zoom atual preservado: 0.00001 a 2.
- Frames dos novos objetos entre 12 e 9600 px por dimensão, múltiplos de 12; limites de textos e cards existentes não mudam.
- Caneta: máximo 8192 samples e 512 KiB UTF-8 por documento JSON; simplificação com erro máximo de 0.5 px de mundo, versão 1; checkpoint local a cada 500 ms.
- Imagens PNG/JPEG/WebP estáticas: upload 10 MiB, dimensão 8192 px, 16 milhões de pixels, decode 128 MiB, blob canônico 20 MiB, thumbnail até 512 px; quota local binária 100 MiB por perfil.
- Autosave 600 ms; histórico por board/sessão com 100 comandos ou 8 MiB, sem bytes de imagem; uma lease de edição para textos e objetos por perfil/board.
- Página 100 por padrão/500 máximo; summary de traço até 128 samples; capability `boards.free-drawing`; transferência versão 4, importando 1/2/3.
- `route -> dto -> service -> repository`; serviços não recebem pools/drivers. Nenhum arquivo fonte acima de 1000 linhas; migrations nos dois drivers; nunca testar no banco do produto.
- Não alterar ordem mista, currentSummary, hierarquia, Kanban, Auto-organizar ou geometria local de outros cards.

## Review Focus

1. Timeout depois do commit de imagem, seguido por reload e nova edição: replay deve manter um objeto/asset e todos os bytes recuperáveis (tarefas 3 e 5).
2. Alvo filtrado versus ainda carregando versus excluído: conector não pode mentir sobre destino nem perder identidade (tarefas 2 e 8).
3. Caneta digital gera pointercancel enquanto dois dedos iniciam zoom: não publicar gesto parcial nem roubar edição de texto/links (tarefas 6 e 7).
4. Outro perfil move card, texto vira nota e depois desfaz conversão: âncoras acompanham o alvo correto sem regravar layouts ou conectores (tarefa 8).
5. Undo incerto seguido de evento remoto e nova ação: preservar pilha, versão e idempotência sem apagar trabalho alheio (tarefas 5 e 9).

## Task 1: Contratos de objetos, assets e limites

**Files:** criar `src/dto/board_objects.rs`, `src/dto/board_assets.rs`, `tests/board_objects_contracts.rs`; modificar `src/dto/mod.rs`, `src/dto/contracts.rs`, `docs/kanban-openapi.yaml`. Gerar tipos frontend pelo script existente.

**Interfaces:** `ObjectKind`, `ObjectGeometry`, `ObjectStyle`, `Endpoint`, `TargetRef`; `validate_object(&ObjectDocument) -> Result<()>`; `CreateBoardObject`, `UpdateBoardObject`, `CreateBoardImage`, `BoardObjectSummary`. Fields e unions seguem spec §§4–7; create genérico rejeita image; update rejeita troca de kind/assetId. Expor as nove operações da tabela da spec.

- [ ] Escrever `rejects_invalid_geometry_and_cross_kind_fields`: assert invalid para NaN, infinito, x=1000000, frame w=11, 8193 samples, bytes=524289, offset=1.1 e target connector; aceitar 8192 samples dentro de 524288 bytes e ponto único.
- [ ] Rodar `cargo test --locked --features mcp --test board_objects_contracts`; confirmar falha por contratos ausentes.
- [ ] Implementar DTOs, validações e schemas; incluir 10 MiB de arquivo decodificado e alt 2048 bytes. Validar permissões de campos independentemente do transporte; não usar schema com recompilação por item em listagens.
- [ ] Reexecutar contratos e `npm --prefix frontend run generate:types`; confirmar tipos consistentes e testar payload de summary sem geometry completa/bytes privados.
- [ ] Commit `feat: define free board object and asset contracts`.

## Task 2: Persistência e lifecycle de objetos vetoriais

**Files:** criar migrations `migrations/202612010002_board_objects.sql`, `migrations/sqlite/0016_board_objects.sql` (verificar colisão antes de executar), `src/services/backend/board_objects.rs`, `src/services/backend/board_object_reads.rs`, `tests/board_objects_http_mcp.rs`, `tests/board_objects_persistence.rs`; modificar `src/services/backend/{mod,queries}.rs`, `src/repositories/{records,resources,query,reads}.rs` e equivalentes sqlite.

**Interfaces:** `BoardObject` Record e `BoardAsset` Record; handlers `run(unit:&mut UnitOfWork,c:&Command)->Result<Outcome>` e leitura pela infraestrutura de query. `validate_targets(records,board_id,endpoints)` aceita alvos ativos do mesmo board em create/rebind; deleted links já existentes permanecem legíveis. `BoardObjectSummary` não recebe conteúdo binário.

- [ ] Testar CRUD/replay/version/CAS/board arquivado, preservação de tombstone e ausência de efeitos em tasks. `rejects_cross_board_binding` rejeita note de outro board; `preserves_deleted_target_binding` conserva o vínculo após delete do alvo.
- [ ] Rodar os dois targets com `BEE_TEST_DRIVER=sqlite`, `OTEL_ENABLED=false`; verificar vermelho.
- [ ] Implementar migrations aditivas, snapshots read-only, filtro/ordem/paginação no banco, hidratação dirigida e changes; não carregar todos os blobs/traços para listagem. GET item traz documento completo.
- [ ] Rodar os targets em SQLite e PostgreSQL >=18 via `BEE_TEST_DATABASE_URL` isolada; verificar página 500 e bounded preview, sem global write lock em GET. Registrar impedimento de ambiente se houver, sem substituir por banco real.
- [ ] Commit `feat: persist versioned free board objects`.

## Task 3: Upload atômico, raster seguro e leitura de assets

**Files:** criar `src/services/backend/board_assets.rs`, `src/services/board_image_processing.rs`, `tests/board_assets.rs`; modificar `src/services/backend/mod.rs`, `src/repositories/contracts.rs` e adaptadores de blobs somente se necessário, `src/routes/backend.rs`, `src/routes/mcp_adapter.rs`, `src/dto/contracts.rs`, `src/services/api_info.rs`.

**Interfaces:** `normalize_board_image(input:&[u8])->Result<NormalizedImage>` retorna canonical/thumbnail bytes, MIME, w/h/hash; `createBoardImage` consome Command.upload + metadata/frame/alt e retorna `{object,asset}`. `downloadBoardAsset{Thumbnail}` resolve conteúdo no repository e monta resposta no adapter, sem write lock. HTTP usa multipart; MCP usa o `upload {name,mediaType,dataBase64}` existente.

- [ ] Testar 10 MiB+1, 8193 px, >16000000 pixels, SVG/GIF/animação e MIME falso; orientar JPEG, preservar alpha, remover metadata, limitar canônico a 20 MiB. Usar fixtures pequenas/cabeçalhos controlados para testar limites sem alocar imagens gigantes.
- [ ] Testar `lost_upload_response_replays_one_object_and_asset`, fingerprint incluindo bytes, falha entre blob e Record sem órfão confirmado, download após delete/restore e acesso cross-board inválido. Rodar `cargo test --locked --features mcp --test board_assets`; confirmar vermelho.
- [ ] Implementar processamento limitado fora da transação de escrita; persistir blobs+assets+objeto+replay numa UnitOfWork. Derivação determinística não deve gerar novo asset no replay. Nunca reutilizar remoção física de anexo para delete de imagem.
- [ ] Adaptar limites HTTP/MCP antes de decode; encoded base64 máximo `4*ceil(10485760/3)`, metadata separada limitada pelo schema; nenhum local path/URL fetch. Registrar capability só quando operações funcionarem; rodar testes em ambos os drivers e regressões `backend_files`.
- [ ] Gerar `cargo run --locked --features mcp --example mcp_catalog` para `docs/mcp-catalog.json`; regenerar tipos; commit `feat: upload recoverable board image assets atomically`.

## Task 4: Transferência versão 4 e compatibilidade

**Files:** modificar `src/repositories/transfer/{archive,json,sqlite,sqlite_restore,postgres,postgres_restore}.rs`, `src/services/data_transfer/validation.rs` e contratos de transferência afetados; criar `tests/board_objects_transfer.rs`; estender `tests/{transfer_validation,transfer_roundtrip}.rs`.

**Interfaces:** manifest v4 contém inventories board_objects/board_assets e respectivos blobs/thumbnails; versões 1/2/3 importam coleções novas vazias. Validação usa TargetRef/asset boardId e aceita tombstones válidos, não IDs inexistentes.

- [ ] Testar `roundtrip_graphics_assets_and_replay`, `legacy_v3_has_empty_objects`, `rejects_cross_board_asset_and_target`, `rejects_missing_blob`, `rejects_export_with_corrupt_cross_board_target`, `real_object_prevents_empty_restore`; incluir origem deleted e texto convertido com conector.
- [ ] Rodar novos targets e observar vermelho; implementar inventories, contagem e validações sem relaxar locks/seed HQ/empty-destination-only.
- [ ] Rodar os quatro pares SQLite/PostgreSQL, replay de upload após restore e regressões de cancelamento/commit incerto. Blobs canônicos e hashes devem permanecer exatos; checkpoints locais não entram no export.
- [ ] Commit `feat: transfer board drawings and image assets`.

## Task 5: Recuperação durável, bytes locais e lease compartilhada

**Files:** criar `frontend/src/features/board-canvas/{session,object-controller,object-draft-store,binary-draft-store}.ts` e testes; `src/dto/local_draft_blobs.rs`, `src/services/local_draft_blobs.rs`, `src/repositories/local_draft_blobs.rs`, `desktop/src/local_draft_blobs.rs`; modificar `src/dto/local_drafts.rs`, `frontend/src/state/local-drafts.ts`, `desktop/src/main.rs`, `board-text/{ownership,use-board-texts,save-controller}.ts`.

**Interfaces:** `BinaryDraftStore.put(scope,draftId,blob):Promise<{hash,size}>`, `get(...):Promise<Blob|null>`, `remove(...):Promise<void>`; `ObjectController.snapshot/subscribe/edit/flush/retry/resolve` preservam envelope `{operation,key,expectedVersion,body,blobRef?}`. `CanvasSession` é o único dono de lease e dos controllers por profile/board; adapter de texto preserva drafts legados `board-text`. Novo formato `board-object` inclui checkpoint state `incomplete|complete`.

- [ ] Testes fake-clock: checkpoint em 500 ms, debounce 600 ms, bytes confirmados antes do primeiro upload, quota 100 MiB e write error impedem falso Salvo, aba secundária não grava draft. Resultado perdido+reload reutiliza key/body/bytes exatos antes de nova revisão.
- [ ] Rodar `npm --prefix frontend test -- src/features/board-canvas`; confirmar vermelho. Testar repository nativo com temporários, hash divergente, nome/path traversal e escopos diferentes.
- [ ] Implementar Blob IndexedDB e bridge nativa limitada à origem/janela main; gravação atômica, quota por perfil e referências duráveis. Bridge transfere bytes em chunks limitados, sem armazenar arquivo inteiro em JSON/localStorage. Pending bytes não são coletados ao fechar componente; só após resultado confirmado durável.
- [ ] Generalizar lease sem alterar sua chave existente nem permitir duas owners; recuperar texto legados, operações desconhecidas e imagem em estados pending/confirmed. Novos snapshots remotos atualizam controller limpo e congelam conflito do sujo.
- [ ] Rodar testes de board-canvas, board-text e local drafts; commit `feat: recover drawing and binary image drafts`.

## Task 6: Ferramentas, seleção e superfície compartilhada

**Files:** criar `frontend/src/features/board-canvas/{tool-controller,selection,object-registry}.ts`, `{canvas-toolbar,object-layer,object-toolbar}.tsx`, `board-canvas.css` e testes; modificar `board-grid/{free-canvas,grid}.tsx`, `board-grid/free-interaction.ts`, `board-text/{free-board,text-item}.tsx`; criar catálogos `board-canvas.en.json`, `board-canvas.pt.json` e registrar em i18n.

**Interfaces:** `CanvasTool`, `CanvasToolController.handle(event,context):ToolEffect[]`; `ObjectRegistry.resolve(TargetRef):ResolvedTarget` retorna loading/visible/filtered/unavailable + frame; `ObjectLayer({items,camera,viewport,selection,onCommand})`. FreeCanvas recebe uma única bridge de canvas para tools/render/frames/keys, substituindo bridge exclusiva de texto sem duplicar câmeras.

- [ ] Testar `one_pointer_one_tool`, `double_click_text_only_in_select`, `editing_links_and_ime_ignore_tool_shortcuts`, `two_touch_pan_cancels_creation`, `cancel_restores_original_frame` e navegação por teclado. Testar capability antiga mantém textos e cards.
- [ ] Rodar `npm --prefix frontend test -- src/features/board-canvas src/features/board-grid/free`; verificar vermelho; implementar toolbar compacta e estados de preview/foco, arbitragem de eventos e pan temporário.
- [ ] Preservar snap12, zoom, card drag por alça, resize e posicionamento de notas convertidas; culling mantém objetos focados/ativos, stacking comum por host SVG. A lista de acessibilidade e toolbar numérica permitem operar sem pointer.
- [ ] Reexecutar testes, typecheck e audit:i18n; commit `feat: add unified free canvas drawing tools`.

## Task 7: Traços, formas e setas livres

**Files:** criar `board-canvas/{stroke-geometry,shape-geometry,line-geometry,hit-test}.ts`, `{stroke-item,shape-item,line-item}.tsx` e testes, `frontend/src/api/board-objects.ts`; registrar API em `frontend/src/api/types.ts` e factory HTTP existente.

**Interfaces:** `simplifyStroke(samples,tolerance=0.5):StrokeSamples`; `strokePath(document):PathGeometry`; `linePath(endpoints,route):PathGeometry`; `hitTest(path,screenPoint,camera,tolerancePx=8):boolean`. Geometria pura não conhece API. Controller da tarefa 5 recebe documento completo no release.

- [ ] Testar traço pontual, pressão ausente/coalescida, limites de 8192 samples/9600px/512KiB, curvas na tolerância, gesto com zoom alterado e pointercancel. Testar ellipse/diamond bounds, snap e linhas elbow determinísticas; resize não muda stroke width.
- [ ] Rodar testes de geometria/controller antes de implementação e confirmar vermelho; implementar samples, simplificação versionada, criação por drag, estilos fechados e renderer leve com previews.
- [ ] GET completo antes de editar traço truncado; não salvar summary de 128 samples. Ao limite, encerrar segmento com aviso; cancelar não produz mutação. Traço incompleto após crash exige ação inline.
- [ ] Testar no navegador mouse/touch/pen sintetizado e movimento sobre cards sem abrir links; rodar suite focada, commit `feat: draw strokes shapes and arrows on free boards`.

## Task 8: Conectores vivos e lifecycle dos alvos

**Files:** criar `board-canvas/{connector-resolution,connector-interaction}.ts`, `connector-ports.tsx` e testes; integrar ObjectRegistry, card layout completo, summaries de textos/objetos e referência convertedNoteId. Modificar `board-text/free-board.tsx` apenas nos adapters necessários.

**Interfaces:** `resolveEndpoint(endpoint,registry):{point,state}`; `resolveConnector(document,registry):{path,visibility,bounds}`; `pickBinding(screenPoint,registry,camera,radiusPx=12):Endpoint|null`. Resolver é puro: zero writes ao mover alvo. `TargetPicker` acessível filtra alvos permitidos do mesmo board.

- [ ] Testar dois perfis com cards em locais distintos, move/resize sem update do connector, conversão texto->nota->texto, alvo fora da viewport versus filtro versus loading, delete/restore e mesmo ID; rejeitar self-binding e targets linhas/traços.
- [ ] Rodar testes e observar vermelho; implementar feedback de porta/preview, Alt para ponto livre, vínculo pelo ID/side/offset/fallback e religar/desvincular.
- [ ] Resolver transformed bounds para Fit/culling, rotas elbow sem obstáculos, esconder por filtro com contador e mostrar fallback indisponível após delete; cancelar rebind restaura endpoint original.
- [ ] Validar por UI duas sessões/perfis independentes e testar API cross-board; commit `feat: connect free board objects by stable identity`.

## Task 9: Histórico único de textos e gráficos

**Files:** criar `board-canvas/{history,history-command,text-history-adapter,object-history-adapter}.ts` e testes; modificar `board-text/{history,use-board-texts}.ts`, `board-text/free-board.tsx`.

**Interfaces:** `CanvasCommand {resourceKey,bytes,undo():Promise<CommandResult>,redo():Promise<CommandResult>}`; `CanvasHistory.record/travel/invalidate`. Adapters mantêm before/after/version/receipt e envelopes pendentes; texto preserva seleção e grouping. Histórico tem uma pilha ordenada, não duas pilhas escolhidas pela seleção atual.

- [ ] Testar sequência texto->traço->vínculo->imagem->conversão com undo/redo na ordem inversa, imagem mantendo ID/asset, confirmações de rede fora de ordem mantendo sequência local, bytes fora do limite de snapshots, 100 comandos/8MiB, redo invalidado por nova ação.
- [ ] Testar timeout de inversa seguido por retry/remote base, composição IME e tentativa de ação enquanto busy; preservar testes de conflitos já existentes. Rodar alvo focado e confirmar vermelho.
- [ ] Implementar adapters e guardas, invalidar somente resourceKey remoto alterado, centralizar registro de sucesso tardio uma única vez. Não incluir movimentos de cards nem estado de execução.
- [ ] Rodar todos os testes board-text e board-canvas; commit `feat: unify undo for board texts and drawings`.

## Task 10: Imagens na UI e performance do canvas misto

**Files:** criar `board-canvas/{image-input,image-item,image-loader}.tsx`, `image-controller.ts` e testes; integrar BinaryDraftStore, ObjectController, toolbar e API. Criar fixture isolada e roteiro `docs/evidence/2026-12-01-free-board-drawing.md` durante execução.

**Interfaces:** `ingestImages(files:File[],origin:WorldPoint):Promise<ImageDraftResult[]>`; no máximo 10 por gesto, offset24, frame inicial até480. `ImageLoader` limita 8 thumbnails simultâneos, cancela downloads fora de viewport e revoga object URLs após uso. Alt e proporção persistidos no objeto.

- [ ] Testar drop/paste fora/dentro de editores, falha de um arquivo em lote sem perder os demais, cancelamento de picker, quota cheia, crash antes/depois de upload e resize proporcional com erro <=12px.
- [ ] Rodar testes e confirmar vermelho; implementar preview/progresso/erro por imagem, bytes locais antes do upload e placeholders sem quebrar geometria. Não buscar remotos via URL nem transferir imagens para notas automaticamente.
- [ ] Executar fixture da spec (1000 cards +1000 textos +1000 objetos), medir requests/DOM/frame times e registrar hardware. Não carregar originals/documentos completos fora da viewport; garantir p95<=32ms e nenhuma long task >100ms durante drag sustentado após carga. Ajustar culling/previews se necessário, sem reduzir fixture para passar.
- [ ] Commit `feat: place and recover images in mixed free boards`.

## Task 11: Integração final e documentação

**Files:** README.md, CHANGELOG.md Unreleased em inglês, documentação/evidência; contratos e catálogo gerados se alterados. Atualizar orientações de agentes apenas se houver mudança real no workflow.

- [ ] Executar cenários completos em browser e WebView2 isolados: criar todos os tipos, conectar a cada alvo, zoom, filtros, autosave, sair/voltar, offline/reload, undo/redo, delete/restore, transferência/replay e duas abas. Não usar/resetar dados do produto.
- [ ] Rodar `npm --prefix frontend run typecheck`, `npm --prefix frontend run audit:i18n`, `npm --prefix frontend test -- --maxWorkers=4`; `cargo build --locked --features mcp`, `cargo test --locked --features mcp` em ambiente isolado; `cargo test --manifest-path desktop/Cargo.toml --locked`. Conferir SQLite/PostgreSQL e quatro pares; separar bloqueio de ambiente de falha de implementação.
- [ ] Estagiar UI pelo fluxo `scripts/build-distribution.mjs`, verificar hashes de inputs/saída e build desktop com ícones configurados pelo projeto. Packaging não autoriza reiniciar serviços ativos. Registrar limitações e critérios não exercitados, inclusive hardware real de caneta se indisponível.
- [ ] Revisar diff/tamanho de módulos e regressões de texto/cards; efetuar revisão final conforme método escolhido, corrigir achados com testes; commit `docs: document free board drawing and validation`.
- [ ] Entregar links, resultados e riscos. Reiniciar somente se solicitado, com o mesmo perfil e dados. Não publicar/push implicitamente.

## Self-review do plano

Cobertura: spec §§1–4 nas tarefas 1/6/7, conectores §5 na 2/8, imagens §6 na 3/5/10, domínio §7 na 1–3, histórico/recuperação §8 na 5/9, transfer §9 na 4, aceitação §10 na 10/11. Os cinco focos têm regressões em tarefas nomeadas. Interfaces e números são compartilhados com a spec; não migrar BoardText para BoardObject. Dependências: 1→2→3→4; 1–3→5; 5→6→7→8→9→10→11. Nomes de migrations devem ser ajustados somente para evitar colisão, sem modificar migrações já aplicadas.
