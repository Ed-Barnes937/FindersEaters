// The Zod schema for the tree, used at the tRPC boundary (docs/spec/query-model.md,
// "Abstract structure"). It checks shape and the closed value sets; whether an ingredient
// slug or user tag exists is the server's resolution step, not a schema matter.
import * as z from 'zod'
import { resolveDimensionValue } from './registry.ts'
import { DIMENSIONS } from './types.ts'
import type { DimensionField, Node, Query } from './types.ts'

const nonBlank = z.string().refine((text) => text.trim() !== '', 'must not be blank')

const inNode = z
  .object({
    kind: z.literal('in'),
    field: z.enum([...DIMENSIONS, 'tag', 'ing', 'is']),
    values: z.array(nonBlank).min(1),
  })
  .superRefine((node, ctx) => {
    const field = node.field
    const closed = (DIMENSIONS as readonly string[]).includes(field)
    node.values.forEach((value, index) => {
      const valid = closed
        ? resolveDimensionValue(field as DimensionField, value) === value
        : field !== 'is' || value === 'favourite'
      if (!valid)
        ctx.addIssue({ code: 'custom', path: ['values', index], message: `unknown ${field} value` })
    })
  })

const node: z.ZodType<Node> = z.lazy(() =>
  z.union([
    z.object({ kind: z.literal('and'), children: z.array(node).min(2) }),
    z.object({ kind: z.literal('or'), children: z.array(node).min(2) }),
    z.object({ kind: z.literal('not'), child: node }),
    inNode,
    z.object({ kind: z.literal('unknown'), field: z.enum([...DIMENSIONS, 'time']) }),
    z.object({
      kind: z.literal('cmp'),
      field: z.literal('time'),
      op: z.enum(['<', '<=', '>', '>=']),
      minutes: z.number().int().nonnegative(),
    }),
    z.object({
      kind: z.literal('cooked'),
      op: z.enum(['<', '>']),
      days: z.number().int().positive(),
    }),
    z.object({ kind: z.literal('never-cooked') }),
    z.object({ kind: z.literal('text'), field: z.literal('title'), text: nonBlank }),
  ]),
)

export const querySchema: z.ZodType<Query> = z.object({
  v: z.literal(1),
  root: node.nullable(),
})
