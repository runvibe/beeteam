# Conversation Archive Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Implementation was subsequently authorized by the user.

**Delivery evidence:** [Relatório e decisões de implementação](../../reports/2026-11-30-conversation-archive.md). Os testes relacionados foram consolidados em cenários de ciclo completo; consulte o relatório para resultados e limites.

**Goal:** Arquivar conversas e gerenciar consulta, restauração e exclusão lógica pela seção de configurações do Bee Team.

**Architecture:** HTTP e MCP compartilham DTOs e um módulo de ciclo de vida de ManagedAgentService. Reutilizar Record, UnitOfWork e snapshots existentes; consultas paginadas ficam nos adapters SQLite/PostgreSQL. Componentes React dedicados integram menus de conversas e configurações globais.

**Tech Stack:** Rust, Axum, SQLx, SQLite/PostgreSQL >=18, MCP, React, TypeScript, TanStack Query, Vitest.

**Spec:** [Arquivamento e exclusão de conversas](../specs/2026-11-30-conversation-archive-design.md).

## Global Constraints

- Escopo: `managed_conversations`; excluir referências externas, chats legados e conversas canônicas de tarefas.
- Exclusão lógica local; preservar provider threads, arquivos, tarefas e replays históricos. Não prometer purga física.
- Paginação arquivada: padrão 50, máximo 100, `(archived_at DESC, id DESC)`.
- Bloquear archive/delete para qualquer pedido fora de `completed`, `failed`, `cancelled`, ou aprovação pendente.
- Capability: `conversations.archive`; sem fallback local em backends antigos.
- Respeitar route → dto → service → repository; nenhum arquivo fonte pode atingir 1000 linhas.
- Não usar bancos de produto para testes; `BEE_TEST_DRIVER=sqlite` e PostgreSQL >=18 isolado com `BEE_TEST_DATABASE_URL` e CREATEDB.
- Usar `OTEL_ENABLED=false` sem Jaeger; não reiniciar o app do usuário para validar packaging.
- Não editar migrações antigas; novos índices, se necessários, exigem migrações específicas de ambos os drivers.

## Review Focus

- Corrida entre arquivar e enviar texto/voz: uma ordem serial válida, sem execução oculta (tarefas 2 e 3).
- URLs antigas de filhos e SSE aberto após exclusão: sem acesso novo ao conteúdo; preservar somente a exceção de replays legados (tarefas 2 e 3).
- Conversa de outra instalação, agente arquivado ou configuração antiga: pode ser organizada sem prometer retomada (tarefas 2 e 4).
- Timeout de mutação e remount: repetir mesma chave/payload/versão, sem duplicação ou desaparecimento otimista (tarefas 3 e 4).
- Restauração de snapshot e conversas canônicas: nenhum ressurgimento acidental nem perda do histórico de tarefas (tarefas 1, 2 e 5).

## Mapa de arquivos e responsabilidades

Criar:
- `src/dto/conversation_lifecycle.rs`: enum de ação, validação e cursor da listagem arquivada.
- `src/services/managed_agents/lifecycle.rs`: transições e guardas de domínio.
- `src/services/conversation_activity.rs`: coordenador compartilhado de reservas de voz e exclusão mútua por conversa.
- `tests/managed_conversation_lifecycle.rs`: integração HTTP/MCP e ciclo completo.
- `tests/managed_conversation_visibility.rs`: acesso a filhos, streams e produtores.
- `frontend/src/features/archived-conversations-settings.tsx` e `.test.tsx`: gestão de arquivadas.
- `frontend/src/features/conversation-lifecycle-actions.tsx` e `.test.tsx`: ações reutilizáveis e confirmação.
- `frontend/src/features/conversation-lifecycle-mutations.ts` e `.test.ts`: identidade persistida de mutação e invalidação de caches.

Modificar:
- `src/dto/mod.rs`, `src/dto/managed_sessions.rs`, `src/services/managed_agents/{mod,writes,reads,sessions,prepare_conversation,voice_history,files,execution,conversation}.rs`: ligação, leitura e guardas.
- `src/repositories/managed_agent_reads.rs`, `src/repositories/sqlite/managed_agent_reads.rs`: filtros e snapshots direcionados.
- `src/routes/managed_agents.rs`, `src/routes/managed_agents_mcp.rs`: adapters; localizar o registro atual de schemas/tools antes de registrar novos nomes.
- `src/services/voice.rs`, `src/services/mod.rs`, `src/state.rs`: injeção do mesmo coordenador no serviço de voz e no ciclo de vida.
- `docs/proposals/managed-agents-openapi.json`, `docs/proposals/managed-agents-mcp.json`, `docs/proposals/managed-agents-contract.md`, `docs/mcp-catalog.json`: contratos e catálogo.
- `frontend/src/api/managed-agents.ts`, `frontend/src/features/{sessions-sidebar,managed-agent-chat,managed-agent-history,data-transfer}.tsx`, `frontend/src/state/chat-panel.ts`: API, menus, seleção e composição.
- Catálogos de tradução de sessions/settings/managed em `frontend/src/i18n/catalogs/`; descoberta de capabilities no módulo que atualmente publica a lista de `/api/v1/info`.
- `tests/transfer_roundtrip.rs`, `tests/managed_sessions_http.rs`, `README.md`, `CHANGELOG.md`: regressões, documentação e entrega.

## Task 1: Contratos e leitura paginada

**Interfaces:** `ConversationLifecycleAction { Archive, Restore, Delete }`; `ArchivedConversationQuery::parse(&BTreeMap<String,String>) -> Result<Self>` com `limit` e cursor; `ManagedAgentService::archived_conversations(&BTreeMap<String,String>) -> Result<Value>`. Operação interna `managed:archived-conversations` retorna `{items,nextCursor}`.

- [x] Criar testes de DTO para limite padrão 50, máximo 100, rejeição de 0/101, UUID inválido e cursor de outra listagem. Adicionar testes de leitura para empate de timestamps, páginas consecutivas, agente sem equipe, contexto arquivado, exclusão de canônicas/deletadas e filtragem antes do limite.
- [x] Rodar `cargo test --locked --features mcp --test managed_conversation_lifecycle` com SQLite isolado; confirmar que falha pela ausência da listagem, não por infraestrutura.
- [x] Implementar DTO/cursor versionado e leitura paginada nos dois adapters, mantendo queries ativas antigas compatíveis, mas excluindo arquivadas. Reutilizar campos de Record; não mudar o cursor legado.
- [x] Registrar a nova leitura no serviço e contratos, sem chamar provider. Incluir `archivedAt`/`deletedAt` nos tipos frontend de acordo com a representação existente.
- [x] Reexecutar testes com SQLite e PostgreSQL isolado; confirmar as mesmas páginas e resultados. Inspecionar o plano de consulta com dataset de teste antes de decidir sobre índices novos.
- [x] Commit consolidado (conforme relatório): `feat(chat): add archived conversation listing contracts`.

## Task 2: Ciclo de vida transacional e proteção dos produtores

**Interfaces:** `lifecycle::apply(records: &mut Records, conversation_id: Uuid, action: ConversationLifecycleAction) -> Result<Value>` recebe registros da UnitOfWork após validação de versão; guardas compartilhadas `ensure_conversation_writable(records: &Records, conversation_id: Uuid) -> Result<()>` e `ensure_conversation_visible(records: &Records, conversation_id: Uuid) -> Result<()>`. Integração em `writes.rs` preserva o replay transacional existente.

- [x] Criar testes nomeados `archive_restore_preserves_identity`, `delete_requires_archive`, `busy_or_uncertain_blocks_lifecycle`, `canonical_conversation_is_protected`, `stale_version_rolls_back`, `duplicate_key_replays_original`, `same_state_is_noop`, `send_archive_race_is_serial` e `legacy_replay_survives_delete`. Asserir versões, timestamps, estados e ausência de chamadas ao provider.
- [x] Rodar os testes e confirmar falhas funcionais esperadas.
- [x] Implementar archive/restore/delete em `lifecycle.rs`. Apenas delete seta `deleted_at`; conservar registros filhos, replays e arquivos. Capturar a resposta antes de tornar o registro invisível por `Records::get`.
- [x] Integrar guardas a envio de texto, persistência de voz, edição de metadados, recuperação de arquivos, dispatcher e reconciliação. Conferir estado de pedidos e aprovações na mesma transação da mudança.
- [x] Implementar `ConversationActivity` compartilhado por AppState, com guard por UUID e reserva de voz. Sob o guard, validar/preparar a conversa na UnitOfWork e reservar antes do I/O externo. Archive/delete tomam o mesmo guard antes da UnitOfWork; nunca manter transação durante chamada ao provider. Liberar reserva só após falha de início comprovadamente sem sessão ou encerramento confirmado e flush final; resultado incerto permanece reservado. Não alterar expiração de cache de gravações para liberar trabalho ativo.
- [x] Adicionar testes `voice_start_archive_race_is_serial`, `voice_in_other_client_blocks_archive`, `voice_final_flush_precedes_release`, `uncertain_voice_close_keeps_reservation` e `old_voice_session_cannot_write_after_restart`, usando provider falso. Asserir que chamada MCP também observa a reserva e que falha conhecida de início não deixa bloqueio permanente.
- [x] Testar explicitamente conversas de outra instalação e geração antiga: organizar/restaurar permitido, executar continua sujeito às restrições anteriores. Rejeitar mutações de conteúdo de arquivadas e evitar conversas canônicas alternativas criadas implicitamente.
- [ ] Rodar a suíte focada nos dois drivers. Commit: `feat(chat): enforce transactional conversation lifecycle`.

## Task 3: HTTP/MCP, visibilidade dos filhos e idempotência

**Interfaces:** endpoints e nomes MCP são os da tabela da spec. Archive/restore devolvem Conversation; delete devolve `{id,deletedAt,version}`; mutações usam actor metadata, versão esperada e idempotência do transporte atual. Erros novos de estado usam HTTP 409; versão segue 428/412 e recurso excluído 404.

- [x] Criar testes HTTP/MCP parametrizados com as mesmas fixtures: archive, restore, delete, permissões de origem, versão ausente/desatualizada, payload divergente com chave repetida e retry após timeout sem duplicação.
- [x] Em `managed_conversation_visibility.rs`, testar IDs antigos de pedidos, mensagens, imagens, downloads, previews, aprovações e eventos. Arquivadas permitem leitura, excluídas retornam 404; SSE aberto encerra após exclusão. Listas não expõem filhos excluídos. Testar voz e recuperação de arquivos recusadas em arquivadas.
- [x] Implementar adapters finos para os comandos compartilhados e garantir hidratação direcionada do pai nas leituras dos dois repositórios. Não colocar regra de domínio nas rotas.
- [x] Registrar `conversations.archive` na descoberta existente; atualizar OpenAPI/MCP e testes de contratos. Verificar a capability com backend configurado e sem provider: organizar conversas não depende de inferência.
- [x] Rodar `cargo run --locked --features mcp --example mcp_catalog` e revisar apenas o diff esperado de `docs/mcp-catalog.json`; rodar `node docs/proposals/validate-managed-agents.mjs` e os testes de contratos existentes.
- [ ] Rodar integração nos dois drivers. Commit: `feat(api): expose conversation archive and deletion over HTTP and MCP`.

## Task 4: Menus, configurações e comportamento de frontend

**Interfaces frontend:** adicionar a `ManagedAgentApi` `archiveConversation(id, version, idempotencyKey)`, `restoreConversation(id, version, idempotencyKey)`, `deleteConversation(id, version, idempotencyKey)` e `archivedConversations({limit,cursor})`, com Promise dos tipos da tarefa 3. `ArchivedConversationsSettings` compõe as configurações globais; `ConversationLifecycleActions` recebe conversa, API e callbacks de sucesso.

- [x] Criar testes de API para métodos, endpoints, headers/envelopes, versões e chaves; confirmar falhas antes da implementação.
- [x] Criar testes de componentes: arquivar selecionada limpa seleção após sucesso; erro mantém item; rascunho exige confirmação; Desfazer restaura; arquivadas são somente leitura; excluir exige confirmação; página seguinte não repete itens; vazio/erro/carregamento; capability ausente não oferece ação.
- [x] Testar operação pendente seguida de timeout/remount: guardar `{baseUrl, action, id, version, idempotencyKey, payload}` no mecanismo local de operações pendentes, reutilizar identidade no retry e limpar só em resultado conhecido. Mudança de endpoint não pode enviar a mutação para outra instalação.
- [x] Implementar API e hook de mutação, invalidando caches de sessões, conversas por agente, detalhe, histórico/pedidos e arquivadas após sucesso. Nunca reinserir uma conversa excluída por resposta velha/replay; refazer a leitura autoritativa após mutações repetidas.
- [x] Implementar menus na sidebar, chat e histórico de agentes; compor seção nas configurações sem acoplar à habilitação de transfer. Abrir histórico arquivado em modo somente leitura explícito.
- [x] Implementar captura de voz ativa como feedback local de arquivar/excluir, apoiado na reserva backend da tarefa 2. Não descartar áudio ou rascunho silenciosamente.
- [x] Traduzir rótulos e confirmação em PT/EN; testar teclado, foco após fechar dialogs, nomes acessíveis e viewport estreita com conversas de contextos ausentes/arquivados.
- [x] Em `frontend/`, rodar `npm test -- src/features/archived-conversations-settings.test.tsx src/features/conversation-lifecycle-actions.test.tsx src/features/conversation-lifecycle-mutations.test.ts src/features/sessions-sidebar.test.tsx src/features/managed-agent-chat.test.tsx`, `npm run typecheck` e `npm run audit:i18n`.
- [x] Commit consolidado (conforme relatório): `feat(ui): manage archived conversations from app settings`.

## Task 5: Transferência, regressão e entrega

**Interfaces:** snapshots preservam campos e replays existentes; nenhum formato novo de backup é exigido por esta proposta.

- [x] Adicionar fixtures ativa/arquivada/excluída com filhos e replay a `tests/transfer_roundtrip.rs`. Verificar SQLite→SQLite, SQLite→PostgreSQL, PostgreSQL→SQLite e PostgreSQL→PostgreSQL em destinos vazios isolados; a excluída continua invisível e a arquivada pode ser restaurada sem mudar thread/IDs.
- [x] Rodar `cargo build --locked --features mcp` e `cargo test --locked --features mcp` com `OTEL_ENABLED=false`, primeiro SQLite e depois PostgreSQL >=18 isolado; testes específicos de PostgreSQL ainda precisam do URL mesmo na execução SQLite. Registrar falhas de infraestrutura separadamente de regressões.
- [x] Rodar `npm test` e `npm run build` no frontend. Não regenerar contratos não relacionados.
- [ ] Validar em instância isolada: criar uma conversa fixture sem inferência, arquivar, reiniciar essa instância, consultar/restaurar, arquivar/excluir, verificar links antigos e confirmar que nenhum provider foi chamado e nenhum arquivo foi removido. Validar desktop e largura mobile sem reiniciar o app ativo do usuário.
- [x] Atualizar README com funcionamento e limites de retenção; adicionar em `CHANGELOG.md`/Unreleased, em inglês: “Archive conversations and manage archived conversations from app settings, including restoration and removal from Bee Team.”
- [ ] Revisar `git diff --check`, catálogo/schema, limites de arquivos, SQL parametrizado e separação de camadas. Commit: `test(chat): verify archived conversation retention and transfer`.
- [x] Preparar PR com resumo, evidências dos dois drivers, testes frontend e limites de exclusão; não publicar release nem alterar banco do usuário.

## Revisão do plano

Cobertura: listagem/estado na tarefa 1; regras e concorrência na 2; protocolos e acesso aos filhos na 3; experiência completa na 4; transferência/documentação na 5. Os cinco riscos de Review Focus têm testes atribuídos acima. Antes de executar, revisar a spec com o usuário, sobretudo exclusão lógica local e proteção do histórico canônico de tarefas.
