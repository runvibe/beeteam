# Criação manual de times, agentes, boards, tarefas e notas — plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Implementação autorizada e realizada posteriormente neste mesmo trabalho.

## Estado da execução

As funcionalidades deste plano foram implementadas. O [relatório de implementação e verificação](../../reports/2026-11-30-note-cards-and-manual-creation.md) registra as decisões finais, os testes executados e os limites de validação. As listas abaixo preservam o roteiro original; não são uma afirmação de execução manual de cada procedimento proposto.

**Goal:** Permitir que uma pessoa crie os cinco tipos de recurso diretamente na interface, com formulários claros, sem precisar pedir a um agente ou iniciar um chat.

**Architecture:** Páginas de criação por entidade, cliente HTTP tipado e controlador compartilhado de rascunhos/idempotência. Reutilizar APIs e regras existentes; acrescentar um contexto explícito de confirmação humana apenas onde os contratos atuais exigem referência de conversa. Notas reutilizam seu plano específico de domínio/editor/salvamento.

**Tech Stack:** React, TypeScript, TanStack Query, componentes existentes, Rust/Axum/SQLx, SQLite/PostgreSQL >=18, HTTP/MCP e ponte Tauri de rascunhos locais.

**Spec:** Requisitos e decisões nas seções “Comportamento” e “Contratos” deste documento. Para notas: [spec](../specs/2026-11-30-note-cards-design.md) e [plano](2026-11-30-note-cards.md). Ler os três antes de implementar a integração de notas.

## Estado atual verificado

- `docs/ra-openapi.yaml` e `docs/kanban-openapi.yaml` já definem `createAgent`, `createTeam`, `createBoard` e `createTask`, servidos em `/api/v2` e pelo alias `/api/v1`.
- `frontend/src/api/types.ts` não oferece métodos de criação desses quatro recursos; `createStatus` e operações de chat não substituem isso. Não foram encontrados formulários de criação dessas entidades nas features atuais.
- Criar agente só requer nome. Time requer nome, líder e coordinationContext; pode ter zero workers. Board requer nome e time gestor. Tarefa requer título, autor/dono agente, executor, escopo de projetos e coordinationContext.
- Hoje coordinationContext manual exige conversationRef e approvalRef. Não usar strings fictícias para simular uma conversa na criação humana.
- `Task.authorAgentId` é obrigatório, imutável e separado do ator que envia a requisição. Este plano conserva esse modelo; a pessoa escolhe explicitamente o agente autor/dono, e o evento de criação registra ator humano. Não selecionar silenciosamente o líder nem afirmar que o agente escreveu o texto.
- Escopo de tarefa exige 1–100 projetos reais; não aceitar array vazio nem usar cwd inventado. Esta entrega não altera tarefa para um modelo sem agente ou sem projeto.
- Notas ainda são planejadas, não implementadas. A entrega de agentes/times/boards/tarefas manuais não precisa esperar todo o editor de notas, mas “Nova nota” só funciona com `boards.notes` e o fluxo de notas concluído.

## Comportamento proposto

### Entradas, páginas e navegação

- Ação global “Criar” na navegação, com menu de cinco tipos; usar popover acessível, não modal de formulário.
- Ações contextuais: “Novo agente” na lista de agentes; “Novo time” na lista de times; “Novo board” na lista de boards e no time; “Nova tarefa” e “Nova nota” dentro do board e nos estados vazios.
- Rotas próprias `/app/create/agents`, `/app/create/teams`, `/app/create/boards`, `/app/create/tasks`, `/app/create/notes`. Namespace separado evita colisão com slugs válidos como `new` ou `create` em `/agents/{slug}`.
- `boardId`, `teamId`, `statusId` e `from` na query podem sugerir contexto, mas devem ser resolvidos/validados antes de preencher. Não confiar em parâmetros como permissão ou dados atuais. Usar UUIDv7 nas mutações.
- Cabeçalho mostra destino e ação “Voltar”; após sucesso abrir o recurso canônico com slug retornado para agentes/times/tarefas, UUID para board/nota, e invalidar listas relacionadas. Voltar retorna à lista/contexto com filtros preservados.
- A página de tarefa permite escolher board quando aberta globalmente. Nota aberta globalmente primeiro seleciona board; depois navega por replace para `/app/boards/<boardId>/notes/new`, usando o fluxo definido no plano de notas, sem editor/autosave duplicados.
- Formulários começam pelos campos essenciais; detalhes opcionais ficam em seções expansíveis. Sem wizard obrigatório, campos de protocolo ou instalação de skills para o usuário.
- “Criar” é uma ação explícita para agente/time/board/tarefa, com resumo visível das escolhas e confirmação pelo próprio clique. Não adicionar uma segunda confirmação modal. Nota usa a criação/autosave já definida no seu plano, com indicação visível de persistência.
- Nenhuma criação inicia execução, abre sessão gerenciada, envia mensagem, altera provider, cria recursos adicionais ou habilita autonomia automática implicitamente.

### Campos por entidade

| Entidade | Campos iniciais | Detalhes/opções |
|---|---|---|
| Agente | Nome | Função, estilo, instruções, regras, limites, contexto e URL de imagem conforme contrato. Listas como itens, não JSON. Cadastro não associa sessão. |
| Time | Nome e líder escolhido | Propósito, contexto, workers e ícones do catálogo fechado. Líder não pode ser worker do mesmo time. Zero workers permitido. |
| Board | Nome e time gestor | Descrição e colunas editáveis; autonomia manual nesta criação. Exibir as colunas que serão enviadas, com ao menos uma não-final e nomes únicos (coluna final é opcional). |
| Tarefa | Título, board, agente autor/dono, executor e escopo | Coluna inicial não-final, descrição curta e especificação Markdown em campos separados. Projetos com key/nome/rootPath reais. Nova tarefa raiz com preferência individual manual, respeitando autonomia efetiva do board; subtarefas e escolha individual de autonomia automatic ficam fora desta primeira entrega manual. |
| Nota | Board/coluna, título e conteúdo | Editor visual/Markdown e autosave do plano de notas. Não pedir agente, executor, workScope ou coordinationContext. |

Nome/título dos quatro recursos existentes: 1–200 caracteres conforme schemas atuais. Campos textuais de descrição/instruções: até 65536 bytes UTF-8 onde o contrato assim define. Board: 1–50 colunas no schema, e a regra de domínio exige ao menos uma não-final, sem obrigar uma coluna final; o formulário só oferece conjuntos válidos. Nota mantém os limites próprios do plano de notas (título 256; corpo 262144 bytes), sem mudar limites de Task.

Colunas padrão propostas ao criar board: Backlog, A fazer, Em andamento, Em revisão, Concluída (somente última final), com equivalentes EN. Enviar explicitamente o conjunto mostrado, para a UI não divergir de defaults do servidor. Reordenar antes de criar altera apenas o draft.

Seletores consultam todos os resultados por busca/paginação, não somente os primeiros 100. Mostrar recursos ativos elegíveis, UUID como identidade e nome/slug como rótulos. Time: líder não pode já liderar outro time; worker não pode já trabalhar em outro time. Um agente pode liderar um time e trabalhar em outro, conforme regra atual; não criar restrição adicional. O servidor revalida corridas antes de gravar.

### Dependências e instalação vazia

Fluxo natural: agente → time → board → tarefa/nota. Não exigir que o usuário conheça essa ordem.

Se faltar agente no formulário de time/tarefa, oferecer “Criar agente”; se faltar time no board, oferecer “Criar time”; se faltar board na tarefa/nota, oferecer “Criar board”. Abrir página de criação relacionada, manter o draft pai e retornar preenchendo somente o campo que originou a ação. Cancelar volta sem substituir seleções existentes.

Recursos criados por esse caminho são criações explícitas independentes. Cancelar o formulário pai não apaga agente/time/board já criado. Exibir esse comportamento e não executar rollback de recursos confirmados. Não usar placeholders persistidos, duplicar seeds ou selecionar silenciosamente o time HQ.

### Rascunhos, erros e envio incerto

- Estado por `draftId` UUIDv7, tipo, escopo de API/instalação e referência segura ao draft pai. URL não contém corpo, instruções, roots ou dados sensíveis.
- Estados: editando, validando, enviando, resultado incerto, erro definitivo e concluído. Clique duplo não envia duas criações. Campos/submit ficam bloqueados para o payload em voo, mantendo os dados legíveis.
- Antes de enviar, persistir `{operation,params,body,actor,idempotencyKey}` imutável; para retries do mesmo envio, usar exatamente esse envelope. Key UUIDv7 não é recriada no rerender/remount/reload.
- Em resultado incerto, oferecer “Verificar criação” que repete a operação idempotente. Não refazer como novo pedido, limpar rascunho ou iniciar outra criação igual automaticamente. Erro definitivo permite corrigir campos e gerar nova chave para novo payload.
- Persistência compartilhável com a infraestrutura do plano de notas: IndexedDB na web; store nativo independente da origem no desktop, com namespace/allowlist de tipos de rascunho. A porta efêmera do desktop impede prometer recuperação após restart usando apenas sessionStorage/IndexedDB.
- A fundação de drafts pode ser implementada antes do editor de notas; notes recebe adaptador que delega à mesma base. Não expor arquivos arbitrários nem permitir ler drafts de outra instalação/tipo. Usar identidade persistente `beeteam_installation` e perfil local, conforme spec de notas.
- Se a persistência local falhar, manter memória, indicar a limitação e não anunciar recovery garantido. Não enviar mutação até conseguir persistir seu envelope; erro visível e retry preservam o formulário.
- Sair com draft sujo oferece manter ou descartar inline. Descarte remove somente dados não enviados; envelope incerto continua reconciliável. Navegação externa usa beforeunload como complemento, nunca como mecanismo de salvar no servidor.
- Erro de validação aponta o campo e preserva os demais. Erros 409/412 por seleção que ficou inválida recarregam opções, sem refazer escolha automaticamente. Falha de carregar seletores tem retry e não se apresenta como “nenhum recurso”.

## Contratos e confirmação humana

Proposta para evitar referências de chat fictícias, sem criar uma API paralela:

- Nos **schemas de entrada de createTeam/createTask**, aceitar a união do contexto legado com `DirectHumanCreationContext = {mode:"manual"|"automatic", source:"direct-human", confirmationId: UUIDv7}` (time aceita somente manual; tarefa exige o modo efetivo calculado pelo serviço). Não ampliar o schema compartilhado de outras mutações indiscriminadamente; definir união específica `CreationCoordinationContext`.
- confirmationId é gerado no clique “Criar”, persiste com o envelope e é independente de IDs de conversa/aprovação. Não é autenticação, credencial ou aprovação externa; representa declaração humana de criação.
- Serviço aceita esse ramo somente nas duas operações, com `actor.kind="human"` e ausência de actorId conforme contrato existente. Agente declarado usando ramo humano falha antes de qualquer escrita. Cliente não pode contornar boundary local/origin existente.
- Manter branches legados de contextos sem alteração para HTTP/MCP e replays. Não aceitar ausência de contexto para agente nem relaxar regras de execução/approvals de outras operações.
- Criação manual não é sinônimo de autonomia efetiva manual. Tarefa é criada com preferência `autonomyMode:"manual"`; em board manual/standard seu modo efetivo é manual, em board automatic continua automatic, conforme `hierarchy::effective_mode`. Mostrar essa herança antes de enviar e usar o modo efetivo no contexto direto, sem mudar o board. O serviço revalida corrida com mudança de autonomia e retorna conflito de modo, preservando draft para nova confirmação. Criar não dispara execução em nenhum desses casos. Nova tarefa raiz, sem parentId, `currentSummary` inicial vazio e sem resumo de execução. Preservar autor/dono e executor explícitos. Nunca sintetizar resumo em nome do usuário.
- Registrar o ramo novo no evento task.created com ator humano. Para time, persistir evidência aditiva `creationContext` somente leitura (contexto direto, ator e receivedAt do servidor) no Record e schema Team; legado retorna null/ausência, sem inventar histórico. O campo não é aceito de volta em updateTeam. Preservar em snapshots, sem reescrever replays antigos.
- Agente e board usam suas operações existentes com ator humano e idempotência; não precisam do novo ramo.
- Capability `creation.direct-human` indica suporte aos dois novos contextos. Sem ela, criação de time/tarefa manual mostra indisponibilidade e orientação de atualizar conexão; não inventa refs nem envia payload incompatível. Agentes/boards continuam usando contratos atuais. `boards.notes` controla nota separadamente.
- O endpoint de orientação de criação permanece informativo: atualizar suas regras para distinguir pessoa e agente, sem transformá-lo em pré-requisito de rede para renderizar cada formulário.

## Global Constraints

- Sem modais de formulário; páginas dedicadas e componentes existentes, mantendo claro/escuro, PT/EN, teclado e mobile.
- Criar é cadastrar; não iniciar inferência, sessão, execução ou envio de mensagem.
- Reutilizar contratos atuais e branches legados; ator declarado não é autenticação. Não introduzir restrição de edição pelo líder.
- UUIDv7 em IDs internos/idempotência; slugs de agente/time/tarefa são gerados pelo servidor e imutáveis.
- Tarefas manuais continuam exigindo autor/dono agente, executor e 1–100 projetos reais; não criar identidade humana fictícia como agente.
- route → dto → service → repository; serviços sem HTTP/SQL; arquivos fonte abaixo de 1000 linhas.
- Não duplicar código de notes/editor/autosave nem redefinir limites do plano de notas.
- Ambos os drivers e HTTP/MCP preservam atomicidade/idempotência; nunca testar em banco do usuário ou reiniciar app ativo para validar packaging.

## Review Focus

- Dependência ausente ou arquivada durante preenchimento: preservar draft e permitir retorno sem criação implícita (tarefas 3–5).
- Timeout, double click, reload e reinício desktop com porta nova: uma única criação e mesmo envelope (tarefas 1–2).
- Contexto humano falsamente usado por agente, ou aplicado a outra operação: rejeição sem afrouxar contratos antigos (tarefa 1).
- URLs de criação colidindo com slugs reais e from externo: rotas independentes e retorno seguro (tarefa 3).
- Nome duplicado, acentos, limites UTF-8 e seleção fora da primeira página: validação correta sem perder conteúdo (tarefas 4–6).

## Tarefa 1 — Suporte contratual à criação humana direta

**Arquivos:** `docs/{ra,kanban}-openapi.yaml`, cópias em `frontend/contracts/`, `src/dto/{contracts,mcp}.rs`; criar `src/dto/manual_creation.rs`, `src/services/backend/manual_creation.rs`; integrar `src/services/backend/{mod,ra,kanban}.rs`, `src/services/creation_guidance.rs` e proprietário de capabilities em `src/services/`; criar `tests/manual_creation.rs`.

**Interfaces:** `CreationCoordinationContext` e `DirectHumanCreationContext` acima. Helper `validate_direct_creation(command: &Command) -> Result<Option<DirectHumanCreation>>` isolado em DTO/serviço conforme responsabilidade; nenhum acesso SQL nele. Serviço resolve ator, operação e timestamp para evidência persistida.

- [ ] Escrever testes HTTP/MCP de createTeam/createTask humanos sem conversationRef/approvalRef, validação de UUIDv7, agente rejeitado, outras operações rejeitadas, legacy context preservado e replay exato após versão do contrato.
- [ ] Testar time/roles inválidos, tarefa sem autor/executor/projetos e tentativa de coluna final; nenhum write parcial. Verificar que criar não chama provider.
- [ ] Rodar `cargo test --locked --features mcp -j 1 --test manual_creation`; confirmar falhas antes de alterar contratos/serviço.
- [ ] Implementar unions específicas, validação compartilhada e evidência de criação; adaptar orientações para pessoa/agente sem instruções contraditórias. Publicar capability quando operações estiverem completas.
- [ ] Gerar tipos via `npm --prefix frontend run generate:types` e catálogo via `cargo run --locked --features mcp --example mcp_catalog`. Testar roundtrip da evidência e replays, em SQLite e PostgreSQL isolados; build; commit `feat(creation): support explicit human creation context`.

## Tarefa 2 — Cliente tipado e controlador de criação recuperável

**Arquivos:** criar `frontend/src/api/manual-creation.ts`, `frontend/src/features/create/{creation-controller,creation-draft-store}.ts` e testes; integrar `frontend/src/api/{types,http,mock}.ts`. Para base nativa compartilhada: `src/dto/local_drafts.rs`, `src/services/local_drafts.rs`, `src/repositories/local_drafts.rs`, `desktop/src/local_drafts.rs`, registro IPC em `desktop/src/main.rs`; adaptar fachada de notes quando existir, sem duplicar backend de drafts.

**Interfaces:** `createAgent(body:CreateAgent,key:string):Promise<Agent>`; `createTeam(body:CreateTeam,key:string):Promise<Team>`; `createBoard(body:CreateBoard,key:string):Promise<BoardCreated>`; `createTask(boardId:string,body:CreateTask,key:string):Promise<Task>`. Usar transport humano existente e mocks equivalentes. `CreationController.submit/retry/discard/subscribe` recebe transporte/store injetados e opera sobre envelope imutável.

- [ ] Testar paths/headers/body de cada método, chave preservada, erro tipado, refresh de capability e nenhuma mutation retry automática fora do controlador.
- [ ] Testar double click, resposta perdida seguida de replay, reload, draft pai/filho, erro definitivo seguido de edição e sucesso tardio sem roubar a navegação do usuário.
- [ ] Testar storage negado bloqueando envio, gravação interrompida preservando draft anterior, namespace de outra instalação rejeitado e nova porta desktop recuperando envelope.
- [ ] Implementar cliente e store tipado com allowlist agent/team/board/task/note. IPC somente janela principal/origem local atual do app, sem paths fornecidos pelo cliente; persistir antes de enviar. Reusar identidade de instalação sem habilitar transferência administrativa.
- [ ] Rodar testes Vitest dos módulos novos e testes nativos de IPC/store; commit `feat(creation): add typed creation client and recoverable submissions`.

## Tarefa 3 — Área de criação e navegação contextual

**Arquivos:** criar `frontend/src/features/create/{create-page,create-menu,creation-layout}.tsx`, `create.css`, testes; modificar `frontend/src/components/navigation-rail.tsx`, `frontend/src/{App.tsx,state/ui.ts,routing/location.ts,routing/entity-route.tsx}`, `src/routes/frontend.rs`, `tests/embedded_frontend.rs`; catálogos `creation.en.json`/`creation.pt.json` e registro i18n.

**Interfaces:** `CreationKind = "agents"|"teams"|"boards"|"tasks"|"notes"`; resolver rota de criação antes de resolver entidade por slug. Contexto validado `{boardId?,teamId?,statusId?,returnTo?,parentDraftId?,targetField?}`; returnTo somente rota interna conhecida. targetField usa allowlist por formulário, não caminho arbitrário no objeto.

- [ ] Testar acesso direto, voltar/avançar, slug real `new` preservado, from externo rejeitado, troca de tipo e deep links no executável embedded.
- [ ] Implementar menu global, shell de página, atalhos nas listagens e estados vazios, contexto e retorno seguro. Não montar resolução de agente/time/tarefa para `/create/*`.
- [ ] Implementar handoff de dependência por draftId: criar filho não apaga pai; retorno preenche somente campo de origem; cancelar não cria nem altera seleção. Revalidar relação selecionada antes de enviar.
- [ ] Testar carregamento/erro/empty distintos nos seletores, foco no título, labels e navegação por teclado; commit `feat(creation): add dedicated creation pages and contextual entry points`.

## Tarefa 4 — Formulários de agentes e times

**Arquivos:** criar `frontend/src/features/create/{agent-form,team-form,agent-picker}.tsx` e testes; modificar `frontend/src/features/{agents,teams}.tsx`; reutilizar seletores/ícones e campos existentes, extraindo helpers coesos quando necessário.

**Interfaces:** forms produzem CreateAgent/CreateTeam tipados; team form gera contexto direto somente ao enviar pelo controlador. Picker usa UUIDs, busca paginada e indicação de elegibilidade.

- [ ] Testar nome mínimo/máximo, Markdown/instruções preservados, listas de regras/limites, imagem válida/inválida; confirmar que cadastro de agente não chama criação de sessão.
- [ ] Testar time com zero workers, líder=worker rejeitado, líder/worker já ocupados em outro time, e caso permitido de líder num time/worker em outro. Revalidar seleção arquivada entre load e submit.
- [ ] Implementar campos essenciais/opcionais, busca sem duplicação e criação relacionada de agente, com ícones somente do catálogo fechado. Não auto-preencher HQ nem clonar agente por nome parecido.
- [ ] Validar que nomes iguais não significam retry: mostrar possíveis existentes sem bloquear nomes permitidos; idempotência usa envelope, não comparação de nomes.
- [ ] Rodar testes dos formulários/controlador e smoke via APIs reais isoladas; commit `feat(creation): add manual agent and team forms`.

## Tarefa 5 — Formulários de boards e tarefas

**Arquivos:** criar `frontend/src/features/create/{board-form,task-form,project-scope-fields,status-draft-list}.tsx` e testes; modificar `frontend/src/features/boards.tsx` e pontos de entrada em teams/tasks; extrair em módulos se exceder 1000 linhas.

**Interfaces:** Board form produz CreateBoard com statuses mostrados e autonomia manual; Task form produz CreateTask raiz, contexto direto com modo efetivo do board, authorAgentId/executorAgentId explícitos, statusId não-final, workScope com projetos reais. Não reutilizar campos de resumo como descrição/especificação.

- [ ] Testar board sem time, criação de time e retorno, colunas duplicadas, somente finais rejeitado, somente não-finais permitido e 50/51 itens; igualdade entre colunas vistas/enviadas/persistidas.
- [ ] Testar tarefa em board selecionado/global, agente autor distinto do executor, executor fora do time gestor permitido, escopo obrigatório com 1–100 projetos, roots inválidos e colisão de keys. Não descobrir/clonar repositórios nem executar comandos ao cadastrar.
- [ ] Testar board automatic recebendo tarefa com preferência manual e contexto efetivo automatic, sem iniciar provider; board manual/standard usa contexto manual; status final/arquivado rejeitado; observação de seleção inválida mantém os demais campos.
- [ ] Implementar formulários e mensagens que expliquem dependências. Se a tarefa não tiver escopo/agent disponível, oferecer criá-lo/preenchê-lo; não gerar placeholders ou enfraquecer o backend.
- [ ] Rodar testes e fluxo numa instalação isolada sem entidades customizadas: agente → time → board → tarefa; commit `feat(creation): add manual board and task forms`.

## Tarefa 6 — Entrada manual de notas sem duplicação

**Dependências:** domínio/API/capability/editor/controlador do [plano de notas](2026-11-30-note-cards.md). As tarefas 1–5 deste plano podem ser entregues antes; não simular sucesso de nota com registro local.

**Arquivos:** integrar `frontend/src/features/create/create-page.tsx`, `frontend/src/features/boards.tsx`, `frontend/src/features/notes/note-page.tsx` e testes.

- [ ] Testar ausência de capability e falha de descoberta com mensagens distintas, seleção de board global e entrada já contextualizada pelo board/coluna.
- [ ] Delegar para a rota de nota nova existente, preservando from/board/status/draftId. Não criar segundo formulário ou POST concorrente ao autosave do editor.
- [ ] Testar criação apenas quando houver conteúdo, erro/retry usando o controlador de notas, retorno ao board e nenhuma exigência de agente/projeto/contexto de aprovação.
- [ ] Testar “Criar board” durante preparação de nota e retorno sem perder conteúdo. Rodar testes de nota e de entradas; commit `feat(creation): integrate manual note entry points`.

## Tarefa 7 — Verificação integrada, documentação e entrega

**Arquivos:** testes e2e em harness de navegador disponível, `README.md`, `CHANGELOG.md` (Unreleased em inglês), `docs/mcp-catalog.json` e relatório `docs/reports/YYYY-MM-DD-manual-creation.md`.

- [ ] Testar fluxo completo manual dos cinco tipos, em base isolada, sem chat/provider ativo; verificar IDs/relationships no backend e persistência após reload/restart.
- [ ] Testar double click/timeout/remount, perda de conexão, erro de validação, dependência criada e formulário pai cancelado, recursos arquivados concorrentemente e backend antigo.
- [ ] Testar PT/EN, 390px/desktop, temas, foco/teclado, retorno de páginas e nenhum modal de criação; não colocar campos de protocolo no fluxo do usuário.
- [ ] Executar `cargo build --locked --features mcp -j 1` e `cargo test --locked --features mcp -j 1 --no-fail-fast -- --test-threads=2`, com SQLite e PostgreSQL >=18 isolados, e regressões HTTP/MCP/replays/transferência das evidências.
- [ ] Executar `npm --prefix frontend run test -- --maxWorkers=4`, `npm --prefix frontend run build`, `npm --prefix frontend run audit:i18n`; com build embedded válido, executar `cargo test --locked --features mcp,embedded-ui -j 1 --test embedded_frontend`.
- [ ] Atualizar README/changelog/relatório com capacidades realmente entregues; não anunciar notas enquanto sua dependência não estiver pronta. Conferir contratos gerados, `git diff --check` e arquivos fonte abaixo de 1000 linhas; commit `docs(creation): document manual creation and validation`.

## Critérios de conclusão

1. Pessoa cria agente/time/board/tarefa pelos formulários e nota pelo editor, sem conversar com IA.
2. Caminho de dependências funciona numa instalação sem recursos customizados e não apaga recursos confirmados ao cancelar o pai.
3. Dados reais e validação atual preservados, sem autor/projeto/approvalRef fictícios.
4. Retry não duplica recurso; drafts/envelopes sobrevivem ao cenário de recuperação anunciado.
5. Contratos legados e MCP continuam válidos; origem humana registrada como metadata, nunca como autenticação.
6. Criação não executa trabalho. Interface sem modais de formulário e funcional no desktop/mobile.

Todas as tarefas permanecem pendentes. As propostas de confirmação humana direta e apresentação dos formulários pertencem a este plano; não são mudanças já aplicadas ao contrato.
