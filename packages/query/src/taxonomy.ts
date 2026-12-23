// The V0.1 fixed tag dimensions (docs/spec/tag-taxonomy.md). The taxonomy is code-owned
// configuration owned by the engine (`packages/engine/src/taxonomy.ts`); this is the query
// module's copy of its slugs and labels, so the query module stays free of the engine and
// its database dependencies. The engine's taxonomy.test.ts checks that the two agree.
import type { DimensionField } from './types.ts'

export type TaxonomyValue = { slug: string; label: string }
export type Dimension = {
  label: string
  cardinality: 'single' | 'multi'
  /** In taxonomy order, which is the order the filter sheet shows them. */
  values: TaxonomyValue[]
}

const v = (slug: string, label: string): TaxonomyValue => ({ slug, label })

export const TAXONOMY: Record<DimensionField, Dimension> = {
  meal: {
    label: 'Meal type',
    cardinality: 'multi',
    values: [
      v('breakfast', 'Breakfast'),
      v('lunch', 'Lunch'),
      v('dinner', 'Dinner'),
      v('side', 'Side'),
      v('dessert', 'Dessert'),
      v('baking', 'Baking'),
      v('snack', 'Snack'),
      v('basics', 'Basics'),
    ],
  },
  cuisine: {
    label: 'Cuisine',
    cardinality: 'single',
    values: [
      v('british', 'British'),
      v('french', 'French'),
      v('italian', 'Italian'),
      v('spanish_portuguese', 'Spanish and Portuguese'),
      v('greek_turkish', 'Greek and Turkish'),
      v('middle_eastern', 'Middle Eastern'),
      v('north_african', 'North African'),
      v('african', 'African'),
      v('central_eastern_european', 'Central and Eastern European'),
      v('nordic', 'Nordic'),
      v('indian', 'Indian'),
      v('chinese', 'Chinese'),
      v('japanese', 'Japanese'),
      v('korean', 'Korean'),
      v('thai', 'Thai'),
      v('south_east_asian', 'South-East Asian'),
      v('mexican', 'Mexican'),
      v('latin_american', 'Latin American'),
      v('caribbean', 'Caribbean'),
      v('american', 'American'),
      v('none', 'None'),
    ],
  },
  protein: {
    label: 'Main protein',
    cardinality: 'multi',
    values: [
      v('chicken', 'Chicken'),
      v('other_poultry', 'Turkey and duck'),
      v('beef', 'Beef'),
      v('pork', 'Pork'),
      v('lamb', 'Lamb'),
      v('game', 'Game'),
      v('fish', 'Fish'),
      v('shellfish', 'Shellfish'),
      v('egg', 'Egg'),
      v('cheese', 'Cheese'),
      v('pulses', 'Pulses'),
      v('soy', 'Tofu and tempeh'),
      v('meat_alternative', 'Meat alternatives'),
    ],
  },
  carb: {
    label: 'Carb base',
    cardinality: 'multi',
    values: [
      v('rice', 'Rice'),
      v('pasta', 'Pasta'),
      v('noodles', 'Noodles'),
      v('potato', 'Potato'),
      v('bread', 'Bread'),
      v('pastry', 'Pastry'),
      v('grains', 'Other grains'),
    ],
  },
  method: {
    label: 'Method',
    cardinality: 'single',
    values: [
      v('roast', 'Roast'),
      v('bake', 'Bake'),
      v('grill', 'Grill'),
      v('fry', 'Fry'),
      v('deep_fry', 'Deep fry'),
      v('simmer', 'Simmer'),
      v('slow_cook', 'Slow cook'),
      v('steam', 'Steam'),
      v('pressure_cook', 'Pressure cook'),
      v('no_cook', 'No cook'),
    ],
  },
  effort: {
    label: 'Effort',
    cardinality: 'single',
    values: [v('easy', 'Easy'), v('medium', 'Medium'), v('hard', 'Hard')],
  },
  equipment: {
    label: 'Equipment',
    cardinality: 'multi',
    values: [
      v('oven', 'Oven'),
      v('grill', 'Grill'),
      v('slow_cooker', 'Slow cooker'),
      v('pressure_cooker', 'Pressure cooker'),
      v('air_fryer', 'Air fryer'),
      v('bbq', 'Barbecue'),
      v('microwave', 'Microwave'),
      v('blender', 'Blender'),
      v('electric_mixer', 'Electric mixer'),
    ],
  },
  diet: {
    label: 'Dietary',
    cardinality: 'multi',
    values: [
      v('vegan', 'Vegan'),
      v('vegetarian', 'Vegetarian'),
      v('pescatarian', 'Pescatarian'),
      v('gluten_free', 'Gluten free'),
      v('dairy_free', 'Dairy free'),
      v('egg_free', 'Egg free'),
      v('nut_free', 'Nut free'),
    ],
  },
}
