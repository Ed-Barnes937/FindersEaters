// The engine output document. Its zod type lives in the leaf package
// `@finders-eaters/recipe-documents` so the database can type its column without
// depending on the engine; this entry re-exports it for the engine and for
// browser code (`@finders-eaters/engine/output`).
export * from '@finders-eaters/recipe-documents/output'
