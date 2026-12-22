// Recipes: the durable row, the stored capture and the derived projections
// (docs/spec/data-model.md sections 4.1 to 4.3, docs/spec/import-capture.md
// section 7). `source` is immutable (a trigger, see the migration), the engine
// output is one JSON document, and `recipe_tag` and `recipe_line` are rebuilt
// from it.
import type { SourceDocument } from '@finders-eaters/recipe-documents/source'
import type { EngineOutput } from '@finders-eaters/recipe-documents/output'
import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  uuid,
} from 'drizzle-orm/pg-core'
import { createdAt, id, instant } from './columns.ts'
import { ingredient } from './kb.ts'
import { createdBy, household } from './ownership.ts'

export const provenanceKindEnum = pgEnum('provenance_kind', ['url', 'book', 'own'])
export const yieldKindEnum = pgEnum('yield_kind', ['serves', 'makes'])
export const runStatusEnum = pgEnum('run_status', ['complete', 'partial'])
export const captureRouteEnum = pgEnum('capture_route', [
  'paste',
  'android_share',
  'ios_shortcut',
  'manual',
])
export const htmlOriginEnum = pgEnum('html_origin', ['device', 'server'])
export const resolutionEnum = pgEnum('resolution', ['exact', 'parent', 'unresolved'])

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' })

export const recipe = pgTable(
  'recipe',
  {
    id: id(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => household.id, { onDelete: 'cascade' }),
    createdBy: createdBy(),
    createdAt: createdAt(),
    updatedAt: instant('updated_at').notNull().defaultNow(),
    deletedAt: instant('deleted_at'),
    /** Bumped on every write; the compare-and-set guard (section 4.5). */
    revision: integer('revision').notNull().default(1),

    /** The original text. A trigger rejects any update (section 4.1). */
    source: jsonb('source').$type<SourceDocument>().notNull(),

    provenanceKind: provenanceKindEnum('provenance_kind').notNull(),
    url: text('url'),
    siteName: text('site_name'),
    bookTitle: text('book_title'),
    /** Text, so "112-113" works. */
    bookPage: text('book_page'),
    imageUrl: text('image_url'),

    /** Derived. Null until the engine has run: import saves first (section 4.5). */
    output: jsonb('output').$type<EngineOutput>(),
    engineVersion: text('engine_version'),
    kbVersion: text('kb_version'),
    runStatus: runStatusEnum('run_status'),
    ranAt: instant('ran_at'),

    /** Derived, copied out of the output so lists and sorts never open the JSON. */
    title: text('title'),
    /** Lowercased effective title without a leading article. */
    titleSort: text('title_sort'),
    // `numeric` columns, mapped to JS numbers (`mode: 'number'`): drizzle
    // would otherwise hand back strings. A range is reduced to one number
    // upstream, so there is no low/high pair.
    totalMinutes: numeric('total_minutes', { mode: 'number' }),
    yieldKind: yieldKindEnum('yield_kind'),
    servings: numeric('servings', { mode: 'number' }),
    unitSystem: text('unit_system'),
    needsReview: boolean('needs_review').notNull().default(false),
  },
  (t) => [
    // The import's duplicate check (import-capture.md section 5).
    index('recipe_household_url_idx').on(t.householdId, t.url),
  ],
)

/** What a recipe was extracted from: evidence only, one per recipe, durable. */
export const recipeCapture = pgTable('recipe_capture', {
  recipeId: uuid('recipe_id')
    .primaryKey()
    .references(() => recipe.id, { onDelete: 'cascade' }),
  route: captureRouteEnum('route').notNull(),
  client: text('client'),
  requestedUrl: text('requested_url'),
  finalUrl: text('final_url'),
  htmlOrigin: htmlOriginEnum('html_origin'),
  httpStatus: integer('http_status'),
  /** The trimmed page HTML, gzip-compressed. Null for manual. */
  html: bytea('html'),
  extractorVersion: text('extractor_version').notNull(),
  report: jsonb('report').notNull(),
  createdAt: createdAt(),
})

/** Effective tags, one row per value (section 4.3). Derived. */
export const recipeTag = pgTable(
  'recipe_tag',
  {
    recipeId: uuid('recipe_id')
      .notNull()
      .references(() => recipe.id, { onDelete: 'cascade' }),
    dimension: text('dimension').notNull(),
    value: text('value').notNull(),
    /** `correction`, `rule`, `model` or `derived`. */
    source: text('source').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.recipeId, t.dimension, t.value] }),
    index('recipe_tag_dimension_value_idx').on(t.dimension, t.value),
  ],
)

/** Resolved ingredient lines, one row per part (section 4.3). Derived. */
export const recipeLine = pgTable(
  'recipe_line',
  {
    recipeId: uuid('recipe_id')
      .notNull()
      .references(() => recipe.id, { onDelete: 'cascade' }),
    lineIndex: integer('line_index').notNull(),
    partIndex: integer('part_index').notNull(),
    /** `quantified` or `unquantified`; null while undecided. */
    kind: text('kind'),
    /** Real foreign key: a KB ingredient is never deleted while referenced. */
    ingredientId: uuid('ingredient_id').references(() => ingredient.id),
    resolution: resolutionEnum('resolution'),
    optional: boolean('optional').notNull().default(false),
    nameNormalised: text('name_normalised'),
  },
  (t) => [
    primaryKey({ columns: [t.recipeId, t.lineIndex, t.partIndex] }),
    index('recipe_line_ingredient_idx').on(t.ingredientId),
  ],
)
