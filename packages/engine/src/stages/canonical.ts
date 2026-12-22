import { unitFact, type UnitSystem } from '@finders-eaters/kb/snapshot'
import type { Canonical, Quantity, Size, Unit } from '../output.ts'
import { dependsOnSystem, isKbUnit } from './unit-system.ts'

/**
 * Stage 7, Canonicalise measure (docs/spec/engine-pipeline.md section 3): the
 * line's amount in grams or millilitres, from the knowledge base's unit facts
 * under the recipe's unit system. A mass or volume unit converts directly; a
 * pack unit converts through the pack size the line states ("2 x 400g cans"
 * is 800 g). A two-measure expression converts when both measures share a
 * dimension (docs/spec/scaling.md section 5). Null when there is no path from
 * unit facts alone, or a unit the systems disagree on meets an unknown system.
 */
export function canonicalOf(
  quantity: Quantity | null,
  unit: Unit | null,
  size: Size | null,
  system: UnitSystem | null,
): Canonical | null {
  if (!unit) return null
  const base = (amount: { min: number; max: number }, id: string | null) => {
    if (id === null || !isKbUnit(id)) return null
    if (dependsOnSystem(id) && system === null) return null
    const fact = unitFact(id, system ?? 'uk')
    return { dimension: fact.dimension, min: amount.min * fact.base, max: amount.max * fact.base }
  }
  const canonical = (
    found: { dimension: 'mass' | 'volume'; min: number; max: number } | null,
  ): Canonical | null => found && { ...found, unit: found.dimension === 'mass' ? 'g' : 'ml' }

  if (!isKbUnit(unit.id)) {
    const pack = size?.pack ? base(size.pack, size.pack.unit) : null
    if (!pack) return null
    const count = quantity ?? { min: 1, max: 1 }
    return canonical({ ...pack, min: pack.min * count.min, max: pack.max * count.max })
  }
  if (!quantity) return null
  const first = base(quantity, unit.id)
  if (!first || !quantity.arithmetic) return canonical(first)
  const { operator, second } = quantity.arithmetic
  const other = base(second, second.unit)
  if (!other || other.dimension !== first.dimension) return null
  // A minus pairs the ends crosswise: the least is the least first less the most taken away.
  const [min, max] =
    operator === 'plus'
      ? [first.min + other.min, first.max + other.max]
      : [first.min - other.max, first.max - other.min]
  return canonical({ dimension: first.dimension, min: Math.max(0, min), max: Math.max(0, max) })
}
