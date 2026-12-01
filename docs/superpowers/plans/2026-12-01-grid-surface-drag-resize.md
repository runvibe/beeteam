# Grid: arraste pela superfície e redimensionamento

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Permitir arrastar tarefas e notas pela superfície do card e redimensioná-las diretamente, com ajuste dos demais cards.

**Architecture:** Um adapter de layout isolará a biblioteca de geometria/interação dos cards e do armazenamento. Preferências locais versionadas guardarão dimensões e posições; operações continuarão sem alterar o domínio do Kanban.

**Tech Stack:** React 19, TypeScript, Radix, CSS tokens e Tauri existentes. Candidato: React Grid Layout, sujeito ao teste técnico da primeira tarefa. Nenhuma dependência foi instalada nesta entrega.

**Spec:** Evolui `docs/superpowers/specs/2026-12-01-board-grid-design.md`. Substitui a exigência de alça para arraste, os três tamanhos como únicos tamanhos e o packing por sequência como única forma de posicionamento. Os demais invariantes permanecem.

## Comportamento proposto

- Remover o ícone/alça obrigatória de arrastar. Mouse pressionado na superfície não interativa do card inicia o gesto após deslocamento de 6px. Clique sem ultrapassar o limiar mantém a abertura atual do detalhe.
- Excluir `a`, `button`, `input`, `textarea`, `select`, elementos contenteditable, controles ARIA interativos e elementos marcados `data-no-drag`, incluindo seus descendentes. Links mantêm clique, Ctrl/Cmd+clique, menu de contexto e abertura em nova aba. Nunca iniciar arraste com botão direito/meio.
- Texto da prévia faz parte da superfície arrastável. A seleção/edição completa do conteúdo permanece no editor; não transformar o título que é link em área de arraste.
- Durante o gesto, mostrar o card opaco sob o ponteiro, marca discreta da origem e destino com suas dimensões. Vizinhos se reorganizam em prévia, sem sobreposição e sem alterar dados do card.
- Redimensionar pelas bordas direita/inferior e canto inferior direito. Alvos discretos aparecem em hover/foco, com área de toque suficiente; não dependem de precisão de um pixel. Redimensionar não abre o card nem inicia arraste.
- Usar encaixe em unidades da grade, não pixels arbitrários persistidos. Proposta inicial: largura mínima de coluna de 240px, gap de 12px; linha lógica de 12px, gerando passos verticais de 24px. Altura mínima: 8 linhas (180px). Pequeno = 1x8, Médio = 1x16, Grande = 2x16 (372px de altura). Essas dimensões mantêm os tamanhos atuais na migração.
- Permitir outras alturas/larguras dentro da área disponível. Limite de altura proposto: 64 linhas (1.524px), largura até o número de colunas. Os atalhos Pequeno/Médio/Grande continuam no menu; tamanho fora desses atalhos aparece como Personalizado.
- Compactação vertical: expandir desloca cards em colisão; reduzir fecha lacunas quando possível. Uma reorganização pode mudar a sequência visual. Atualizar ordem semântica/DOM após concluir o gesto, conforme linha/coluna, com desempate estável por ordem anterior e UUID.
- Escape/pointercancel cancelam toda a prévia, incluindo o deslocamento dos vizinhos. Suprimir o clique após um gesto ativado, também quando cancelado. Persistir apenas a operação concluída, nunca cada frame.
- Toque: preservar rolagem nativa com gesto vertical imediato; long press de 250ms em área não interativa arma arraste, cancelado se houver movimento de rolagem antes disso. Redimensionamento começa diretamente em sua borda/canto. Verificar comportamento real no WebView e em dispositivo emulado, não só eventos sintéticos.
- Teclado: ação Mover no menu ou card focado com Espaço, setas e Escape; não interceptar Espaço de links/botões. Modo Redimensionar acessível pelo menu, setas ajustam unidades, Enter confirma e Escape cancela. Foco não muda o UUID capturado inicialmente.
- Com filtros ativos, bloquear tanto arraste quanto resize: compactar somente um subconjunto poderia reorganizar cards ocultos sem feedback. Explicar e oferecer Limpar filtros na barra existente. Essa restrição substitui a permissão anterior de resize com filtro.

## Escolha da biblioteca

[React Grid Layout](https://github.com/react-grid-layout/react-grid-layout) é o candidato recomendado por combinar grade responsiva, arraste, resize e configuração de exclusão de controles. A documentação atual inclui APIs compostas/headless; confirmar a versão publicada e suas interfaces antes de usar, sem misturar exemplos de versões diferentes.

[Golden Layout](https://github.com/golden-layout/golden-layout) é uma referência de interação, mas seu foco em painéis/janelas não corresponde diretamente ao mural de cards. Não adicionar abas internas, docking, split panes ou janelas destacadas.

A adoção deve passar pelo teste técnico abaixo. Se o componente pronto exigir montar mil cards ou remover silenciosamente itens fora da janela virtualizada, avaliar sua API headless/core. Se nenhuma integração preservar a virtualização e os gestos definidos, conservar o motor atual atrás do mesmo adapter e acrescentar resize. Registrar a decisão antes de implementar a persistência; não manter dois motores ativos nem instalar bibliotecas redundantes.

## Global Constraints

- Nenhuma operação de layout altera status, parent, boardPosition, progress, currentSummary, execução, histórico ou conteúdo de tarefas/notas.
- Preservar perfil/instalação, CAS/revisão, fila de falhas, retry explícito e recuperação após navegação. Sem reset do banco do produto.
- Superfícies sólidas, tokens/ícones existentes, temas claro/escuro e reduced motion. Animação apenas para feedback de reorganização; sem efeitos decorativos.
- Preservar UUIDs arquivados nas preferências para restauração; isso não autoriza exibir cards ausentes/inacessíveis.
- Evitar render React por pixel; usar o mecanismo da biblioteca para deslocamento contínuo e atualizar estado semântico apenas quando mudar uma célula.
- Não alterar o filtro de status recém-movido para a barra dos demais filtros, nem reintroduzir popup de analytics.
- Nenhum arquivo fonte acima de 1.000 linhas. Separar DTO, serviço e repositório nativo; sem persistência em componentes.

## Review Focus

1. Mouseup no mesmo frame do último movimento deve confirmar exatamente o destino mostrado.
2. Link/menu/controle dentro do card não pode perder sua ação por causa de drag ou resize.
3. Mudanças externas durante gesto não podem trocar o card ativo, reintroduzir removidos ou persistir geometria antiga.
4. Mudança de largura, zoom e viewport não pode sobrescrever o layout desktop com a projeção estreita.
5. Falha de gravação e navegação não podem apagar uma alteração pendente ou sobrescrever alteração concorrente de outro card.

## Arquivos e contratos

- Criar `frontend/src/features/board-grid/layout-engine.ts`: adapter puro, testes e política de colisão/compactação. Interface `preview(layout, operation, columns): Layout`; `LayoutItem = {id,x,y,w,h}` com unidades inteiras.
- Criar `surface-interaction.ts` e testes: elegibilidade do alvo, limiar, clique, toque, cancelamento e coordenação entre drag/resize.
- Alterar `grid.tsx`, `gesture.ts`, `layout.ts` e `grid.css`: integração e feedback. Remover lógica substituída, sem manter o antigo e o novo gestor de gesto concorrendo.
- Alterar `order.ts`, `use-preferences.ts`, `frontend/src/state/board-view-preferences.ts` e testes: schema v2 e operações locais, sem quebrar a fila atual.
- Alterar `src/dto/board_preferences.rs`, `src/services/board_preferences.rs` e `src/repositories/board_preferences.rs`: validação/leitura das versões suportadas e gravação atômica; preservar a autorização do comando desktop.
- Alterar os catálogos `boards.en.json`/`boards.pt.json`, README e CHANGELOG; manter documentação do Grid original como histórico e apontar a evolução entregue.

## Task 1: Validar motor e adapter

- [ ] Examinar package.json, licença e peer dependencies da versão candidata publicada. Registrar a versão exata e o comando de instalação; instalar apenas na execução deste plano.
- [ ] Criar harness isolado com tarefas/notas, links reais, botões, três tamanhos e 1.000 summaries. Validar React StrictMode, container resize, toque, cancelamento e auto-scroll.
- [ ] Verificar se todas as geometrias permanecem no modelo enquanto apenas a janela visível e itens focados/em gesto ficam no DOM. Não aceitar truncamento ou reordenação de offscreen cards por ausência de children.
- [ ] Implementar adapter e testes determinísticos: colisão, expansão/redução, compactação, limites, empate e mesma saída para preview/commit.
- [ ] Registrar decisão da biblioteca em `docs/superpowers/plans/2026-12-01-grid-engine-decision.md`, com resultados medidos. Commitalizar o adapter aprovado e sua dependência exata, sem artefato temporário.

## Task 2: Evoluir preferências sem perder layouts

- [ ] Definir schema v2 com `selectedView`, `revision`, `layoutsByColumns` e UUIDs retidos. Cada layout guarda `columns` e itens `{id,x,y,w,h}`; layouts por quantidade de colunas são independentes. A primeira visita a uma largura sem layout deriva uma projeção do layout existente, mas só a interação explícita salva essa variante.
- [ ] Escrever testes de migração v1: aplicar packing atual à ordem conhecida, converter Small/Médio/Grande para 1x8/1x16/2x16, reter tamanhos de UUIDs não visíveis e preservar selectedView. A primeira migração geométrica só ocorre após a enumeração completa e largura medida.
- [ ] Implementar operações `moveCard {id,x,y,columns}` e `resizeCard {id,w,h,columns}`. Em retry de CAS, reaplicar a intenção sobre a versão atual e recalcular a compactação; não reenviar cegamente o mapa de vizinhos de uma versão antiga.
- [ ] Leitura aceita v1/v2; gravação usa v2 após migração válida. Falha na migração conserva v1 intacta. Versão futura desconhecida exibe erro recuperável e não é sobrescrita como layout vazio.
- [ ] Testar IndexedDB e adapter nativo: reopen, duas janelas, isolamento, arquivo indisponível/corrompido, recuperação após navegação e perfis diferentes. Atualização automática de viewport não gera gravações nem invalida preferências de outra largura.

## Task 3: Arraste pela superfície

- [ ] Escrever testes de início permitido/proibido, clique sem deslocamento, botão direito/meio e Ctrl/Cmd+clique em links.
- [ ] Remover alça visual obrigatória e integrar surface interaction ao adapter. Preservar marca da origem, card opaco sob ponteiro e placeholder na posição simulada.
- [ ] Cobrir último movimento + mouseup no mesmo frame, Escape seguido de mouseup, perda de captura, unmount e navegação. Nenhum desses casos deve abrir o card acidentalmente.
- [ ] Preservar o UUID capturado quando foco muda. Em atualização externa, manter gesto se fonte/âncora continuam válidas e recalcular geometria sem placeholder; cancelar se a fonte/destino desaparece. Em mudança estrutural de largura durante o gesto, cancelar com mensagem em vez de confirmar em coordenadas antigas.
- [ ] Testar teclado, long press, scroll normal e auto-scroll estacionário atravessando linhas virtualizadas. Salvar uma única operação após confirmar.

## Task 4: Redimensionamento e reorganização

- [ ] Escrever regressões de crescer/reduzir largura e altura, min/max, presets, vizinhos em cascata, filtros ativos e bordas do painel.
- [ ] Integrar bordas/canto de resize, cursores nativos e tamanho anunciado durante o gesto. Recalcular preview dos vizinhos com o mesmo adapter do commit.
- [ ] Ajustar área de prévia conforme o tamanho, sem ampliar fonte ou inventar conteúdo; título, status e menu permanecem utilizáveis. Não buscar documentos completos para cada card.
- [ ] Implementar alternativa por teclado e presets como atalhos. Preservar foco e scroll, suportar reduced motion e uma coluna em viewport estreita sem sobrescrever layout largo.
- [ ] Testar cancelamento restaurando todos os vizinhos, falha de storage seguida de retry e edição concorrente de tamanho/posição em outro card.

## Task 5: Verificação e entrega

- [ ] Executar testes reais de ponteiro: superfície de tarefa/nota, links e controles, bordas/canto, diagonal, filtros, reload, retorno do editor, Escape e atualizações externas durante gesto.
- [ ] Verificar temas, teclado, touch, zoom de 125%/150%, sidebar aberta/fechada e containers de uma a várias colunas. Conferir DOM/ordem de leitura após compactação.
- [ ] Comparar 109 e 1.000 cards com o baseline: DOM limitado à janela, nenhum UUID perdido, último card alcançável, interações abaixo de 200ms em ambiente sem build concorrente. Medir carregamento da API separadamente da interação; a enumeração sequencial atual de 1.000 cards levou cerca de 39,5s em debug e não deve ser atribuída à biblioteca de layout.
- [ ] Executar Vitest pertinente e suíte completa, `npm run build`, `npm run audit:i18n`, `cargo build --locked`, `cargo test` com bancos isolados e testes do desktop com build embarcado atualizado.
- [ ] Revisão independente da integração e da migração. Atualizar README/CHANGELOG, commitar e apresentar evidências/limitações. Reiniciar o app somente no passo de atualização solicitado, preservando seu perfil.

## Aceite

O usuário arrasta um card pela área livre, redimensiona suas bordas e vê os vizinhos se acomodarem. Links e ações continuam funcionando. O resultado visual é o resultado salvo; reload, navegação e falhas recuperáveis preservam suas escolhas. Kanban e dados do domínio não mudam.

Implementado em 2026-12-01. O adapter usa React Grid Layout 2.3.0 headless; veja [verificação da entrega](2026-12-01-grid-surface-drag-resize-verification.md) para resultados, revisões e limites da validação.
