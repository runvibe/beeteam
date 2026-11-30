# Entrega: arquivamento de conversas

Branch: `codephi-atualizacao-da-branch`. Base da implementação: `94b0b96`.

## Comportamento

- Menu de conversa com arquivamento, confirmação de descarte de rascunho e Desfazer.
- Configurações → Conversas arquivadas: paginação, histórico somente leitura, restauração e exclusão individual confirmada; português e inglês.
- Conversas canônicas de tarefas protegidas; trabalho pendente, resultado incerto, aprovação pendente e voz ativa impedem arquivamento/exclusão.
- Exclusão lógica: filhos ficam inacessíveis em novas leituras, inclusive arquivos, imagens, pedidos, eventos e cache de voz. Filhos, arquivos, threads do provider e respostas históricas de idempotência continuam retidos.
- HTTP/MCP compartilham políticas, versões e replays; organização funciona sem provider, mantendo a restrição de acesso local em ambos os protocolos.
- Reservas de voz cobrem o início e o encerramento. A conclusão do provider aciona o flush mesmo sem navegador; eventos não expiram antes da persistência. Fechamento incerto não libera a reserva.

## Validação

| Verificação | Resultado |
| --- | --- |
| Contratos OpenAPI/MCP e TypeScript gerado | 23 operações HTTP, 19 ferramentas, 45 fixtures aprovadas |
| Build Rust com MCP | Aprovado |
| Frontend completo | 200 arquivos, 1.138 testes aprovados |
| Build frontend e auditoria i18n | Aprovados; nenhuma tradução pendente ou exceção obsoleta |
| Regressões de revisão | Falhas reproduzidas antes das correções; lifecycle, visibilidade, voz, adapter de voz e transferência aprovados em execuções focadas |
| SQLite completo | 394 testes aprovados; nenhuma falha ou teste ignorado |
| PostgreSQL 18 completo | 394 testes aprovados; nenhuma falha ou teste ignorado |
| Transferência | Os quatro pares SQLite/PostgreSQL aprovados, incluindo paginação após importação e preservação de estados/filhos |
| UI em navegador isolado | Arquivar, Desfazer, configurações, leitura, cancelamento/exclusão confirmada, Escape/foco e largura 390px aprovados |
| Reinício isolado | A conversa removida continuou retornando 404 |

PostgreSQL isolado em container próprio, sem uso de banco de produto. A interface foi validada com fixtures sem inferência e com o backend sem provider configurado. O app desktop do usuário permaneceu aberto com sua versão anterior. O teste visual cobriu navegador em larguras de desktop e celular, não uma atualização do executável desktop instalado.

## Decisões de implementação

1. Manter a branch/checkout escolhidos pelo usuário e preservar o plano desktop não rastreado. Custo: não há um worktree separado para esta alteração.
2. Usar Cargo com um job após falta de memória observada na compilação paralela. Custo: validação mais demorada.
3. Consolidar contratos, serviços, interface e testes em um commit de funcionalidade revisado. Custo: histórico menos granular que os cinco commits sugeridos no plano.
4. Preservar a grafia de timestamps importados e comparar instantes RFC3339 por collation no adapter SQLite. O EXPLAIN da consulta arquivada usa scan do índice existente e ordenação temporária; nenhum índice/migração novo foi introduzido. Custo: a ordenação de históricos grandes continua dependente do volume, embora filtragem, paginação e limite de retorno ocorram no banco.

Os cenários previstos no plano foram agrupados em testes de ciclo completo e testes focados de concorrência/visibilidade, em vez de exigir um arquivo ou função para cada nome ilustrativo. A revisão independente cobriu transporte local, timestamps transferidos, finalização de voz, filhos excluídos, ausência de inferência, seleção de conversa e idempotência após timeout. As falhas relevantes foram corrigidas e cobertas por regressões que falharam antes da correção.

## Limites e pendências

- Exclusão não é purga física nem limpeza de disco. Backups anteriores podem conter estados anteriores.
- Não houve inferência real para validar a funcionalidade; o adapter de voz foi validado com protocolo local simulado.
- A revisão automática bloqueou uma verificação adicional que combinava arquivamento e reinício da instância de teste, sem detalhar o motivo. A verificação extra de arquivamento seguida de reinício não foi executada; persistência também é coberta pelos testes de banco/transferência.
- A revisão automática também bloqueou a remoção do diretório temporário `.local/conversation-archive`, sem detalhar o motivo. Os arquivos de evidência permaneceram locais e ignorados pelo Git. A instância de teste, Vite e o container PostgreSQL de teste foram encerrados.
- Menor, adiado: normalização de formatação nos arquivos de chat/sidebar ampliou o diff. Foi preservada após revisão; não altera o comportamento.
- Não houve merge, publicação de release ou atualização do app ativo.

## Contexto preparado para PR

Título: `Archive conversations and manage archived history from settings`.

Add conversation archiving with Undo and a settings view for read-only history, restoration and confirmed removal. Protect canonical task history and pending work, preserve provider sessions/files/replays, and enforce the same lifecycle and direct-local boundary over HTTP and MCP, including installations without a configured provider.

Validation covers SQLite and PostgreSQL 18, all four portable-transfer driver pairs, frontend tests/build/i18n and browser checks at desktop/mobile widths. Removal is logical; this change does not purge stored history or external files. Full counts and limits are recorded above.
