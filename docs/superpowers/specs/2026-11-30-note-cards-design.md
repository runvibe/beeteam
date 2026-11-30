# Cards de nota — especificação

Data: 2026-11-30
Status: proposta pronta para implementação; este documento não afirma que a funcionalidade existe.
Pedido: acrescentar notas aos boards, com editor visual moderno, acesso ao código Markdown e comportamentos inteligentes de edição, **sem IA**. O usuário solicitou spec e plano, não implementação nesta etapa.

## 1. Objetivo e decisões

Uma nota é um documento do board. Pode guardar texto livre, ideias, referências, procedimentos, listas e código. Abre em uma página própria, sem modal, e já aparece formatada e editável. Não possui executor, progresso, resumo de trabalho, autonomia, subtarefas ou execução de provider.

Confirmado pelo usuário: segundo tipo de card, conteúdo persistido, modo visual e modo Markdown, edição inteligente sem IA. As escolhas restantes abaixo são propostas técnicas/produto, não decisões atribuídas ao usuário.

### Alternativas consideradas

1. **Nota independente + Markdown canônico + Milkdown/ProseMirror (proposta adotada).** Combina persistência portátil com edição visual orientada a Markdown. Exige adaptador, testes de conversão e tratamento explícito de sintaxes não suportadas.
2. Nota independente + Tiptap + documento JSON canônico. Bom controle de blocos, mas acrescenta uma segunda representação persistida e conversões com Markdown. A extensão oficial Markdown consultada está em beta; não escolher apenas pela facilidade inicial da toolbar.
3. Campo Markdown com preview separado. Reaproveita mais componentes atuais, mas não atende à edição diretamente no conteúdo formatado.

A escolha de Milkdown é condicionada à prova de compatibilidade da tarefa 1 do plano. Não instalar bibliotecas ou construir um editor nesta etapa documental. Se a prova falhar, registrar o caso concreto e revisar a decisão; não improvisar um contenteditable próprio.

## 2. Comportamento no board

- Ação “Nova nota” abre `/app/boards/<boardId>/notes/new`, em página, com título e editor. A primeira coluna ativa é a padrão; o usuário pode escolher outra, inclusive uma coluna final.
- O rascunho vazio não cria registro no servidor. Primeiro conteúdo não vazio no título ou corpo dispara criação após o debounce. Corpo sem título usa “Sem título”/“Untitled”; retornar ambos os campos ao vazio depois de criar não apaga a nota.
- O card mostra símbolo de nota, título, trecho de texto simples com até 160 caracteres Unicode e última atualização. Nunca mostra percentual, executor ou controles de execução.
- Notas coexistem com tarefas nas colunas atuais. Nesta primeira versão, cada coluna apresenta notas primeiro, ordenadas por `(position, id)`, e depois tarefas na ordem atual. O filtro “Tipo: Todos / Tarefas / Notas” torna essa separação explícita. Não prometer ordenação livre intercalada entre tipos.
- O contador do board misto mostra total de cards e os subtotais de tarefas/notas; métricas de execução continuam contando somente tarefas.
- Pesquisa por título e filtro de atualização aplicam-se aos dois tipos. Executor e bloqueio aplicam-se apenas a tarefas: quando usados, o resultado exclui notas, com indicação textual. Não fabricar executor ou estado de bloqueio para notas.
- Movimento de nota usa ação “Mover para coluna” e reordenação dentro do grupo de notas; não exige resumo. A movimentação de tarefas mantém todas as regras atuais, inclusive a proibição de mudar status por simples moveTask.
- Nesta versão, não mover notas entre boards nem converter tarefa em nota. O board gestor/time não é copiado para a nota como ownership separado.
- Arquivar nota remove-a da visão ativa; filtro de notas arquivadas permite consultar e restaurar. Nota arquivada fica somente leitura: não editar nem mover; permite restaurar ou excluir, respeitando os bloqueios do board. Excluir exige confirmação inline e realiza exclusão lógica. Nunca interpretar apagar o texto como excluir o card.
- Board arquivado: notas consultáveis, porém sem criar/editar/mover/arquivar/restaurar/excluir até restaurar o board. Board excluído: novas leituras e mutações das notas retornam not_found. Arquivar o board não altera o archivedAt individual das notas.
- Coluna arquivada/excluída com notas ativas é bloqueada como recurso em uso. Notas arquivadas conservam referência histórica; para restaurar, exigir destino ativo do mesmo board se a coluna original não estiver ativa.

## 3. Página e editor

Rota persistida: `/app/notes/<UUIDv7>`. Identidade inicial por UUID, sem introduzir slugs de notas. Cabeçalho com voltar ao board, título editável, coluna, estado de salvamento e ações. Conteúdo ocupa a área principal; toolbar discreta, acessível por teclado e responsiva. Preservar sistema visual, temas e preferência do usuário por páginas sem modal.

Modos “Visual” (padrão) e “Markdown”. A troca altera a representação do mesmo buffer, não cria documentos independentes. Não reutilizar componentes com semântica de execução de tarefa. Carregar o editor de forma lazy, sem incluir seu custo no carregamento inicial do board.

### Edição inteligente, sem inferência

- Títulos H1–H6, parágrafos, negrito, itálico, tachado, links, listas ordenadas e não ordenadas, listas aninhadas, checklists, citações, separador e blocos de código com linguagem.
- Tabelas GFM: adicionar/remover linha e coluna, cabeçalho e alinhamento. Uma célula contém conteúdo inline, sem blocos aninhados ou células mescladas.
- Digitar `# `, `> `, `- `, `1. ` e `[ ] ` no contexto apropriado cria o bloco correspondente. Não converter texto dentro de blocos de código.
- `/` em início de parágrafo vazio abre menu pesquisável de blocos; setas/Enter escolhem, Escape fecha. Fora desse contexto, `/` é texto normal.
- Toolbar ao selecionar texto, com alternativa acessível persistente; atalhos Ctrl/Cmd+B, I, K, Z e Shift+Z. Não interceptar atalhos do sistema sem necessidade.
- Colagem: Markdown preserva estrutura reconhecida; HTML de clipboard é sanitizado e convertido para o subconjunto suportado. Remover scripts, estilos, handlers e elementos executáveis; preservar texto de estruturas descartadas. Mostrar aviso discreto quando a conversão simplificar conteúdo.
- Código Markdown tem realce, edição por teclado, indentação, números de linha e quebra de linha configurável. Proposta: CodeMirror 6 atrás do mesmo adaptador de documento.
- Suportar composição IME, acentos e emoji; autosave não interfere na seleção nem interrompe a composição.
- Imagens por URL HTTP(S), com texto alternativo; não baixar imagens no backend. Upload de imagens, arquivos locais, embeds, iframes, fórmulas, Mermaid renderizado e colaboração simultânea não entram nesta versão. Markdown desses elementos ainda pode ser armazenado como fonte.

### Fidelidade e HTML

Markdown UTF-8 é a única fonte persistida. HTML não é uma segunda fonte nem um programa executável. “Editor Markdown/HTML” significa edição visual estilizada e importação segura de conteúdo formatado, não edição de páginas HTML arbitrárias.

- Abrir, visualizar, trocar de modo e fechar sem editar não modifica os bytes persistidos nem incrementa versão.
- Após edição visual, normalização de sintaxe Markdown é aceitável somente se preservar a estrutura/conteúdo suportados. Exemplos: marcador de lista ou delimitador de ênfase podem mudar; texto, links, itens marcados, tabelas e código não podem desaparecer.
- Ao detectar conteúdo sem representação visual fiel — HTML arbitrário, comentário HTML, diretiva ou extensão desconhecida — manter o Markdown original intacto e oferecer preview seguro somente leitura com indicação para editar em Markdown. Não converter silenciosamente nem salvar apenas os blocos reconhecidos.
- HTML armazenado como fonte pode permanecer literal, mas jamais é executado. Links perigosos e HTML ativo são neutralizados em todos os caminhos: editor, preview e trecho do card. Markdown de código deve continuar literal.
- Undo/redo funciona dentro de cada modo. Troca de modo é um checkpoint de documento: preservar pelo menos o texto integral anterior à troca para desfazê-la; não prometer equivalência da seleção interna entre os dois editores.

## 4. Persistência e contratos propostos

Reutilizar `BackendService`, `Command`, `Outcome`, `ResourceStore`, `TransactionStore`, `Record` e UnitOfWork. Criar tabela `notes` com o envelope de records atual e campos/indexação próprios de board/status/position; migrações independentes SQLite/PostgreSQL. Não usar tasks com um campo tipo=nota e campos de execução fictícios.

`Note`: `id: UUIDv7`, `boardId: UUIDv7`, `statusId: UUIDv7`, `title: string`, `content: string`, `contentFormat: "markdown"`, `position: string` opaca do servidor, `createdBy: DeclaredActor`, `version: integer >=1`, `createdAt`, `updatedAt`, `archivedAt: timestamp|null`, `deletedAt: timestamp|null`.

Limites propostos: título de 1–256 caracteres Unicode após trim; corpo até **262144 bytes UTF-8**, inclusive vazio. Esse limite pertence a notas e não aumenta o limite de 65536 bytes das especificações de tarefas. Validar antes de enviar e no serviço, inclusive para MCP. Estouro mantém rascunho local e mostra erro, nunca trunca.

HTTP abaixo é relativo ao canônico `/api/v2`; o router existente publica o alias `/api/v1`, sem registrar as operações duas vezes. Acrescentar schemas/operações ao contrato Kanban, sem alterar os retornos legados de tasks/BoardView:

| Método/rota | operationId / MCP proposto | Regra |
|---|---|---|
| POST /boards/{boardId}/notes | createNote / create_note | title, content, statusId; idempotente |
| GET /boards/{boardId}/notes | listNotes / list_notes | archived, title, updatedFrom, statusId, offset, limit |
| GET /notes/{noteId} | getNote / get_note | Retorna Note e versão |
| PATCH /notes/{noteId} | updateNote / update_note | title/content; versão esperada obrigatória |
| POST /notes/{noteId}/move | moveNote / move_note | statusId, beforeNoteId nullable; mesma versão |
| POST /notes/{noteId}/archive | archiveNote / archive_note | archived boolean; restoreStatusId opcional para restauração |
| DELETE /notes/{noteId} | deleteNote / delete_note | Exclusão lógica com versão |
| GET /boards/{boardId}/cards | listBoardCards / list_board_cards | statusId obrigatório; kind=all/task/note; paginação mista |

Todas as mutações seguem o envelope/header de ator declarado, precondição e idempotência já usado no projeto; não inventar autenticação nem atribuir permissão ao time líder. Mesmo DTO e serviço para HTTP/MCP; chave UUIDv7 e payload imutáveis em repetição incerta. Atualização concorrente retorna 412 conforme convenção existente. Não dar fallback para edição local quando API não suporta notas.

`BoardCard = {kind:"task", task:Task} | {kind:"note", note:NoteSummary}`. `NoteSummary` omite content integral e acrescenta excerpt simples. `BoardCardsPage = {items, total, taskTotal, noteTotal, offset, limit, hasMore, nextOffset}`; total e subtotais referem-se aos mesmos filtros/snapshot. Padrão 20, máximo 100; ordenação por grupo (nota=0/tarefa=1), position, id. Paginação e UNION/filtros no banco, sem concatenar duas páginas na UI. Contagens e itens usam um snapshot de leitura; bodies completos de notas não são enviados na listagem de cards.

Capability nova `boards.notes`. Cliente novo sem capability usa endpoints antigos de tarefas e não oferece criar nota. Cliente antigo continua recebendo o contrato tasks-only atual. GET /boards/{id}/view não muda formato nem semântica nesta versão. No board novo, carregar statuses pelos contratos existentes e páginas de cards por coluna. Invalidation/change feed cobre alterações de notas e movimento entre colunas sem duplicar cards.

Reordenação serializada é independente da ordem de tarefas. beforeNoteId deve estar ativo, na coluna/board destino e não apontar para a própria nota. Sem beforeNoteId, anexar ao grupo de notas. Criar ao fim do grupo. Usar rank opaco e desempate por UUID; não reescrever posições/versionamento de tarefas por mover notas.

## 5. Salvamento, recuperação e concorrência

- Buffer único `{title, content}`. Debounce de **800 ms** após a última edição e após compositionend; Ctrl/Cmd+S força envio. Um request de mutação em voo por nota, com próxima revisão local coalescida.
- Estados explícitos: “Não salvo”, “Salvando…”, “Salvo”, “Sem conexão — rascunho neste dispositivo”, “Falha ao salvar” e “Conflito”. “Salvo” só quando a revisão atual foi confirmada pelo servidor; resposta antiga não marca texto novo como salvo.
- Guardar rascunho e envelope pendente por `NoteDraftStore`, com escopo da API/instalação e noteId ou draftId, versão base e revisão local. Na web usar IndexedDB; no desktop usar armazenamento nativo independente da origem, pois a porta loopback muda a cada reinício. Não depender de localStorage para corpos longos.
- Desktop: ponte Tauri limitada a load/save/remove de rascunhos e listagem paginada de metadados para recuperação, apenas para a janela principal e origem loopback atual criada pelo app; sem caminhos fornecidos pelo frontend. Serviço resolve escopo usando a identidade persistente `beeteam_installation` já existente e o perfil de conexão local; reutilizar/extraír a inicialização idempotente dessa identidade do adapter de transferência sem habilitar transferência administrativa. Repositório grava atomicamente em diretório de dados do app, em namespace de notas, fora dos arquivos de produto/transferência. A identidade não é token de autenticação. Mudança de instalação/perfil nunca mistura drafts.
- Web: API base normalizada delimita storage da origem. Trocar de backend no mesmo endereço não implica aplicabilidade do rascunho: verificar ID e versão e exigir comparação antes de reaplicar. Desktop dev conectado a servidor externo sem identidade confiável usa a mesma garantia limitada da web, explicitada na UI. Se storage estiver indisponível, manter buffer em memória, avisar e bloquear saída interna até salvar ou descarte explícito; não alegar recuperação após fechar o app.
- Primeira criação incerta: repetir a mesma chave/corpo, recuperar o mesmo ID e então enviar edições posteriores; não criar uma segunda nota. Rota substituída pelo UUID via replaceState após confirmação.
- Timeout/resultado desconhecido: resolver repetindo exatamente a mutação pendente com sua chave, versão e payload antes de enviar a revisão seguinte. Não substituir a chave nem atualizar a versão às cegas.
- 412: suspender autosave, preservar rascunho, buscar versão atual e exibir comparação inline. Opções “Usar versão do servidor” e “Revisar meu rascunho”; a segunda permite preparar conteúdo combinado e enviá-lo explicitamente contra a versão recém-lida. Sem merge automático ou overwrite silencioso. Remoção remota/404 preserva rascunho para copiar/exportar, sem recriar automaticamente.
- Eventos remotos atualizam listagens. Editor limpo pode recarregar a nota; editor sujo/in-flight não troca conteúdo sob o cursor.
- Navegação interna com dirty/pendência pede salvar, manter rascunho ou descartar inline. “Descartar” elimina somente edições locais ainda não enviadas; não apaga envelope de operação incerta, não desfaz commit e não exclui nota automaticamente. Manter essas operações para reconciliação posterior, mesmo saindo da página. beforeunload é proteção adicional quando houver dados não recuperáveis; não depender de envio na saída para garantir persistência. Arquivar/excluir suspende autosave e só prossegue após resolver a mutação pendente.
- Rascunhos confirmados são removidos depois da confirmação da revisão correspondente. Não restaurar rascunho de outra API, de ID excluído ou de uma versão incompatível sem comparação.

## 6. Backup, compatibilidade e limites

Notas, Markdown bruto, versões, tombstones e replays entram no snapshot portátil. Atualizar allowlists, contagens, validação de referências e detecção de destino vazio: uma nota criada pelo usuário torna o destino não vazio, inclusive num board seed. Não alterar resets, proteção dos seeds ou leases.

Incrementar a versão de formato exportado de **1 para 2** quando notes se tornar parte do contrato de transferência. Importador novo aceita a versão antiga como conjunto notes vazio e a versão nova com notes; importador antigo deve rejeitar a nova antes de escrever, nunca ignorar notas. O formato 1 foi verificado em `src/repositories/transfer/archive.rs`; se houver mudança concorrente antes da execução, revisar a matriz de compatibilidade e usar o próximo número livre. Validar todos os pares SQLite→SQLite, SQLite→PostgreSQL, PostgreSQL→SQLite e PostgreSQL→PostgreSQL. Ausência de notes em formato novo é arquivo inválido.

Não criar histórico de revisões navegável, colaboração em tempo real, IA, publicação, execução de HTML/código, exportação HTML, anexos, conversão task↔note ou compartilhamento público nesta entrega. Copiar/exportar o conteúdo Markdown do rascunho é permitido como recuperação.

## 7. Arquitetura e invariantes

Transportes em routes; schemas/validação em dto; regras em services/backend/notes; leitura, SQL, snapshots e codecs de armazenamento em repositories. Serviços dependem dos contratos existentes, nunca de drivers. Preservar locks e transações já existentes. Arquivos fonte devem permanecer abaixo de 1000 linhas; extrair módulos focados se necessário.

Leituras filtradas e paginadas em snapshot; nenhuma leitura carrega todos os recursos ou adquire lock de escrita. SQL com valores vinculados e identificadores em allowlist. SQLite mantém WAL/foreign keys e BEGIN IMMEDIATE para mutações; PostgreSQL mantém repeatable-read read-only nas leituras e UnitOfWork serializada nas escritas. Reutilizar change feed e idempotência; nota não cria eventos de execução ou consumo de tokens.

## 8. Critérios de aceitação

1. Criar nota sem agente, salvá-la, reiniciar e reencontrá-la no mesmo board/coluna.
2. Abrir em página, editar visualmente e em Markdown; todos os blocos suportados sobrevivem ao round trip.
3. Abrir/trocar modo sem editar preserva bytes e versão; conteúdo não suportado não é perdido.
4. Menus, seleção, colagem, IME, undo/redo, teclado, temas e mobile funcionam sem IA ou modal de edição.
5. Digitação durante request lento, desconexão, timeout de criação, reload e concorrência não perdem texto nem duplicam notas.
6. Nota pode mudar para coluna final sem resumo; tarefas mantêm suas restrições originais.
7. Paginação mista, filtros, contagens e atualização de listas são consistentes e não afetam métricas de execução.
8. Arquivar/restaurar/excluir respeita board/coluna e não deixa autosave ressuscitar dados.
9. Ambos os drivers, HTTP/MCP, backups antigos/novos e quatro pares de transferência passam nos testes.
10. Deep links funcionam no Vite e executável embedded; arquivos ausentes e API/MCP nunca recebem HTML de SPA.

## Revisão de viabilidade

Revisão independente incorporada: persistência de drafts nativa devido à origem efêmera do desktop; semântica de descarte de operações incertas; nota arquivada somente leitura; rota canônica v2/alias v1; formato portátil 1→2. Não foi necessário ampliar o escopo com IA ou colaboração.

## Referências consultadas

Código: `frontend/src/features/boards.tsx`, `frontend/src/api/column-pages.ts`, `frontend/src/api/generated/kanban/{Task,BoardViewColumn}.ts`, `src/services/backend/{kanban,queries,mod}.rs`, `src/repositories/{contracts,records,resources}.rs`, `src/routes/frontend.rs` e `AGENTS.md`.

- [Milkdown — documentação](https://milkdown.dev/docs): framework de editor visual Markdown; adoção condicionada à prova da tarefa 1.
- [Milkdown — repositório oficial](https://github.com/Milkdown/milkdown): integração e plugins.
- [Tiptap — Markdown](https://tiptap.dev/docs/editor/markdown): alternativa avaliada; documentação consultada em 2026-11-30 identifica beta e limitações de conversão.


## Decisões de implementação — 30/11/2026

- Editor visual: Milkdown 7.23.1; código: CodeMirror 6. A prova usa corpus de fidelidade antes de permitir edição visual. Conteúdo não representável permanece preservado no modo fonte.
- O limite de nota continua 262144 bytes UTF-8. U+0000 é rejeitado explicitamente em título/conteúdo em ambos os drivers, porque PostgreSQL JSONB não o representa; o cliente preserva o rascunho para correção. Não há substituição ou truncamento. O teto HTTP padrão passa a 2 MiB para comportar escape JSON; configuração explícita continua respeitada.
- O store local compartilhado aceita envelopes de até 8 MiB. A operação adicional de listagem, necessária para encontrar rascunhos após sair da página, retorna somente metadados em páginas de 100: identificador, título limitado, workflow, referências e flags. Não devolve corpos ou envelopes pendentes; cada rascunho exige load por ID. Um arquivo corrompido não oculta os demais. Diretórios/arquivos Unix usam permissões 0700/0600; Windows herda as ACLs do diretório de dados do usuário.
- Recibos novos de notas e criações humanas com chave UUIDv7 que podem ser retomados por draft não expiram junto com o replay comum de 24 horas. A marca privada é preservada na transferência, sem reescrever snapshots antigos.
