// The query module's pure shared half: parse, print, flat form and the one field
// registry (docs/spec/query-model.md). Compile and execute are the server's (#95).
export { parse } from './parse.ts'
export { print } from './print.ts'
export { querySchema } from './schema.ts'
export { toFlatForm, fromFlatForm, chipLabel } from './flat.ts'
export type { FlatForm, FlatTerm } from './flat.ts'
export { normalise, normaliseNode, countPredicates } from './normalise.ts'
export { TAXONOMY } from './taxonomy.ts'
export type { Dimension, TaxonomyValue } from './taxonomy.ts'
export {
  fields,
  fieldNames,
  fieldOf,
  lookupField,
  isLeaf,
  resolveDimensionValue,
} from './registry.ts'
export type { Field, FieldUi, DimensionDef } from './registry.ts'
export {
  DIMENSIONS,
  MAX_DAYS,
  MAX_DEPTH,
  MAX_MINUTES,
  MAX_PREDICATES,
  MAX_TEXT_LENGTH,
} from './types.ts'
export type {
  CookedOp,
  DimensionField,
  FieldName,
  Leaf,
  Node,
  ParseError,
  ParseResult,
  Query,
  SetField,
  TimeOp,
} from './types.ts'
