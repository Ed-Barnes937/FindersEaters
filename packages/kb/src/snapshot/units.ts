// Unit facts: what each measuring unit is, in grams or millilitres, per unit
// system. These belong to the units rules, not to any ingredient
// (docs/spec/food-knowledge-base.md section 6, v0.1.md section 17.1).

export type UnitSystem = 'uk' | 'us' | 'au'
export type MassUnit = 'g' | 'kg' | 'oz' | 'lb'
export type VolumeUnit = 'ml' | 'l' | 'tsp' | 'tbsp' | 'cup' | 'fl_oz' | 'pint'
export type Unit = MassUnit | VolumeUnit

export interface UnitFact {
  dimension: 'mass' | 'volume'
  /** Grams for a mass unit, millilitres for a volume unit. */
  base: number
}

const OZ = 28.349523125
const LB = 453.59237
const UK_FL_OZ = 28.4130625
const US_FL_OZ = 29.5735295625

const fixed: Record<MassUnit | 'ml' | 'l' | 'tsp', UnitFact> = {
  g: { dimension: 'mass', base: 1 },
  kg: { dimension: 'mass', base: 1000 },
  oz: { dimension: 'mass', base: OZ },
  lb: { dimension: 'mass', base: LB },
  ml: { dimension: 'volume', base: 1 },
  l: { dimension: 'volume', base: 1000 },
  tsp: { dimension: 'volume', base: 5 },
}

/** Systems differ for the tablespoon, cup, fluid ounce and pint. */
const bySystem: Record<'tbsp' | 'cup' | 'fl_oz' | 'pint', Record<UnitSystem, number>> = {
  // The US tablespoon is 15 ml here but 16 of them are not a US cup (236.6 ml): keep the cup separate.
  tbsp: { uk: 15, us: 15, au: 20 },
  // The UK and Australia use the 250 ml metric cup; the US cup is 8 US fl oz.
  // A metric cup elsewhere (NZ, modern UK) takes the `uk` row: 15 ml tablespoon. Only `au` has 20 ml.
  cup: { uk: 250, us: 8 * US_FL_OZ, au: 250 },
  fl_oz: { uk: UK_FL_OZ, us: US_FL_OZ, au: UK_FL_OZ },
  pint: { uk: 20 * UK_FL_OZ, us: 16 * US_FL_OZ, au: 20 * UK_FL_OZ },
}

export function unitFact(unit: Unit, system: UnitSystem): UnitFact {
  if (unit in fixed) return fixed[unit as keyof typeof fixed]
  return { dimension: 'volume', base: bySystem[unit as keyof typeof bySystem][system] }
}

/** Converts within one dimension from unit facts alone; null across dimensions. */
export function convertUnit(
  amount: number,
  from: Unit,
  to: Unit,
  system: UnitSystem,
): number | null {
  const a = unitFact(from, system)
  const b = unitFact(to, system)
  if (a.dimension !== b.dimension) return null
  return (amount * a.base) / b.base
}
