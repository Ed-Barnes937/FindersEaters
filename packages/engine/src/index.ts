// The engine: `run(input, pins, deps) -> EngineOutput` (docs/spec/engine-pipeline.md).
// Pure apart from the ports in `deps`. It re-exports the zod types of the source and
// output documents, which live in the leaf package `@finders-eaters/recipe-documents`.
// Browser code (the web app) imports the output types from `@finders-eaters/engine/output`:
// this root entry reaches node:crypto through config and pins.
export { run, type EngineDeps, type KbSnapshot } from './run.ts'
export {
  defaultConfig,
  engineVersion,
  packageVersion,
  type EngineConfig,
  type QuestionMode,
  type StageMode,
} from './config.ts'
export {
  ClefAnswer,
  confidence,
  type ClefClient,
  type ClefQuestion,
  type ClefRequest,
  type ConfidenceFormula,
} from './clef.ts'
export * from './output.ts'
export { SourceDocument, SourceLine } from './source.ts'
export { lineHash, Pin } from './pins.ts'
export { originalSpan } from './stages/normalise.ts'
