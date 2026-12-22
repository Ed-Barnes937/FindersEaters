// The shop's nine aisles and their walk order (docs/spec/shopping-list.md section 9).
// Fixed in V0.1: the own layer's `aisles.yaml` assigns these values (the `id`) to
// ingredients, and a per-household order is an additive later change.
export const AISLES = [
  { id: 'fruit-and-veg', name: 'Fruit & veg' },
  { id: 'bakery', name: 'Bakery' },
  { id: 'meat-and-fish', name: 'Meat & fish' },
  { id: 'dairy-and-eggs', name: 'Dairy & eggs' },
  { id: 'cupboard', name: 'Cupboard' },
  { id: 'spices-and-seasonings', name: 'Spices & seasonings' },
  { id: 'oils-sauces-and-condiments', name: 'Oils, sauces & condiments' },
  { id: 'frozen', name: 'Frozen' },
  { id: 'other', name: 'Other' },
] as const

export type AisleId = (typeof AISLES)[number]['id']

export const AISLE_IDS: readonly string[] = AISLES.map((a) => a.id)
