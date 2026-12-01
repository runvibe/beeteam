# Textos diretamente no board Livre — especificação

Data: 2026-12-01. Status: proposta para revisão; não implementada.

## 1. Objetivo e base atual

Escrever e organizar textos diretamente no canvas Livre, convivendo com tarefas e notas, com salvamento automático, desfazer/refazer e conversão em nota. Sem IA e sem modal. Este documento especifica uma evolução do modo Livre, não a incorporação completa do Excalidraw.

Confirmado no pedido: edição direta no Livre, coexistência com cards, autosave, undo/redo e transformar texto em nota. Os valores, contratos e limites abaixo são propostas de implementação, não decisões já aprovadas pelo usuário.

Base verificada no código em `a407f3e`:

- `board-grid/free-canvas.tsx`, `free-interaction.ts` e `free-geometry.ts`: câmera, virtualização, movimento e resize; grade de 12 px, sem compactação no Livre.
- `board-grid/grid-card.tsx`: tarefas/notas arrastam pela barra superior; o corpo permite seleção e navegação.
- Preferências schema v3 em `src/dto/board_preferences.rs` e `frontend/src/state/board-view-preferences.ts`: posição de cards e câmera locais ao perfil. Não são o banco de conteúdo do board.
- `src/services/backend/notes.rs`: notas persistidas, versionadas e idempotentes; `card_order.rs`: ordem mista de tarefas/notas. O editor de notas já tem controller de autosave e rascunho recuperável.
- HTTP e MCP compartilham `BackendService`, DTOs, `ResourceStore` e UnitOfWork. SQLite é o padrão; PostgreSQL também deve funcionar. Transferências têm validação própria e devem transportar novos recursos explicitamente.

Não reutilizar regras antigas de specs que separavam tarefas/notas ou exigiam resumo de execução para movimentos humanos.

## 2. Direção visual e escopo

Leitura de design: canvas de trabalho para quem organiza ideias junto às tarefas, com controles discretos e a linguagem visual existente do Bee Team. Aplicar somente os princípios pertinentes de design-taste-frontend: hierarquia, temas, foco e estados completos; não redesenhar o produto como landing page.

- Texto aparece diretamente sobre a grade, sem fundo de card. Somente seleção/edição revela contorno, alça superior e controle de largura/altura.
- Barra compacta junto aos controles do Livre: `Texto`, `Desfazer`, `Refazer`. Texto usa ícone T; ações têm rótulo acessível e tooltip traduzidos.
- Uma toolbar contextual ancorada ao bloco selecionado contém tamanho, negrito, cor, alinhamento e menu de ações. Não abre modal nem painel que cubra o canvas. Em viewport estreito, a mesma toolbar fica numa faixa fixa dentro do board, sem esconder o editor.
- Usar fontes, tokens, bordas e estados de foco atuais. Cores semânticas com variantes claras/escuras e contraste de leitura; não persistir CSS livre.
- Fora do escopo: desenho à mão, setas, formas, imagens, grupos, rotação, múltipla seleção, edição simultânea por CRDT, execução de agentes, rich text por trecho, renderização de HTML/Markdown e histórico ilimitado.

## 3. Criação, seleção e edição

1. Duplo clique no espaço vazio do Livre inicia um texto no ponto do cursor, convertido para coordenadas de mundo e encaixado em 12 px. Nunca criar sobre cards, textos, toolbar, links ou controles. Movimento acima de 6 px torna o gesto pan/drag e cancela a criação por duplo clique.
2. `Texto` entra no modo de inserção; o próximo clique/toque no espaço vazio posiciona o editor e retorna à ferramenta normal. `Escape` cancela a inserção. Pelo teclado, ativar `Texto` e pressionar Enter posiciona no centro visível do canvas. Não capturar a tecla T globalmente.
3. Novo bloco começa com frame 336 × 144 px, tamanho 20 px, peso normal, cor padrão e alinhamento à esquerda. Foco e caret ficam prontos para digitar. Placeholder `Escreva um texto…` nunca vira conteúdo persistido.
4. Rascunho novo vazio/branco não cria recurso. Sair dele descarta somente esse rascunho vazio. Depois que o recurso existe, apagar todo seu conteúdo não o exclui: exclusão é uma ação explícita.
5. Clique simples seleciona um texto; duplo clique ou Enter edita. Enquanto edita, o corpo é um textarea controlado, estilizado como o texto final: Enter quebra linha; Ctrl/Cmd+Enter conclui; Escape conclui a edição e sai para seleção, sem descartar o buffer. `Tab` percorre controles, sem inserir tabulação. Composição IME não pode ser interrompida por atalhos, autosave ou renderização.
6. Formatação é do bloco inteiro: tamanhos 16, 20, 28, 40 e 56 px; peso 400/700; alinhamento left/center/right; cores `default`, `muted`, `accent`, `red`, `amber`, `green`, `blue`. Toolbar e Ctrl/Cmd+B alternam peso. Não prometer negrito em apenas uma seleção. Colar mantém texto simples e quebras de linha; HTML é tratado como texto, nunca executado.
7. Não remontar editor a cada tecla, confirmação de autosave ou refetch. Preservar caret, seleção, composição e scroll. Renderizar texto como conteúdo escapado, com `white-space: pre-wrap` e quebra de palavras longas. Não criar um contenteditable ou importar Excalidraw/Milkdown para este editor simples.

## 4. Geometria e convivência

- Texto é um recurso `BoardText`, não um terceiro tipo de card de execução. Não tem coluna, executor, progresso ou currentSummary; não entra na ordem mista de cards, contadores de tarefas/notas, Kanban ou Auto-organizar.
- Arrastar texto usa somente sua alça superior, visível quando selecionado/hover/foco. Corpo seleciona/edita texto. Tarefas/notas mantêm a barra superior já existente. Resize não altera fontSize e não move vizinhos.
- Frame em coordenadas de mundo: x/y entre -999996 e 999996; w entre 120 e 2400; h entre 48 e 1992; valores finitos, múltiplos de 12. z inteiro seguro >= 0. Os limites são exclusivos de textos; não alterar limites/migração dos cards existentes.
- Pan/zoom afetam a câmera, nunca bytes ou frame do texto. Movimento e resize produzem preview e um comando no release; Escape/cancelamento restaura a geometria anterior. Não compactar, empurrar ou reorganizar outros elementos. Sobreposição é permitida.
- Frames têm altura explícita. Texto longo permanece integral; a apresentação não expande outros elementos. A listagem carrega preview de até 512 caracteres Unicode e informa `previewTruncated`; quando incompleto, o bloco mostra `Editar para ver todo o texto` (ou `Abrir texto` em somente leitura). Selecionar para editar/abrir carrega o documento completo uma vez; nunca salvar o preview como conteúdo. O editor/leitor completo oferece scroll interno; wheel sobre conteúdo que pode rolar pertence a ele, não ao pan do canvas.
- Cards e textos compartilham uma camada de desenho. Comparar `(z, kind, id)` para desempate estável. Trazer um texto à frente grava somente seu z, calculado a partir do maior z visível/conhecido de ambos os tipos; não renumerar cards. Preservar a política atual de z dos cards e tratar limite de inteiro sem overflow.
- `Fit all` inclui textos ativos e cards apresentados, somente depois da enumeração completa das duas coleções. Culling usa o frame transformado; item em edição, foco ou gesto fica montado. Em zoom muito distante, renderizar representação leve e sem montar todos os editores; entrar em edição pode ajustar a câmera local para tornar o texto legível, sem alterar seu frame.
- Filtros de status/executor/tipo continuam pertencendo aos cards. Textos permanecem visíveis e editáveis, com indicação discreta `Filtros aplicados aos cards`; não atribuir status fictício. Um board somente leitura continua bloqueando ambos. Filtrar cards não autoriza mover seus cards bloqueados.

## 5. Persistência, recuperação e concorrência

**Decisão proposta:** conteúdo, estilo e frame dos textos pertencem ao banco do board; câmera e layouts dos cards continuam locais. A proposta inicial na conversa mencionou posição no layout Livre; aqui ela é persistida junto ao texto para que outro perfil ou uma transferência encontre o texto no lugar certo, sem uma segunda cópia de geometria. Isso não sincroniza os layouts atuais de tarefas/notas entre perfis.

`BoardText` tem `id`, `boardId`, `content`, `style`, `frame`, `version`, `createdAt`, `updatedAt`, `createdBy`, `updatedBy`, `deletedAt`, `convertedAt`, `convertedNoteId`. IDs UUIDv7; metadados de ator seguem os contratos existentes e não representam autenticação. Conteúdo: máximo 65536 bytes UTF-8, sem U+0000. Estilo/frame validados por DTO; campos desconhecidos rejeitados. Metadados e vínculos de conversão são somente leitura.

- Recurso separado `board_texts`, envelope Record e índices por board/estado/id em migrações independentes para os dois bancos. Sem guardar documentos no JSON do board nem nas preferências locais. Nenhuma migração/reset/conversão do banco do usuário durante desenvolvimento.
- Leituras paginadas com filtro no banco: 100 itens por página por padrão, máximo 500; ordenação por UUID imutável, não updatedAt/z. Snapshot read-only e hidratação dirigida. Invalidar/refazer páginas pelo fluxo de changes; deduplicar IDs. Não usar write lock em GET.
- A coleção retorna `BoardTextSummary`: identidade, versão, metadados, style/frame, preview e previewTruncated, sem content integral nem recibo interno. GET item retorna `BoardText` completo. Conversões expõem somente vínculo público/suggestedFrame para recuperação; snapshots internos permanecem exclusivos do serviço/transferência. Isso evita transferir até 64 MiB de conteúdo para renderizar uma visão de 1000 textos.
- Autosave após 600 ms sem digitação; flush ao concluir edição, trocar de modo/board ou converter. Não enviar durante composição; término de composição reinicia debounce. Conteúdo+estilo+frame pendentes de um texto formam a próxima revisão serializada; textos distintos podem ter filas independentes.
- Registrar buffer local recuperável antes do request, por instalação/perfil/board/draftId. Novo draft tem UUIDv7 local; criar no servidor retorna identidade canônica e mantém o vínculo durável. Não depender do unload terminar uma chamada HTTP. O controller persiste fora do componente e não perde trabalho ao trocar Kanban/Grid/Auto/Livre.
- Guardar envelope exato antes do envio: operação, corpo, UUIDv7 de idempotência, expectedVersion, revisão local. Timeout/resultado incerto mantém o mesmo envelope para replay; não gerar nova key ou sobrescrever com buffer mais recente. Revisões posteriores aguardam a resolução. Operações nunca disparam provider/inferência.
- Estados traduzidos: `Salvando…`, `Salvo`, `Salvo neste dispositivo · aguardando conexão`, `Não foi possível salvar · Tentar novamente`, `Há uma versão mais recente`. Distinguir buffer em memória de rascunho local confirmado. Se armazenamento local falhar, manter buffer e aviso persistente; proteger navegação que o perderia.
- 409: congelar escrita daquele texto, preservar buffer local e mostrar comparação inline local/servidor. `Usar versão do servidor` ou `Salvar minha versão` com nova expectedVersion após decisão explícita. Sem merge cego, sem last-write-wins e sem perda de edições remotas. Não sobrescrever editor sujo em refetch.
- Board arquivado: consulta permitida, mutações proibidas. Board excluído: not_found. Mudança de permissões/estado durante edição preserva rascunho e interrompe novas escritas. Recuperação local não ressuscita automaticamente texto excluído/convertido por outro cliente.
- Texto excluído: remoção lógica; restauração mantém UUID. Não oferecer lixeira nova nesta fase, mas expor restore para undo e MCP. Backup/transferência inclui registros ativos, excluídos, convertidos, vínculos e replay; nunca apenas o estado visível.

## 6. Desfazer/refazer

Histórico do **subsistema de textos**, por board e sessão do app, mantido ao sair/voltar ao board; até 100 comandos ou 8 MiB de snapshots, descartando os mais antigos primeiro. Não persiste entre reinícios; buffers e requests pendentes, sim. Não desfaz movimentos antigos de cards, status de tarefas, câmera, filtros ou edições de notas no editor próprio.

- Cobrir criar, digitar, formatar, mover, redimensionar, excluir/restaurar e converter/desconverter texto. Autosave não cria passos de undo.
- Agrupar digitação contínua com intervalo inferior a 1000 ms; mudança de seleção, paste, quebra de linha, composição IME completa, formatação ou fim de edição fecha o grupo. Um gesto corresponde a um comando. Nova ação local após undo limpa redo. Snapshot inclui texto, seleção e estilo/frame necessários à ação, não o board inteiro.
- Dentro do editor, Ctrl/Cmd+Z e Ctrl/Cmd+Shift+Z usam esse histórico, com seleção restaurada; Ctrl+Y também refaz no Windows. Fora dele, os atalhos funcionam somente com foco dentro do canvas e sem outro input/editor ativo. Não interceptar atalhos globais de busca, navegador ou editor de notas.
- Undo/redo é uma nova mutação versionada, não apagar histórico do servidor. Antes de enviar uma inversão, concluir/reconciliar requests pendentes; conteúdo ainda não enviado pode ser substituído localmente, mas envelope em voo é imutável. A interface mostra o resultado otimista e não oferece uma confirmação falsa de salvamento.
- Se outro cliente modificou o recurso necessário, bloquear apenas o comando conflitante e explicar inline; não ignorá-lo para desfazer uma ação mais antiga nem apagar conteúdo remoto. Nova decisão explícita de conflito invalida comandos dependentes da base anterior.
- Desfazer criação persistida exclui logicamente; refazer restaura o mesmo UUID. Desfazer exclusão restaura o snapshot exato, com versão atual e precondição. Um rascunho que nunca chegou ao servidor é apenas removido/restaurado localmente.

## 7. Transformar texto em nota

Menu do texto: `Transformar em nota`. Um formulário inline ancorado ao bloco permite revisar título e coluna; sem modal. Desabilitar para conteúdo branco, board somente leitura ou sem coluna ativa, com motivo visível.

- Título padrão: primeira linha não vazia, aparada e limitada a 256 caracteres Unicode; usuário pode ajustar. Corpo conserva **todo** o texto, inclusive a primeira linha e espaços/quebras de linha. Converter texto literal para Markdown escapando metacaracteres/HTML, sem interpretar o que estava escrito como comandos ou formatação. Testar caracteres especiais e links. Peso global negrito pode ser representado por parágrafos Markdown em negrito; cor/tamanho/alinhamento são aparência do canvas e não se tornam estilos HTML da nota. Aviso inline informa isso antes de confirmar.
- Coluna padrão: primeira coluna ativa na ordem do board, revisável. O servidor revalida board/coluna no commit. Nota participa da ordem mista usando `card_order::place`; não reparentar nem movimentar tarefas.
- Antes da conversão: concluir composição, persistir e confirmar buffer local, então converter com expectedVersion dessa versão. Enquanto o resultado for incerto, manter texto visível em estado `Convertendo…`, bloquear dupla conversão, salvar request durável e reconciliar por replay da mesma key.
- **Uma única UnitOfWork, um único commit e uma única key:** criar nota, retirar texto da coleção ativa (`convertedAt`/`convertedNoteId`), registrar metadados de conversão/replay e publicar changes. Falha anterior ao commit deixa texto ativo e nenhuma nota; timeout posterior é replay da mesma resposta, sem duplicação. Refatorar a criação interna de notas para reutilizar validação, excerpt e ordenação dentro da mesma UnitOfWork; nunca chamar HTTP/MCP internamente nem executar duas transações em sequência.
- Resposta: `{ text, note, conversionId, suggestedFrame }`. No perfil atual, substituir o texto pelo card da nota na mesma x/y/z e dimensões adaptadas aos mínimos da nota (240 × 180). Inserir geometria do novo UUID no layout Livre sem alterar qualquer geometria existente. A gravação dessa preferência local não é atomicamente parte do banco: manter recibo durável até aplicar; falha mostra retry e nunca repete criação. Outros perfis usam a posição sugerida somente se não tiverem posição salva para a nota. O vínculo persistido na origem permite recuperação após recarga e transferência.
- Após sucesso, nota aparece normalmente em Kanban/Auto-organizar; nenhum card existente é movido pela operação de conversão no layout Livre. O texto original fica retido, mas não é renderizado junto da nota.

### Desfazer/refazer a conversão

Implementar serviço explícito, não encadear deleteNote + restoreText pelo frontend. Guardas atômicas: conversionId ainda corresponde à origem; expectedVersion do texto e expectedNoteVersion da nota coincidem; ambos pertencem ao mesmo board; nota ainda é a nota intacta produzida por essa conversão.

Undo: excluir logicamente a nota e reativar texto em uma transação. Se a nota já foi editada, movida, arquivada ou excluída por outro fluxo, rejeitar com conflito e preservar ambos. Não apagar uma nota com trabalho posterior. Redo: reativar a mesma nota e retirar texto novamente, somente se versões/snapshots ainda corresponderem ao undo. Se texto mudou depois, redo é invalidado; uma nova conversão é outra operação.

Persistir na origem um recibo interno de conversão: conversionId, noteId, estado applied/undone, snapshot/digest da nota e versões esperadas após cada transição. Campos internos nunca são aceitos do cliente; transferência preserva-os. Fila local registra inversão/aplicação pendente para retomar a reconciliação após queda. Se a geometria local da nota mudou depois da conversão, não sobrescrevê-la no redo; reinstalar sugestão somente quando ausente.

## 8. Contratos e arquitetura propostos

Capability `boards.free-text`. Com servidor antigo sem capability, ocultar criação/edição de texto e continuar mostrando cards normalmente. Não mudar schema v3 de preferências só para armazenar conteúdo ou câmera adicional.

Rotas no namespace `/boards/{boardId}/texts` e `/board-texts/{textId}`. Operation IDs e ferramentas MCP equivalentes:

| HTTP | Operation ID / MCP | Contrato |
|---|---|---|
| GET collection | listBoardTexts / list_board_texts | offset, limit, state=active/deleted/converted/all; resposta paginada existente |
| GET item | getBoardText / get_board_text | snapshot canônico |
| POST collection | createBoardText / create_board_text | content, style, frame; criação não branca |
| PATCH item | updateBoardText / update_board_text | campos opcionais content/style/frame; pelo menos um; estilo/frame completos quando presentes |
| POST item/delete | deleteBoardText / delete_board_text | exclusão lógica |
| POST item/restore | restoreBoardText / restore_board_text | restauração de excluído, nunca de convertido |
| POST item/convert-to-note | convertBoardTextToNote / convert_board_text_to_note | title, statusId; corpo vem do texto confirmado |
| POST item/conversion/undo | undoBoardTextConversion / undo_board_text_conversion | conversionId, expectedNoteVersion |
| POST item/conversion/redo | redoBoardTextConversion / redo_board_text_conversion | conversionId, expectedNoteVersion |

Todas as escritas usam actor e idempotencyKey UUIDv7; todas salvo create exigem expectedVersion. Integrar métodos PATCH e ações não terminadas em `/notes` explicitamente à classificação de mutações, hash de replay e validação — não depender da detecção antiga `note_mutation()`. Reusar fronteiras locais/de origem existentes; metadados de ator não viram autenticação. GET não escreve nem cria rascunho.

Rotas adaptam protocolo; DTOs validam; serviços executam regras; adapters persistem. Reads/paginação no banco em ambos os drivers. Manter lock serial de writes atual. Nenhum módulo fonte acima de 1000 linhas. Regenerar OpenAPI/tipos, catálogo MCP e documentação das capabilities. Transferência com novo formato 3, aceitando arquivos legados 1/2 como coleção de textos vazia; leitores antigos devem rejeitar versão desconhecida, nunca descartar silenciosamente textos. Validar quatro pares de drivers, cancelamento e commit incerto sem mudar a política empty-destination-only.

## 9. Aceitação

1. Criar por duplo clique, botão, teclado e toque sem acionar pan acidental; vazio novo não persiste.
2. IME/acentos/emoji, colagem e 65536 bytes preservados; 65537 bytes rejeitados sem perder buffer; HTML nunca executa.
3. Autosave 600 ms, sair/voltar, recarregar, offline, falha local e timeout após commit não perdem texto nem duplicam operações.
4. Move/resize encaixados em 12 px com zoom 0.5/1/2, preview igual ao commit, nenhum vizinho alterado; corpo não arrasta.
5. Undo/redo de todas as ações listadas; grupos de digitação independentes do autosave; precondições impedem sobrescrever edição remota.
6. Conversão e inversão atômicas, replay após reinício, coluna removida durante confirmação, nota editada após converter e falha na gravação local da posição.
7. Textos ausentes em Kanban/Auto e contadores de cards; nota convertida presente; filtros não escondem silenciosamente textos.
8. Fixture isolada com 1000 cards + 1000 textos: só elementos visíveis/ativos montados, nenhum editor por item fora de edição, Fit considera toda coleção, navegação/foco preservados.
9. HTTP/MCP, SQLite/PostgreSQL, transferência 1/2/3 e rascunho browser/native têm resultados equivalentes. Comparar payloads e readback, não só status 200.
10. Light/dark, viewport estreito, controles com alvo de 44 px em toque, teclado completo, leitor de tela, zoom baixo e reduced-motion. Nenhuma captura de atalhos de outro editor.

## 10. Entrega e limites

Esta fase produz somente documentos. Não instalar biblioteca, alterar banco, implementar código, operar notas reais, executar provider ou reiniciar o app. Na implementação, criar fixtures em bancos isolados; preservar perfil e dados existentes. Build/test automatizados, prova de runtime e aceitação humana são evidências separadas. A validação completa de PostgreSQL/transferência é condição de entrega, não substituível por testes de SQLite se o ambiente estiver indisponível.
