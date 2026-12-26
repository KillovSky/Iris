// Exportações públicas do motor CEP da Íris.

export type {
  Operator,
  Subscriber,
  Subscription,
  TimeWindow,
  WindowStrategy,
  WindowOptions,
  WindowResult,
  CorrelationPattern,
  CorrelationMatch,
  IEventStream,
  IPipeline,
  IWindowedStream,
  ICorrelator,
  ICepEngine,
  StreamMetrics,
  CepMetrics,
} from './contracts.js';

export { EventStream }  from './streams/event-stream.js';
export { Pipeline }     from './pipeline/pipeline.js';
export { Correlator }   from './correlation/correlator.js';
export {
  SlidingWindow,
  TumblingWindow,
  SessionWindow,
  CountWindow,
  createWindow,
} from './windows/windows.js';
export { CepEngine, SYSTEM_STREAMS } from './engine/cep-engine.js';
export type { SystemStreamName } from './engine/cep-engine.js';
