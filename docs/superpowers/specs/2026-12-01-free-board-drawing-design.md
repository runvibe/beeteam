# Desenhos, formas, conexões e imagens no Livre — especificação

Data: 2026-12-01. Status: proposta para revisão; implementação não iniciada.

## 1. Objetivo e decisões propostas

Transformar o modo Livre em um espaço visual onde desenhos à mão livre, formas, setas, conectores e imagens convivem com textos, notas e tarefas. Reutilizar câmera, grade, seleção acessível e salvamento recuperável; manter Kanban e Auto-organizar independentes. Sem IA, modais de edição ou alterações no estado de execução das tarefas.

O pedido confirma os cinco tipos novos e a coexistência com os três atuais. Os limites, formatos, ferramentas e escolhas técnicas abaixo são propostas do autor, não aprovações anteriores do usuário. Este documento e o plano são entregues juntos conforme solicitado; a implementação depende de um pedido posterior.

Base inspecionada: commit `ebe074f`, `board-grid/free-canvas.tsx`, `free-interaction.ts`, `free-geometry.ts`, `free-preferences.ts`, `board-text/*`, `services/backend/{board_texts,board_text_conversion,files}.rs`, contratos de persistência e transferência. A spec anterior de textos descreve a intenção original; o código atual inclui proteção de rascunhos entre abas e histórico invalidado após mudança de base remota.

### Alternativas

1. **Ampliar o canvas existente — recomendada.** Uma câmera e um controlador de ferramentas; objetos vetoriais renderizados com SVG/DOM e cards mantidos em React. Evita dois históricos concorrentes e mantém os recursos como entidades Bee Team. Custo: implementar geometria e ligação de endpoints com testes próprios.
2. Incorporar um editor completo como superfície principal. Pode oferecer ferramentas prontas, mas exige adaptar cards interativos, persistência, acessibilidade e contratos ao modelo desse editor. Não foi validada a adequação de qualquer biblioteca específica.
3. Desenho em uma superfície separada. Mais isolado, porém não atende à interação espacial com os cards. Descartado.

Não instalar dependência de editor nesta proposta. O renderizador é um adaptador substituível; persistência não aceita snapshots opacos de uma biblioteca.

## 2. Escopo e linguagem visual

Barra compacta exclusiva do Livre: Selecionar, Mão, Texto, Caneta, Formas, Seta, Conector e Imagem; Desfazer/Refazer e zoom permanecem próximos. Formas abre um popover curto com Retângulo, Elipse e Losango. Tooltips, foco e rótulos são traduzidos PT/EN. Ferramenta ativa é identificada por ícone, texto acessível e estado pressionado, não apenas cor.

Toolbar contextual inline: cor, espessura, preenchimento quando aplicável, pontas de linha, ordem visual e excluir. Imagens mostram também descrição alternativa e proporção bloqueada. Em telas estreitas a barra usa uma faixa dentro do board, nunca cobre o objeto em edição. Usar tokens, temas e ícones existentes; seleção com contorno sólido, preview com contorno tracejado e pontos de conexão destacados.

Incluído: seleção individual, criação, movimentação, resize, estilos, exclusão lógica/restauração, autosave, recuperação, undo/redo, upload/drop/paste de imagem, conectores que acompanham seus alvos.

Fora desta entrega: múltipla seleção, grupos, rotação, recorte/filtros de imagem, importação/exportação de arquivos Excalidraw, exportação do canvas como imagem, desenho colaborativo em tempo real/CRDT, borracha parcial, texto dentro de formas, conectores com rótulos e desvio automático de obstáculos. Textos existentes podem ser colocados sobre formas; não criar um segundo editor de texto. Backup portátil do app inclui os novos dados e imagens.

## 3. Gestos e edição

Um único `CanvasToolController` arbitra `select | pan | text | pen | shape | arrow | connector | image`. Nunca dois subsistemas capturam o mesmo pointer. Atalhos só com foco no canvas e fora de inputs, textarea, contenteditable, menus e composição IME: V selecionar, H mão, T texto, P caneta, R retângulo, O elipse, L seta, C conector. Imagem usa botão/seletor nativo; não requer permissão de leitura genérica da área de transferência.

- Selecionar é o padrão. Espaço pressionado inicia pan temporário fora de editores; soltar restaura a ferramenta. Escape cancela criação/gesto e restaura a geometria anterior, depois desmarca seleção. Delete/Backspace exclui somente objeto selecionado e nunca conteúdo de um editor.
- Na seleção, formas, linhas, traços e imagens são arrastáveis pelo corpo; textos/notas/tarefas preservam a alça superior e os links/seleção do corpo. A ferramenta de desenho captura o espaço do canvas, inclusive sobre objetos; controles e toolbar ficam fora da captura. Um cursor distinto evita confundir desenhar sobre um card com abri-lo.
- Pointer capture mantém o gesto fora do objeto. `pointercancel`, perda de janela e Escape cancelam o gesto incompleto, sem gravar uma transformação parcial. Para caneta, um traço incompleto recuperado de crash aparece como rascunho, nunca é publicado automaticamente.
- Ferramentas de forma, seta e conector voltam a Selecionar após criação. Caneta permanece ativa até troca explícita. Toque usa a ferramenta selecionada; dois dedos fazem pan/zoom e cancelam gesto de criação pendente antes de mudar a câmera. Caneta digital usa pressão; mouse/toque usam pressão constante.
- Movimentação e resize exibem o próprio objeto e contorno de destino em tempo real. Um gesto confirmado é um comando; não há request por pointermove. Snap de 12 px para frames e endpoints livres; amostras de caneta não são encaixadas na grade. Nada compacta ou desloca vizinhos.
- Setas direcionais movem o objeto selecionado 12 px; Shift+seta, 120 px. Toolbar oferece largura/altura para resize pelo teclado. Endpoints têm controles acessíveis para alternar origem/destino e selecionar um alvo da lista do mesmo board; não exigir precisão de mouse para ligar objetos.
- Duplo clique no fundo cria texto apenas em Selecionar; nas demais ferramentas não dispara o editor. Não alterar o editor moderno de notas.

## 4. Geometria, estilos e renderização

Coordenadas de mundo finitas em [-999996, 999996]; z inteiro entre 0 e 2^53-1. Zoom atual preservado: 0.00001 a 2. Frames dos novos objetos entre 12 e 9600 px por dimensão, múltiplos de 12; limites de textos e cards existentes não mudam. Todo ponto transformado deve continuar dentro do domínio de coordenadas.

Estilo fechado: cores `default | muted | accent | red | amber | green | blue`; largura de traço 1/2/4/8 px de mundo; preenchimento `none` ou uma dessas cores, opacidade 0.15/0.4/1; linha solid/dashed; pontas none/arrow. Não persistir CSS, HTML, SVG arbitrário ou URLs de execução. Retângulo de canto reto, elipse e losango; sem rotação nesta versão.

**Caneta:** samples locais `[x,y,pressure]`, pressão normalizada 0..1, máximo 8192 samples e 512 KiB UTF-8 por documento JSON; máximo 9600 px por dimensão do bounding box. Uma marca pontual é um traço válido e visível. Capturar samples coalescidos quando disponíveis, filtrando duplicatas; simplificação determinística com erro máximo de 0.5 px de mundo e versão de renderização `1`. Ao atingir limite, finalizar o segmento e avisar, sem descartar silenciosamente pontos ou continuar uma gravação ilimitada. Resize transforma o frame e a geometria derivada, sem reamostrar e sem ampliar a largura-base do traço. Persistir geometria, não bitmap do desenho.

**Linhas:** Seta é uma linha livre, nunca cria vínculo automaticamente. Conector pode ter cada endpoint livre ou ligado. Ambos usam rota `straight | elbow`; elbow é uma rota ortogonal determinística por pontos intermediários calculados, sem evitar obstáculos. No primeiro release não editar bends manualmente. Seta padrão tem ponta no destino; conector padrão também, podendo remover/inverter/adicionar ponta pela toolbar. Um clique sem deslocamento em linha/forma não cria objeto; exigir distância de tela >= 6 px antes de aplicar snap.

**Camadas:** manter ordenação comum `(z, kind, id)` com cards/textos; cada objeto SVG tem um host posicionado no mesmo contexto de empilhamento, evitando uma única camada SVG sempre por cima dos cards. Trazer à frente/atrás modifica só o objeto selecionado; z saturado desabilita a operação com aviso, sem overflow ou renumeração global. Hit-test das linhas usa tolerância mínima de 8 px de tela, independente do zoom, sem interceptar o board inteiro.

Fit considera objetos ativos, bounds de traços/linhas e imagens após enumeração completa. Culling de linhas usa o caminho resolvido, inclusive quando endpoints estão fora da viewport. Foco/edição/gesto permanecem montados. Renderização distante usa geometria simplificada; nenhum editor por objeto e nenhuma imagem full-size fora da viewport. Seleção é navegável por lista acessível de objetos visíveis; descrições distinguem tipo, cor e texto alternativo.

## 5. Conectores e recursos existentes

`Endpoint = {kind:'free', point:{x,y}} | {kind:'bound', target:{kind:'task'|'note'|'text'|'shape'|'image', id:UUIDv7}, anchor:{side:'top'|'right'|'bottom'|'left', offset:0..1}, fallback:{x,y}}`.

Não ligar a traços nem a outras linhas/conectores nesta versão; isso elimina ciclos geométricos. Ambos os alvos devem existir no mesmo board ao criar/religar. Autoconexão ao mesmo objeto é rejeitada. Quando a ponta se aproxima até 12 px de tela de uma borda elegível, mostrar porta, alvo e preview da ligação; só o release confirma. Alt permite terminar livre mesmo perto de alvo.

Posições de notas/tarefas são locais por perfil, enquanto frame de textos e novos objetos pertence ao banco. Resolver endpoints a cada render usando o frame atual daquele perfil; mover/redimensionar o alvo altera o caminho visual sem escrever o conector ou outro perfil. Um segundo perfil pode ver outra rota; vínculo e âncora continuam iguais. `fallback` é a posição na última ligação explícita, não uma sincronização disfarçada do layout de cards.

- Alvo filtrado: ocultar o conector inteiro e informar quantas conexões foram ocultadas pelos filtros; não mostrar uma ligação falsa a espaço vazio. Não confundir alvo fora da viewport com alvo filtrado: usar o layout completo para resolver sua borda.
- Alvo ainda carregando: aguardar resolver e manter placeholder de carregamento, sem classificar como excluído. Fit fica indisponível enquanto coleções necessárias estiverem incompletas.
- Alvo excluído ou arquivado: preservar vínculo e mostrar ponta solta no fallback, tracejada, com aviso e ação Religar/Desvincular. Não apagar em cascata nem ressuscitar o alvo. Restaurar o mesmo ID resolve novamente. Transferência permite vínculo a tombstone do mesmo board, nunca a recurso inexistente ou de outro board. Referência inexistente/cross-board é corrupção ou incompatibilidade, não um estado válido de lifecycle: a UI mostra o fallback com erro de integridade e permite desvincular, mas importação/exportação deve falhar explicitamente até reparo. Esta entrega não introduz movimento de recursos entre boards; uma futura operação desse tipo precisará tratar vínculos atomicamente antes de mudar o boardId.
- Texto convertido em nota: resolver o endpoint pelo `convertedNoteId` público enquanto a conversão estiver ativa e a nota existir; manter a referência original ao texto. Desfazer a conversão volta à âncora no texto sem reescrever conectores. Se a nota foi excluída, usar estado de vínculo indisponível, sem seguir outro recurso por aproximação.
- Alterar status/coluna não altera vínculo, hierarquia, execução, `currentSummary` nem a ordem mista. Somente o layout Livre local e filtros determinam a posição/apresentação.

## 6. Imagens e recuperação de bytes

Entrada por seletor nativo, drop de arquivos sobre o canvas ou paste de `ClipboardEvent.clipboardData.files` quando o foco não está num editor. Até 10 imagens por gesto; cada arquivo vira um comando/resultado independente com progresso próprio. Drop posiciona no cursor; paste/botão no centro; offsets de 24 px evitam sobreposição exata inicial. Não auto-organizar os objetos existentes.

Aceitar PNG, JPEG e WebP estáticos, até 10 MiB de upload, 8192 px por dimensão e 16 milhões de pixels. Conferir assinatura e decodificação no servidor; rejeitar SVG, GIF, animação, arquivos malformados e tipos divergentes. Decodificação limitada a 128 MiB. Aplicar orientação, preservar alpha quando houver e reencodar para formato raster canônico sem metadados; blob resultante até 20 MiB. Falhas retornam erro por arquivo sem criar objeto vazio. Não importar imagens por URL remota, data URL ou caminhos locais fornecidos por MCP.

Imagem tem `assetId` imutável, dimensões naturais, frame e `alt` de até 2048 bytes UTF-8, sem U+0000. Criar com maior dimensão visual até 480 px, proporção natural e frame arredondado à grade. Resize mantém proporção por padrão, admitindo erro de até 12 px pelo snap; destravar é opção explícita. Sem substituição do conteúdo do asset neste escopo: remover/adicionar outra imagem é reversível.

Salvar arquivo original em rascunho binário local antes de upload, junto com SHA-256 e envelope imutável. Browser usa IndexedDB Blob; desktop usa repositório local com gravação atômica e escopo do perfil, sem base64 em localStorage/JSON de texto. Quota proposta de drafts binários: 100 MiB por perfil; recusar nova entrada antes de exceder, sem eliminar pendências antigas. Verificar espaço/erro de escrita e não anunciar recuperação se bytes só existem em memória.

Upload cria asset, blob canônico e objeto de imagem em uma única transação de domínio/idempotência. Timeout após commit repete metadata+bytes+key originais; não gera segunda imagem. Bytes locais só são removidos após confirmação durável do resultado. Thumbnail derivada até 512 px; armazenar junto ao asset e retornar sob demanda, sem decodificar original a cada listagem. Conteúdo servido same-origin, MIME verificado e `nosniff`; não embutir bytes em summaries ou histórico.

Exclusão lógica da imagem retém asset/blobs para undo, replay e transferência; não copiar o comportamento atual de remoção definitiva de anexo. Coleta física fica fora desta entrega. Custo explícito: imagens excluídas continuam consumindo armazenamento.

## 7. Domínio, API e persistência

Novo `BoardObject` separado de `BoardText`, Task e Note: `{id,boardId,kind:'stroke'|'shape'|'arrow'|'connector'|'image',geometry,style,version,createdAt,updatedAt,createdBy,updatedBy,deletedAt}`. Kind imutável; union discriminada e campos desconhecidos rejeitados. Geometry contém frame+samples, frame+shape, endpoints+route+z ou frame+assetId+alt conforme kind. Imagens só nascem pelo upload; updates não trocam assetId. `BoardAsset` tem boardId, contentId, thumbnailContentId, hash, MIME, dimensões e tamanhos; referências de imagem devem ser do mesmo board.

Tabelas `board_objects` e `board_assets`, índices board/state/id; migrations independentes SQLite/PostgreSQL. `route -> dto -> service -> repository`; serviços recebem interfaces, nunca drivers. Reutilizar `ResourceStore/TransactionStore/ChangeSource` e blobs do UnitOfWork; adapter de assets não pode apagar blob referenciado por tombstone/replay. Leituras usam snapshots somente leitura com filtros/ordem/paginação no banco, sem global write lock.

HTTP proposto, correspondente MCP, todos passando pelas mesmas validações:

| HTTP | Operação MCP | Resultado |
|---|---|---|
| GET /api/v2/boards/{boardId}/objects | listBoardObjects | página de summaries |
| POST /api/v2/boards/{boardId}/objects | createBoardObject | objeto vetorial completo |
| GET /api/v2/board-objects/{objectId} | getBoardObject | documento completo |
| PATCH /api/v2/board-objects/{objectId} | updateBoardObject | documento completo |
| DELETE /api/v2/board-objects/{objectId} | deleteBoardObject | tombstone |
| POST /api/v2/board-objects/{objectId}/restore | restoreBoardObject | mesmo ID ativo |
| POST /api/v2/boards/{boardId}/object-images | createBoardImage | objeto + metadata asset |
| GET /api/v2/board-assets/{assetId}/content | downloadBoardAsset | bytes originais canônicos |
| GET /api/v2/board-assets/{assetId}/thumbnail | downloadBoardAssetThumbnail | bytes thumbnail |

Listar 100 por padrão/500 máximo, estados active/deleted/all e UUID ascendente. Summary inclui geometria compacta, estilo, versões e metadata de asset; traço usa preview simplificado de no máximo 128 samples, marcado truncado. Nunca editar/salvar preview como documento completo. Linhas retornam endpoints para resolução local; frames de cards não entram na resposta.

Mutações usam UUIDv7 de idempotência e expectedVersion nos recursos existentes. Upload usa chave única e contrato binário atual de HTTP/MCP: adaptar multipart/attachment sem permitir caminhos arbitrários; representações base64 de transporte devem ser limitadas ao equivalente de 10 MiB decodificados. Metadata e arquivo pertencem ao mesmo fingerprint de replay. Downloads são leituras e não entram no write lock. Capability `boards.free-drawing`; registrar catálogo gerado, OpenAPI e tipos.

Board arquivado é somente leitura, excluído retorna not_found; ator é metadata, não autenticação. Preservar validação de origem/peer quando aplicável. Nenhuma operação inicia inferência ou cria tarefas automaticamente.

## 8. Autosave, histórico e falhas

Generalizar infraestrutura compartilhada de textos e objetos, sem reescrever seus contratos públicos. Uma lease de edição por perfil/board/aba para textos e objetos; não criar duas leases que bloqueiem a mesma janela. Aba secundária somente leitura até a proprietária fechar, incluindo navegação. Native mantém a janela única e armazenamento por instalação.

Drafts novos usam discriminador `board-object`, distinto de `board-text` e nota. Controller persiste buffer/envelope antes de request; debounce de 600 ms para propriedades editáveis, commit no fim de gesto para geometria. Durante traço, checkpoint local incremental a cada 500 ms e ao release; não enviar traço incompleto ao servidor. Recuperação de checkpoint oferece Continuar/Salvar segmento/Descartar inline. Limite de durabilidade anunciado é o último checkpoint confirmado.

Estados: Salvando, Salvo, Salvo neste dispositivo · aguardando conexão, Falha local, Conflito. Erro de quota/IO mantém memória e protege saída; resultados incertos só são resolvidos pelo mesmo envelope. Revisões seguintes esperam confirmação. Remoto novo atualiza objeto limpo; objeto sujo conserva base/buffer e exige comparação inline. Aceitar remoto invalida somente histórico daquele recurso; nunca desfazer sobre a nova base silenciosamente.

Histórico único de **textos e objetos gráficos** por board/sessão, máximo 100 comandos ou 8 MiB de metadata/snapshots. Cada traço, criação de forma/linha/imagem, vínculo/desvínculo, gesto, mudança de estilo, exclusão/restauração e conversão de texto participa na ordem em que foi confirmado localmente. Não incluir bytes de imagem, câmera, filtros, movimentos/status de cards ou edição interna de notas. Operações grandes continuam undoáveis porque referência de asset é pequena; tombstones preservam bytes.

Reservar uma sequência local por board na admissão de cada ação; confirmações fora de ordem não reordenam o histórico. Undo aguarda resolver operações anteriores pendentes antes de escolher o topo. Adaptar o histórico existente de textos através de uma interface de comando, preservando agrupamento de digitação, IME, seleção e recibos de conversão. Enquanto undo/redo está pendente, impedir comandos concorrentes; replay tardio entra uma única vez no histórico. Undo de imagem elimina logicamente só o objeto; redo restaura o mesmo ID/asset. Undo de delete de alvo recupera conexões pela identidade. Falha/version conflict mantém pilhas e dados, com aviso; nunca compensar parcialmente outro recurso sem transação.

## 9. Transferência e compatibilidade

Formato de exportação 4: inventários de board_objects e board_assets, blobs canônicos/thumbnails, drafts não incluídos (continuam locais), vínculos e envelopes/replay originais. Importar formatos 1/2/3 como coleções novas vazias; não inferir objetos de snapshots de bibliotecas. Validar tipos, limites, hashes, board das referências, tombstones e alvos de conectores antes de restore. Qualquer objeto/asset real torna destino não vazio. Não relaxar seed HQ, empty-destination-only, locks, cancelamento ou marcador de commit.

App antigo não deve interpretar formato 4 como 3. App novo conectado a servidor sem capability conserva o Livre atual e informa indisponibilidade das ferramentas novas; nunca some com textos existentes por faltar capability nova. Nenhuma migração move ou reseta layout de cards, ordens Kanban ou banco do usuário.

## 10. Aceitação e riscos explícitos

- Mouse, toque e caneta: desenhar por cima/entre cards, cancelar gesto, mudar ferramenta, pan/zoom e editar links/textos sem captura incorreta.
- Linhas acompanham movimento/resize de todos os alvos elegíveis, em dois perfis com layouts diferentes; filtro, culling, exclusão, conversão/desconversão e reload preservam vínculos.
- Offline/reload recupera traço e imagem sem duplicação; resultado perdido de upload/create/update/delete/undo é replayado com a mesma chave; quota insuficiente nunca aparece como salvo.
- Testes SQLite e PostgreSQL >=18 isolados, HTTP/MCP equivalentes, e transferência nos quatro pares de drivers, incluindo formatos antigos, blobs faltantes e cancelamento. Limitação de ambiente deve ser reportada, não convertida em aprovação.
- Fixture: 1000 cards + 1000 textos + 1000 objetos (400 formas, 300 conexões, 200 traços de 4096 pontos, 100 imagens). Abertura não busca geometria completa nem originais fora da viewport; no máximo 8 downloads de thumbnail simultâneos. Registrar hardware/viewport/zoom; alvo de gesto p95 <= 32 ms por frame e nenhuma tarefa > 100 ms durante arraste sustentado, após carga inicial. Fit distante usa previews leves; não criar milhares de textareas.
- Regressões obrigatórias: ordem mista, manuseio pela alça, conversão de texto, seleção/caret/IME, lease entre abas, Auto/Livre independentes e corpo de cards com links.
- Builds frontend/root/desktop, testes, auditoria i18n, README e CHANGELOG; restart somente quando solicitado. Aceitação humana permanece separada do build.

Riscos aceitos na proposta: desenho nativo requer mais trabalho de interação; conectores podem ter rotas distintas por perfil; não há auto-routing de obstáculos; retenção de blobs excluídos aumenta armazenamento; histórico não desfaz cards; sem múltipla seleção neste primeiro conjunto. São limites de produto visíveis para revisão, não detalhes escondidos para o implementador.

## 11. Revisão de viabilidade

Leitura independente do documento identificou uma ambiguidade entre referência fora do board e validação de transferência. Resolvida distinguindo lifecycle válido (exclusão lógica no mesmo board) de erro de integridade (referência inexistente/cross-board). Não houve outras perguntas materiais sobre bytes locais, HTTP/MCP, layouts por perfil ou histórico. Decisões propostas pelo autor continuam sujeitas à revisão do usuário; nenhum código foi implementado.
