# Visão Grid do board

Data: 2026-12-01. Estado: proposta de design para revisão; não implementada.

## Intenção e escopo

Oferecer uma segunda visão do mesmo board, sem colunas, com tarefas e notas misturadas em uma grade. O usuário organiza os cards e escolhe quanto espaço cada um ocupa. Kanban continua disponível e mantém seu comportamento atual.

Pedido explícito: visão sem colunas, todos os tipos de card juntos, tamanhos ajustáveis. As decisões abaixo detalham a proposta apresentada na conversa; persistência local, dimensões e regras de filtros são decisões propostas pelo autor, não requisitos previamente confirmados pelo usuário.

Não incluir IA, canvas infinito, zoom, sobreposição, conexões entre cards, edição de texto diretamente na grade ou sincronização de layout entre pessoas/dispositivos. Não adicionar modais para organizar o board. Redimensionamento livre por alça fica para evolução posterior; a primeira versão oferece três tamanhos individuais no menu.

## Abordagens

- Grade de encaixe com tamanhos definidos: recomendada e usada nesta spec. Torna os destinos previsíveis, facilita teclado e preserva uma sequência legível.
- Masonry: aproveita espaços verticais, mas a altura do conteúdo desloca vizinhos e torna o destino de arraste menos claro.
- Canvas livre: permite composição espacial completa, mas exige zoom, navegação bidimensional, resolução de sobreposições e outra experiência em telas pequenas.

## Auditoria e direção visual

Extensão com preservação do produto existente. `frontend/src/features/mixed-board.tsx` já reúne tarefas/notas por status, pagina cada coluna e impede append atrás de cards não carregados. A ordem compartilhada atual é do Kanban, dentro de cada status; não representa uma ordem global do Grid.

`frontend/src/index.css` define temas por tokens, fonte Source Sans 3, JetBrains Mono e raio base de 0.625rem. `frontend/package.json` já contém React, Radix, Tailwind, Motion e Lucide. Reutilizar esses componentes, fontes, ícones e tokens; não introduzir outro design system. Notas e tarefas devem continuar com superfícies sólidas equivalentes.

Aplicação contextual do Design Taste: interface de produto, fora do escopo principal de landing pages da skill. Aproveitar auditoria, consistência, acessibilidade, estados completos e movimento com propósito. Não aplicar hero, imagens decorativas, variação artificial de cores ou regras de bento de marketing.

DESIGN_VARIANCE: 3; MOTION_INTENSITY: 3; VISUAL_DENSITY: 6. A variação vem dos tamanhos escolhidos pelo usuário, não de decoração. Preservar temas claro/escuro, cores semânticas de status, escala de raios e foco visível. Gap proposto: 12px; padding interno: 12-16px. Nenhuma troca global de tipografia ou identidade visual.

## Navegação e composição

No cabeçalho existente do board, adicionar seletor compacto `Kanban | Grid`. Manter título, criação e filtros existentes. Não criar rota principal nova ou mudar a navegação lateral. A primeira visita continua em Kanban; visitas seguintes restauram a escolha local daquele board.

Grid usa toda a largura útil do painel, rolagem vertical e nenhum agrupamento por status/tipo. Cada card mostra tipo, título, status textual e conteúdo pertinente. Abrir um card usa o editor/detalhe já existente; retornar restaura visão, filtro e âncora de rolagem.

Menu compacto do card inclui `Tamanho` com `Pequeno`, `Médio`, `Grande`, seleção atual e comandos `Mover antes`/`Mover depois` para teclado. Não adicionar dropdown permanente de coluna na superfície do card. Status é alterado no detalhe, usando a ação manual existente para tarefas.

## Grade e tamanhos

Unidade de largura mínima proposta: 240px; altura de linha: 180px; gap: 12px. Calcular quantidade de colunas pela largura disponível do painel, incluindo mudanças na sidebar, não apenas pela viewport.

| Tamanho | Ocupação preferida | Conteúdo |
| --- | --- | --- |
| Pequeno | 1 coluna x 1 linha | Título até 2 linhas, status e resumo curto |
| Médio | 1 coluna x 2 linhas | Mais prévia de nota ou descrição da tarefa, metadados existentes |
| Grande | 2 colunas x 2 linhas | Prévia mais ampla e legível, sem inventar informação |

Padrão inicial: Pequeno para ambos os tipos. O tamanho aumenta a área de conteúdo, não a escala da fonte. Título completo permanece acessível no detalhe e no nome acessível. Conteúdo excedente é cortado com indicação de continuação; sem scroll aninhado no card.

Layout segue a sequência lógica da esquerda para a direita e de cima para baixo. Usar empacotamento estável equivalente a CSS Grid sem `dense`: cards posteriores não preenchem lacunas passando à frente de anteriores. Lacunas ocasionais são uma consequência aceita de tamanhos diferentes e ordem acessível. Não inserir tiles decorativos para preenchê-las.

Com apenas uma coluna disponível, Grande ocupa uma coluna e conserva duas linhas. A preferência de tamanho original não é sobrescrita. Abaixo de 768px de viewport, usar uma única coluna; manter tamanhos por altura e ações por toque. Não introduzir rolagem horizontal.

Notas usam a prévia disponível nos contratos, sem buscar o documento completo de cada nota. Reutilizar renderização segura existente; nunca executar HTML, scripts, embeds ou recursos remotos arbitrários. Tarefas mostram apenas descrição, progresso e metadados existentes, conforme couber.

## Arraste, reordenação e tamanho

Arraste inicia por alça discreta visível em hover/foco e permanentemente disponível em toque. O restante do card permite abrir/selecionar conteúdo. Usar limiar de ativação para evitar cliques acidentais. Gestos iniciados em botões, links ou menus não arrastam.

Durante arraste, o card inteiro acompanha o ponteiro com fundo opaco e dimensões atuais. A origem fica esmaecida e identificável. Uma única área de inserção com o tamanho efetivo do card mostra o destino. Layout simulado e layout aplicado usam o mesmo algoritmo.

Destino é um índice na sequência, não uma coordenada livre: na metade anterior de um card inserir antes; na metade posterior inserir depois. Considerar leitura por linha e posição horizontal. Em lacunas, usar o ponto de inserção válido mais próximo; resolver empates pela menor posição na sequência. Não oscilar o destino quando o placeholder altera a geometria: medir posições sem o placeholder e manter a superfície de drop estável.

Autoscroll próximo às bordas do painel atualiza o destino com ponteiro parado. Drop salva uma vez; Escape, pointercancel, perda do board ou desmontagem cancelam e restauram o layout. Nenhum movimento muda status, parent, progresso, currentSummary, histórico de execução ou ordem do Kanban.

Alterar tamanho pelo menu faz reflow mantendo a sequência. Foco fica no mesmo card. Interpolação opcional curta de transform/opacity comunica a mudança; não animar width/height continuamente. Reduced motion torna o reflow imediato. Não executar ciclo de atualização React por pixel de ponteiro.

Teclado: alça focável, Espaço inicia/finaliza organização, setas navegam entre índices de inserção, Escape cancela. Anunciar tipo/título e posição em live region. Menu de mover oferece alternativa sem gesto. Toque usa alça com pointer capture e preserva scroll fora dela. Alvos de interação com área mínima de 44px quando necessário, sem inflar visualmente menus.

## Preferências e isolamento

Primeira versão: preferências privadas do perfil local do navegador/WebView, por instalação de API e UUID do board. Não há identidade autenticada demonstrada que permita prometer preferências pessoais sincronizadas. Actor metadata não deve ser usada como identidade de proprietário.

Persistir registro versionado: `schemaVersion`, `selectedView`, `orderedCardIds`, `sizeByCardId`, `revision`. Guardar apenas UUIDs/tamanhos, sem conteúdo de notas/tarefas. Separar storage adapter, validação/migração e política de ordenação. Preferir IndexedDB com transações; escopo da instalação deve usar identidade estável, não a porta efêmera do desktop. Confirmar no planejamento a identidade já exposta pelo app; se inexistente, definir um identificador de conexão persistido explicitamente antes de codificar.

Layouts não entram no banco de domínio, transferências ou ferramentas MCP nesta versão. Navegador e desktop podem ter layouts distintos. Persistência entre reinícios do WebView deve ser verificada, incluindo mudança da porta local; se a origem impedir isso, usar armazenamento local do host por uma interface de preferências, sem gravar no domínio. Essa escolha técnica precisa ser resolvida antes da implementação.

Gravar ordem/tamanho atomicamente após a ação. Em erro, conservar a disposição em memória e mostrar `Não foi possível salvar esta organização` com tentar novamente. Não declarar salvo. Alterações simultâneas no mesmo perfil usam revisão e transação; ao detectar conflito, recarregar a revisão e reaplicar a operação por âncora UUID, sem sobrescrever cegamente o registro inteiro. Preferência inválida retorna a um padrão seguro sem tocar nos cards.

## Carregamento, filtros e reconciliação

Escopo elegível: mesmos cards ativos e regras de visibilidade do board atual, incluindo hierarquia e exclusão de arquivados. Nenhuma busca direta de armazenamento pelas rotas.

Para a primeira versão, reutilizar a API paginada por status. Buscar todos os status ativos paginando também sua coleção; buscar páginas de cards em lotes, com no máximo quatro requisições simultâneas, cancelamento ao sair e deduplicação por UUID. Não tratar a primeira página como o board completo. Reunir apenas summaries; conteúdo completo continua sob demanda.

Exibir cards progressivamente, mas habilitar reordenação somente após concluir a enumeração. Mostrar `Carregando todos os cards para organizar` sem bloquear abertura dos cards. Falhas parciais ficam explícitas com retry da página afetada; não mostrar estado vazio durante carregamento e não apagar preferências por ausência em resposta parcial. Revisão do board durante enumeração exige reconciliação/refetch antes de habilitar reordenação; não prometer snapshot global a partir de requisições independentes.

Na primeira composição, ordenar por posição do status e pela ordem compartilhada de cada coluna. Persistir essa sequência como ordem própria do Grid ao concluir a primeira enumeração completa. Nas atualizações seguintes, incorporar novos UUIDs ao fim e salvar a sequência reconciliada, sem reordenar os existentes. Cards novos sem preferência aparecem ao fim, em ordem determinística de criação e UUID. Depois de inicializada a sequência, mudanças de status não reposicionam cards no Grid.

Aplicar busca e filtros de tipo/status sobre a coleção completa reconciliada. Filtros de executor/bloqueio mantêm a semântica atual para notas; não inventar valores para elas. Para evitar reordenação acidental de itens ocultos, desabilitar reordenação enquanto houver qualquer filtro ativo, com explicação `Limpe os filtros para organizar`. Redimensionamento continua permitido. Limpar filtros restaura a ordem completa.

Arquivar/deletar remove o card da tela; manter sua preferência local para uma eventual restauração, sem confundir ausência com exclusão. Restaurar o mesmo UUID recupera posição relativa e tamanho quando conhecidos; sem preferência, aparece no fim. Cards não mais elegíveis nunca são exibidos apenas porque constam nas preferências.

Mudanças externas reconciliam conteúdo sem mover automaticamente cards existentes. Se o card/âncora desaparecer durante gesto, cancelar com mensagem contextual e atualizar a lista. Não enviar uma mutação de domínio para resolver o conflito.

## Estados, acessibilidade e desempenho

- Carregamento: skeletons com dimensões de card; não piscar vazio durante refetch.
- Board vazio: mensagem e ação de criação existente. Filtro sem resultados: limpar filtros.
- Falha inicial: erro contextual com retry. Falha de próxima página: preservar conteúdo carregado.
- Board somente leitura: conteúdo continua somente leitura; tamanho/ordem locais permitidos porque não alteram o domínio.
- Usar lista semântica de cards, ordem de DOM igual à leitura visual, controles nomeados e foco estável. Não aplicar role grid sem implementar seu contrato completo de teclado.
- Validar contraste AA, status legível sem depender de cor e temas claro/escuro. Menus usam primitivas acessíveis existentes.
- Limitar DOM por virtualização de linhas se necessário, preservando geometria, foco e preview de arraste. Não paginar visualmente apenas os primeiros cards como se fossem todos.
- Fixture de 1.000 summaries para avaliar enumeração, scroll e reorder em desktop/WebView. Meta de interação inferior a 200ms, sem long tasks recorrentes durante arraste. Se carregar tudo se mostrar inviável, revisar a spec para feed global paginado com índice de layout; não introduzir truncamento silencioso.

## Arquitetura proposta

Módulos pequenos para `board-view-preferences` (contrato e adapter), `board-grid-order` (política pura), `board-grid-layout` (geometria pura), `board-grid-data` (orquestração paginada), `board-grid` e controles de tamanho/arraste. Reutilizar apresentações de conteúdo com variantes explícitas; não acoplar grid às mutações de `task-card-move` ou `note-board-drag`.

Sem novas dependências presumidas. Confirmar package.json antes de qualquer adoção. Se forem necessários ajustes backend para identidade estável ou leitura, manter route -> DTO -> service -> repository, contratos HTTP/MCP compatíveis e SQL com paginação em ambos os drivers. Não adicionar essa infraestrutura silenciosamente como parte de um componente visual.

## Critérios de aceitação e validação

1. Alternar Kanban/Grid conserva filtros pertinentes e conteúdo; retornar restaura visão e scroll.
2. Tarefas e notas de todos os status aparecem sem colunas, sem duplicação ou perda nas páginas.
3. Cada tamanho funciona nos dois tipos; notas mantêm fundo sólido e prévia segura.
4. Reordenar nota entre tarefas e tarefa entre notas persiste após reload e reinício do desktop.
5. Ordem, status, parent, progresso e currentSummary do Kanban permanecem intactos após operações de layout.
6. Card sob o ponteiro, origem e destino estão claros; destino visual corresponde ao resultado, inclusive em linhas com tamanhos mistos, lacunas e autoscroll.
7. Filtros bloqueiam reorder com justificativa; tamanho permanece editável e limpar filtros recupera sequência.
8. Novo card, status alterado, archive/restore, exclusão e eventos externos seguem as regras de reconciliação.
9. Storage indisponível/corrompido e conflitos entre janelas não apagam dados nem fingem salvar.
10. Teclado, toque, Escape, resize de painel, zoom do navegador, temas e reduced motion são exercitados.

Testes unitários para packing, âncoras e reconciliação; integração para preferências, filtros e páginas incompletas; testes reais de ponteiro para drop e autoscroll, não apenas eventos sintéticos. Inspecionar visualmente nos dois temas e em painel estreito. Executar suites pertinentes, cargo build e cargo test com bancos isolados conforme AGENTS.md na implementação. Atualizar README e CHANGELOG somente como funcionalidade entregue quando implementada.

## Entrega

Esta entrega é a spec. Não instala bibliotecas, altera dados, reinicia o app ou implementa o Grid. Próximo artefato, após validação do design: plano de implementação com arquivos, contratos resolvidos e testes, seguindo Superpowers writing-plans.
