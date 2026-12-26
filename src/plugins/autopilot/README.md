# Autopilot

Recursos que a Íris dispara por iniciativa própria - sem um comando humano
pedindo naquele instante exato. Isso é uma exceção à regra geral do
`MessageGuard` ("a Íris nunca envia fora de um contexto de comando"), então
esse módulo existe justamente para conter essa exceção dentro de camadas
de segurança explícitas.

## Regra de ouro

Nada aqui dispara sozinho na primeira instalação. Três interruptores
independentes, todos precisam estar ligados:

1. **`config.json` → `autopilot.<feature>.masterEnable`** (default `false`).
   Interruptor global do OWNER do bot. Se `false`, a feature não dispara em
   **nenhum** grupo, não importa o que os admins configurem.
2. **`groups.meta.autopilot.<feature>`** (default ausente = `false`).
   Interruptor por grupo, setado via `!autopilot ativar <feature>` por um
   admin do próprio grupo - nunca pela Íris.
3. **`AutopilotFloodGuard`** - mesmo com 1 e 2 = `true`, todo envio ainda
   passa por rate-limit por chat + rate-limit global + jitter, antes de
   sair. Isso garante que mesmo um bug de configuração (ex: 40 grupos
   disparando no mesmo minuto) nunca vira um burst que o WhatsApp
   interprete como spam de bot.

`auto_lottery` tem uma quarta condição: só roda se `groups.leveling = 1`
(coluna flat da tabela `groups`, alternada por `!handlers leveling on|off`)
— a loteria é uma recompensa de progressão, não faz sentido existir num
grupo sem leveling ativo.

## Estado do que está implementado

| Feature          | Status | Observação |
|-------------------|--------|------------|
| `auto_lottery`     | completo | Agendamento via `SchedulerPlugin`, sorteio, envio flood-guarded, re-agendamento automático. |
| `alerts` (mensagens recorrentes) | completo | `!agendarmsg` cria o conteúdo; `!autopilot ativar alertas` liga a permissão de envio. |
| `auto_translate`   |  parcial | `shouldAutoTranslate()` decide corretamente; falta plugar no pipeline de ingestão de mensagens (`messaging/dispatcher.ts`) e reaproveitar `fetchTranslate()` de `modules/commands/tradutor`. |
| `auto_transcribe`  |  parcial | `shouldAutoTranscribe()` decide corretamente; falta um motor de STT no projeto - hoje a Íris só tem texto→voz (`!tts`), não voz→texto. |

## Por que o comando `!autopilot` escreve direto no SQL

`CommandContext` (a interface que todo handler de comando recebe) não expõe
acesso ao registro de serviços do Kernel - só `sql`, `session`, `groups`,
`sender`, etc. Por isso o comando não consegue chamar
`IAutopilot.setGroupOptIn()` diretamente; ele grava a opt-in em
`groups.meta.autopilot` via `sql.groups.setMeta(...)` e conta com o rescan
periódico do plugin (a cada 15 min, ou no boot) pra pegar a mudança e
agendar o primeiro disparo - sem precisar reiniciar a Íris. É uma
consequência da arquitetura de comandos, não um atalho por preguiça.

## Onde entra o `MessageGuard`

Todo envio automático passa por `MessageGuard.requestAllowedSend(chatId, tipo, cfg)`
antes do `AutopilotFloodGuard`. Isso cobre:
- Checagem de horário silencioso (`quietHours`, setado via `!naoperturbe`).
- Confirmação de que a opt-in do grupo (achatada por
  `MessageGuard.flattenAutopilotMeta`) realmente está ligada - uma segunda
  verificação independente da que já é feita antes de agendar o disparo,
  útil caso o admin desative a feature entre o agendamento e a execução.

## Adicionando uma nova feature de Autopilot

1. Adicione a chave em `AutopilotConfig` (`src/config/schema.ts`), com
   `masterEnable: false` como default.
2. Adicione a chave correspondente em `GroupMeta.autopilot`
   (`src/plugins/sql/repositories.ts`).
3. Se a feature dispara em horário próprio (não reage a uma mensagem),
   agende via `IScheduler` com `type: 'custom'` e um `kind` próprio no
   payload - siga o padrão de `#scheduleNextDraw`/`#onLotteryFired`.
4. Se a feature reage a uma mensagem recebida (como `auto_translate`/
   `auto_transcribe`), escreva uma função `shouldX(input, cfg): boolean`
   pura (sem I/O) e plugue a chamada real no ponto de ingestão de
   mensagens correspondente - nunca dentro da própria função de decisão.
5. Envolva o envio real com `MessageGuard.enterCommand`/`exitCommand` e
   reserve no `AutopilotFloodGuard` antes de enviar, exatamente como
   `#runDraw` faz.
6. Adicione o alias em `FEATURE_ALIASES`/`FEATURE_LABEL` do comando
   `!autopilot` para que os admins consigam ligar/desligar a feature.
