# Arquivamento e exclusão de conversas

Status: implementação autorizada pelo usuário após a revisão do plano; validação registrada no relatório de entrega.
Data: 2026-11-30.
Base inspecionada: `codephi-atualizacao-da-branch`, commit `c80b0f8`.

## Objetivo e escopo

Permitir organizar as conversas do Bee Team arquivando as que não precisam ficar na lista principal. Disponibilizar uma seção **Configurações → Conversas arquivadas** para consultar, restaurar ou excluir conversas arquivadas.

O usuário solicitou arquivamento e uma seção de configurações para remoção. Restauração, bloqueios durante execução e a semântica de exclusão abaixo integram a especificação revisada que o usuário autorizou implementar.

Abranger conversas integradas de texto e voz armazenadas em `managed_conversations`, tanto de equipes quanto conversas diretas com agentes. Não alterar referências externas (`chat_references`), chats legados em `leader_chats`, tarefas ou sessões pertencentes ao Codex Desktop.

Conversas canônicas de tarefas (`canonical == true`) ficam fora deste gerenciamento: são parte do histórico operacional e podem receber notificações automaticamente. A API deve rejeitar seu arquivamento e exclusão; a UI não oferece essas ações. Conversas diretas com `taskId`, mas não canônicas, continuam elegíveis, preservando todos os registros da tarefa.

## Situação atual

- `managed_agents/writes.rs` permite alterar título e quadro, mas não oferece o ciclo de arquivamento/exclusão.
- `Record` já contém `archived_at`, `deleted_at` e versão; não é necessário começar criando outra tabela de conversas.
- `sessions.rs` e os dois `managed_agent_reads.rs` implementam listagem paginada em banco; a listagem global atual é restrita a conversas com equipe.
- `prepare_conversation.rs` é compartilhado por envio de texto e histórico de voz. Valida instalação e geração da configuração, que devem continuar válidas após uma restauração.
- `sessions-sidebar.tsx` é a lista principal de sessões. As configurações globais são compostas atualmente por `DataTransferSettings`, em `data-transfer.tsx`.

## Abordagens

1. Ocultação local no frontend: simples, mas não persiste entre clientes e permite continuar enviando pela API. Descartada.
2. Estado persistido e exclusão lógica no Bee Team: reutiliza o modelo existente, preserva referências e permite transações/idempotência. **Proposta adotada neste documento.**
3. Purga física e exclusão no provider: envolve arquivos, replays, backups e API do Codex; amplia o escopo sem necessidade para organizar a interface. Fora desta entrega.

Nenhuma abordagem foi selecionada explicitamente pelo usuário; o pedido atual é produzir a spec e o plano para revisão.

## Fluxo de interface

### Arquivar

- Incluir **Arquivar conversa** no menu de cada conversa elegível da lista de sessões e no menu do chat aberto. Incluir também a ação no histórico de conversas diretas dos agentes.
- Depois da confirmação do servidor, retirar a conversa de todas as listas ativas. Se estiver selecionada, fechar sua seleção e apresentar o estado de nova conversa, sem enviar mensagem ou escolher outra conversa automaticamente.
- Arquivar não exige confirmação destrutiva; apresentar feedback com ação **Desfazer**, que usa a operação de restauração.
- Com rascunho local não enviado, pedir confirmação antes de descartar esse rascunho. Cancelar preserva rascunho e seleção.
- Execução em andamento, aprovação pendente, resultado incerto ou captura de voz ativa impedem a ação. Não cancelar trabalho implicitamente.

### Configurações

- Adicionar entrada **Conversas arquivadas** às configurações globais, independente de exportação/importação estar habilitada.
- Abrir uma tela/dialog próprio com paginação incremental, estados de carregamento, erro com tentar novamente e lista vazia.
- Listar título, agente, equipe quando houver e data de arquivamento. Incluir conversas sem equipe e conversas de agentes/equipes arquivados; usar rótulos de fallback se o contexto não estiver disponível.
- Ordenar por arquivamento mais recente, com UUID como desempate. Página padrão de 50, máximo de 100 itens.
- **Consultar** abre o histórico em modo somente leitura. Não oferece envio, voz, edição de título/quadro ou recuperação de arquivos que escreva novos dados.
- **Restaurar** devolve a conversa às listas ativas sem mudar IDs, mensagens, provider thread, geração ou instalação. Não a seleciona nem envia nada automaticamente.
- Restauração não promete retomada: configuração antiga, instalação diferente ou contexto inválido continuam impondo suas restrições existentes.
- **Excluir conversa** abre confirmação identificando o título e explicando: “Esta conversa será removida do Bee Team e não poderá ser restaurada pelo app. A sessão no Codex e os arquivos no disco não serão excluídos.” Tradução inglesa equivalente é obrigatória.
- Exclusão individual nesta entrega; excluir todas, seleção em lote, retenção automática e pesquisa global ficam fora do escopo.
- Suportar teclado, leitor de tela, foco de retorno e telas estreitas. Desabilitar ações enquanto a respectiva mutação está pendente.

## Estados e regras de domínio

| Estado | Representação | Operações permitidas |
| --- | --- | --- |
| Ativa | `archivedAt = null`, `deletedAt = null` | Uso atual e arquivar |
| Arquivada | `archivedAt != null`, `deletedAt = null` | Consultar, restaurar, excluir |
| Excluída | `deletedAt != null` | Nenhuma operação nova de produto |

Usar a UnitOfWork serializada existente. A validação de versão, elegibilidade, estado dos pedidos e mudança de estado ocorre atomicamente com o replay da mutação.

Bloquear arquivamento e exclusão se qualquer pedido da conversa não estiver em `completed`, `failed` ou `cancelled`, ou se existir aprovação pendente. Isso inclui `queued`, `preparing`, `running`, `awaiting_approval` e `uncertain`; estados desconhecidos também bloqueiam. Usar `conversation_busy`. Estado incerto exige reconciliação explícita; nunca reenviar inferência.

Rejeitar envio de texto, persistência de voz e mutações auxiliares em conversa arquivada com `conversation_archived`. Uma exclusão só pode partir de conversa arquivada (`conversation_not_archived`). Conversas canônicas usam `conversation_protected`. Recursos excluídos retornam `not_found` nas leituras e novas mutações.

Repetição com a mesma chave e payload devolve o replay original. Nova chave para arquivar uma conversa já arquivada ou restaurar uma ativa é um no-op, depois de validar a versão; não altera timestamps nem versão. Payload diferente com a mesma chave mantém o conflito existente. Excluir novamente com outra chave retorna `not_found`.

O serviço precisa revalidar essas regras em todos os produtores: envio HTTP/MCP, voz, recuperação de arquivos, dispatcher e reconciliação. Uma corrida envio/arquivamento é resolvida pela mesma transação: se o pedido vence, arquivar é bloqueado; se arquivar vence, envio é rejeitado.

Voz exige também uma reserva compartilhada no backend: o `VoiceService` atual mantém gravações em memória, e uma chamada ativa pode não possuir pedido em `managed_requests`. Introduzir um coordenador de ciclo de vida por conversa, compartilhado entre VoiceService e ManagedAgentService. A ordem de locks é sempre coordenador → UnitOfWork. Preparar/iniciar voz reserva a conversa antes da chamada ao provider, sem manter transação aberta durante I/O externo; arquivar/excluir consulta a reserva sob o mesmo coordenador. Liberar a reserva apenas após falha conhecida sem sessão iniciada ou encerramento confirmado com flush final persistido. Resultado incerto de encerramento mantém a reserva e exige reconciliação explícita, sem TTL que libere uma chamada ainda ativa. A UI também bloqueia a ação localmente, mas a proteção entre clientes e MCP pertence ao serviço. A reserva acompanha a sessão em memória do runtime atual; não introduzir retomada de voz após reinício. Após reinício, uma sessão de voz antiga não pode voltar a gravar nem ser reassociada implicitamente.

## Semântica de exclusão e retenção

“Excluir” significa exclusão lógica e irreversível pela interface do Bee Team, não apagamento físico seguro. O registro recebe `deleted_at`; mensagens, pedidos, aprovações, eventos, metadados de arquivos e replays permanecem armazenados para integridade, auditoria e compatibilidade. Não prometer liberação de espaço.

Todas as leituras e acessos diretos de filhos devem conferir que a conversa pai não está excluída: mensagens, snapshot de pedido, eventos/SSE, imagens, downloads e previews. As listagens de pedidos/aprovações também não devem expor filhos excluídos. Um SSE aberto deve terminar quando detectar a exclusão, sem novos conteúdos. Dados já entregues ao cliente não podem ser revogados.

Replays históricos conservam o comportamento contratual existente, inclusive snapshots de respostas anteriores; são exceção documentada à ocultação em leituras novas. Não reescrever nem apagar replays antigos. Os consumidores frontend não devem reinserir a conversa nas listas por um replay antigo.

Não remover tarefas, comentários, sínteses, referências de agentes, arquivos do workspace ou sessões do provider. Não executar chamadas Codex para arquivar, restaurar ou excluir.

Transferência portátil deve preservar timestamps de arquivamento/exclusão, dados retidos e replays. Importar um snapshot posterior à exclusão não deve ressuscitar a conversa. Um backup anterior à exclusão pode conter a versão antiga; não há garantia de apagamento de backups.

## Contratos propostos

Preservar os endpoints atuais e adicionar:

| HTTP | Operação de serviço | MCP |
| --- | --- | --- |
| `POST /api/v2/agent-conversations/{conversationId}/archive` | `managed:archive-conversation` | `archiveManagedConversation` |
| `POST /api/v2/agent-conversations/{conversationId}/restore` | `managed:restore-conversation` | `restoreManagedConversation` |
| `DELETE /api/v2/agent-conversations/{conversationId}` | `managed:delete-conversation` | `deleteManagedConversation` |
| `GET /api/v2/archived-agent-conversations` | `managed:archived-conversations` | `listArchivedManagedConversations` |

Mutações seguem o envelope atual de actor metadata, versão esperada e idempotência, incluindo formato HTTP e MCP já existentes; não criar mecanismo paralelo. Archive/restore retornam a representação atualizada. Delete retorna `{id, deletedAt, version}` no envelope de sucesso existente. IDs são UUIDv7, não slugs.

Listagem arquivada retorna `{items, nextCursor}`, aceita `limit` e `cursor` e usa cursor versionado vinculado à ordenação `(archived_at DESC, id DESC)`. Cursor inválido ou de outra listagem é rejeitado. Não modificar o cursor legado das listas ativas. Filtrar no banco antes do limite; nunca carregar todos os recursos para paginar em memória.

Leituras diretas de conversa arquivada e seu histórico continuam disponíveis. Listas ativas por agente e por equipe passam a excluir arquivadas por padrão. A nova listagem arquivada cobre todos os agentes, independentemente de equipe e instalação, preservando os limites existentes de execução por instalação.

Publicar a capability aditiva `conversations.archive` no mecanismo de descoberta existente. A UI só habilita essas ações quando a capability estiver presente; backend antigo mantém sua experiência atual, sem fallback de ocultação local.

## Arquitetura e persistência

- DTOs validam entradas, estados de listagem e cursores; nenhuma regra de persistência.
- Rotas HTTP e MCP adaptam o mesmo serviço, sem acesso a pools ou adapters concretos.
- Serviço dedicado de ciclo de vida decide transições e bloqueios usando `ResourceStore/TransactionStore`; repositórios executam consultas e persistência.
- SQLite e PostgreSQL mantêm snapshots de leitura e writes serializados atuais. Usar parâmetros vinculados; preferir macros SQLx onde suportadas pelo desenho existente.
- Reutilizar `archived_at`/`deleted_at`; não editar migrações aplicadas. Se índices adicionais forem necessários, criar novas migrações independentes em cada driver.
- Preservar fronteira loopback/origin nas mutações HTTP/MCP. Actor metadata não é autenticação; não adicionar restrição de líder.
- Nenhum arquivo fonte pode atingir 1000 linhas; dividir módulos crescentes por responsabilidade.

## Critérios de aceitação

1. Arquivar remove a conversa das listas ativas após reiniciar o app; o histórico segue disponível nas configurações.
2. Restaurar preserva IDs e histórico sem iniciar provider; excluir só funciona para arquivadas elegíveis.
3. Conversas diretas, de equipes, antigas e de contexto arquivado aparecem corretamente na seção arquivada.
4. Trabalho em andamento/incerto, aprovações pendentes e conversas canônicas são protegidos no serviço, inclusive via MCP.
5. Texto, voz e acessos a filhos obedecem ao estado da conversa, mesmo usando URLs/IDs antigos.
6. Versão, idempotência, rollback, concorrência e snapshot de leitura têm paridade nos dois drivers e em HTTP/MCP.
7. UI funciona em português/inglês, teclado e mobile; falhas não removem itens antecipadamente nem perdem rascunhos sem confirmação.
8. Transferência nos quatro pares de drivers preserva os estados; nenhuma chamada ao provider ou exclusão de arquivo é causada por estas ações.

## Limites desta entrega documental

Esta spec e o plano associado não implementam o recurso, não migram bancos e não modificam a instância em execução. A exclusão lógica local e a proteção das conversas canônicas são propostas explícitas para revisão antes da implementação.
