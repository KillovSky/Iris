# Arquitetura CEP da Íris

## Visão Geral

A Íris adota um modelo **Reactive Event Processing** como camada de processamento de alta performance sobre a arquitetura de plugins existente. O motor é implementado em `src/cep/` e integrado ao sistema de plugins via `CepPlugin`.

## Hierarquia de Abstrações

```
┌──────────────────────────────────────────────────┐
│  CepEngine (ICepEngine)                          │
│  Orquestrador central: cria e conecta tudo       │
├──────────────────────────────────────────────────┤
│  Pipeline<T> (IPipeline)                         │
│  Cadeia composicional de operadores sobre stream  │
├──────────────────────────────────────────────────┤
│  Windows: Sliding | Tumbling | Session | Count   │
│  Agregação temporal ou por contagem de eventos   │
├──────────────────────────────────────────────────┤
│  Correlator<A,B> (ICorrelator)                   │
│  Detecção de padrões temporais entre dois streams │
├──────────────────────────────────────────────────┤
│  EventStream<T> (IEventStream)                   │
│  Sequência ordenada e observável de eventos       │
└──────────────────────────────────────────────────┘
```

## Streams de Sistema

| Nome                | Tipo                     | Produzido por      | Consumido por             |
|---------------------|--------------------------|--------------------|---------------------------|
| `iris:messages`     | `MessageReceivedEvent`   | MessagingPlugin    | AntispamPlugin, Leveling  |
| `iris:commands`     | `MessageReceivedEvent`   | MessagingPlugin    | Correladores, observadores|
| `iris:events`       | `BaseEvent`              | CepPlugin bridge   | Observabilidade           |
| `iris:errors`       | `ErrorPayload`           | MessagingPlugin    | Logging, alertas          |
| `iris:metrics`      | `CepMetrics`             | CepEngine (timer)  | Dashboard terminal        |
| `iris:spam`         | `SpamDetectedEvent`      | AntispamPlugin     | Moderação, logs           |
| `iris:leveling`     | `XpGrant`                | LevelingPlugin     | CountWindow bulk write    |
| `iris:session`      | `SessionEvent`           | SessionPlugin      | Correlação de sessão      |

## Estratégias de Janela

### SlidingWindow - Anti-spam

Cada usuário+chat possui sua própria `SlidingWindow` com tamanho `windowMs`.
Eventos entram e a janela emite um `WindowResult` a cada novo evento,
contendo todos os eventos dos últimos `windowMs` ms.

```
Tempo: 0────1────2────3────4────5────6────7────8────9────10
       msg  msg       msg  msg  msg            msg
              └─────────────┘                     ← janela de 5s
                        └─────────────┘           ← janela de 5s avança
```

O handler avalia `result.count > maxMessages` e executa a ação configurada.

### CountWindow - Leveling (bulk write)

XP grants são acumulados em janelas de `batchSize` (padrão: 10) eventos.
O flush ocorre quando o lote está cheio OU após `batchFlushMs` (padrão: 3s).
O processamento do lote agrupa por `userId` e faz um único `addXp` por usuário.

```
[g1] [g2] [g3] [g4] [g5] [g6] [g7] [g8] [g9] [g10] → flush → 1 UPDATE por userId
```

Redução de I/O: 10 mensagens de usuários diferentes = 10 UPDATEs (vs 10 antes).
Caso comum: 10 mensagens do mesmo usuário = 1 UPDATE.

### TumblingWindow - Métricas periódicas

Usada internamente pelo `CepEngine.startMetricsCollection()` para emitir
snapshots de métricas a cada `intervalMs` no stream `iris:metrics`.

### SessionWindow - Detecção de sessão de flood

Disponível para plugins que precisam detectar inatividade (ex: marcar
usuário como "ativo" somente enquanto está enviando mensagens).

## Pipeline Declarativo

```typescript
engine.pipeline<MessageReceivedEvent>('iris:messages')
  .filter(e => e.message.chat.isGroup)
  .map(e => enrichWithGroupData(e))
  .debounce(100)
  .subscribe(handler);
```

Operadores disponíveis:
- `pipe(operator)` - transformação arbitrária (null = descartar)
- `filter(predicate)` - filtragem declarativa
- `map(transform)` - transformação sem descarte
- `debounce(ms)` - descarta enquanto chegam novos eventos
- `throttle(ms)` - limita a 1 evento por `ms`
- `buffer(size, flushMs?)` - acumula em lotes

## Correlação Temporal

```typescript
const correlator = engine.correlate<SessionConnected, FirstCommand>(
  'iris:session',
  'iris:commands',
  {
    withinMs: 30_000,
    keyA: e => e.userId,
    keyB: e => e.message.sender.id,
  },
);

correlator.onMatch(match => {
  // Detectou: usuário reconectou e enviou primeiro comando em < 30s
  console.log(`Latência de reconexão: ${match.latencyMs}ms`);
});
```

Algoritmo:
1. Eventos A indexados em `Map<chave, PendingA[]>` - O(1) por evento
2. Para cada evento B, consulta o índice - O(k) onde k = candidatos com mesma chave
3. Seleciona o candidato A mais recente dentro de `withinMs`
4. Purga automática de A expirados a cada `withinMs`

## Integração com Plugins Existentes

### CepPlugin - Fundação

Registrado como `iris/cep` no ServiceRegistry.
Todos os plugins que consomem streams CEP declaram `'iris/cep'` como dependência.

### MessagingPlugin - Ingestão

Único ponto de ingestão: publica cada mensagem nos streams CEP.
Nenhum outro plugin precisa se inscrever no EventBus para mensagens.

### AntispamPlugin - Consumo via SlidingWindow

Cada usuário+chat: stream efêmero → SlidingWindow → handler de janela.
Zero timers de prune manual. Purga automática pela janela.

### LevelingPlugin - Consumo via CountWindow

Stream `iris:leveling` → CountWindow → bulk write por lote.
Reduz writes de DB por fator de `batchSize`.

## Métricas e Observabilidade

```typescript
const metrics = engine.metrics();
// {
//   streams: [{ name, emitted, dropped, subscriberCount, avgLatencyMs }],
//   totalEmitted: 1024,
//   totalDropped: 3,
//   uptimeMs: 86400000
// }
```

Disponível no dashboard via stream `iris:metrics` a cada 30s.
O terminal web pode se inscrever via Socket.IO para métricas em tempo real.

## Adicionando um Novo Consumidor CEP

```typescript
// 1. Declarar dependência em iris/cep
readonly meta = {
  dependencies: ['iris/cep', ...],
};

// 2. Obter o engine em onInit
this.#cep = ctx.services.get<ICepPlugin>('iris/cep');

// 3. Criar pipeline em onStart
const sub = this.#cep.engine
  .pipeline<MessageReceivedEvent>('iris:messages')
  .filter(e => meuPredicate(e))
  .subscribe(e => void this.#handle(e, ctx));

this.#cepSubs.push(sub);

// 4. Cancelar em onStop
for (const s of this.#cepSubs) s.cancel();
```
