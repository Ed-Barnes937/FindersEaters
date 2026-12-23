import { createHash } from 'node:crypto'
import packageJson from '../package.json' with { type: 'json' }
import type { ConfidenceFormula } from './clef.ts'
import { taxonomyV01, type Taxonomy } from './taxonomy.ts'

export type StageMode = 'auto' | 'review-first'

/** How one Clef question's answers are accepted (docs/spec/engine-pipeline.md section 4). */
export interface QuestionMode {
  mode: StageMode
  /** The confidence an answer needs to be accepted without a flag under `auto`. */
  gate: number
}

/** What a unit measures: mass and volume convert by unit facts; counts and packs do not. */
export type UnitKind = 'mass' | 'volume' | 'count' | 'pack'

export interface ChoiceTemplate {
  instructions: string
  criteria: Record<string, string>
}

/**
 * Everything that can change engine output except the knowledge base and the
 * engine's code (docs/spec/engine-pipeline.md section 7). All of it feeds the
 * engine version. The Clef base URL and credentials are deployment settings of
 * the client, not engine configuration: they change no output.
 *
 * Rule logic is code: a change to it bumps the package version. The data the
 * rules read (phrases, word lists, lexicons) lives here, so changing it changes
 * the config hash.
 */
export interface EngineConfig {
  model: {
    /** Workers AI model id (docs/adr/0002). */
    id: string
    /**
     * SHA-256 of the canonicalised answers to the dev golden requests, set by
     * the canary's re-baseline (#66). Null until first baselined.
     */
    answerFingerprint: string | null
  }
  confidenceFormula: ConfidenceFormula
  /**
   * The tag taxonomy, content and version: the tag questions are built from
   * it, so a change to any value or definition is a new engine version.
   */
  taxonomy: Taxonomy
  framing: {
    version: string
    questions: {
      role: ChoiceTemplate
      compound: ChoiceTemplate
      kind: ChoiceTemplate
      /**
       * Extract's per-token question. `{marked}` is the line with the token
       * marked as «token», `{token}` the token itself.
       */
      token: ChoiceTemplate
      /**
       * Extract's ingredient span pick, a cross-check on the token labels.
       * Code puts every run of word tokens of the line first as options,
       * then these criteria (the `none` option).
       */
      ingredientSpan: ChoiceTemplate
      /**
       * Stage 5's pick among the resolution candidates. Code puts each
       * candidate first as an option (its slug, described by its name), then
       * these criteria (the `none` option).
       */
      resolve: ChoiceTemplate
      /**
       * Stage 6's unit system question, asked for an unknown domain whose
       * recipe uses a unit the systems disagree on. State: `line` (the first
       * such line) and `source_site`.
       */
      unitSystem: ChoiceTemplate
    }
  }
  questions: {
    segmentRole: QuestionMode
    segmentStructure: QuestionMode
    classifyKind: QuestionMode
    /** Gated on the lowest token confidence on the line. */
    extract: QuestionMode
    resolveIngredient: QuestionMode
    unitSystem: QuestionMode
  }
  /**
   * Stage 8's single-valued tag dimensions' modes, by dimension slug (tags go
   * per dimension, docs/spec/engine-pipeline.md section 4). `auto` applies an
   * answer at or above the gate and offers it as a `tag_suggestion` below;
   * `review-first` only ever offers it (tags stay unknown until confirmed).
   * A dimension missing here is treated as `review-first`.
   */
  tagModes: Record<string, QuestionMode>
  /**
   * Stage 8's multi-valued tag dimensions' thresholds, by dimension slug and
   * then value slug (docs/spec/tag-taxonomy.md: one Noul per value, each with
   * its own threshold). A yes at or above its value's threshold is applied; a
   * yes below it is offered as a `tag_suggestion`. A value missing here is
   * only ever offered.
   */
  tagValueGates: Record<string, Record<string, number>>
  /**
   * Stage 9's implausible-amount limits for one line's canonical amount
   * (docs/spec/v0.1.md section 17.7): first guesses, kept here so a change is
   * an engine version bump with a re-parse diff.
   */
  plausibility: {
    maxGrams: number
    maxMillilitres: number
    /** A zero amount is implausible. */
    flagZero: boolean
  }
  rules: {
    segment: {
      /** Lowercased line starts that make a line a header ("For the ..."). */
      headerPrefixes: string[]
      /** Whole words that are split points. */
      splitWords: string[]
      /** Characters that are split points. */
      splitMarks: string[]
    }
    classify: {
      /** Phrases that, on a line with no quantity token, make it unquantified. */
      unquantifiedPhrases: string[]
      /** Whole words that count as a quantity token, besides digits. */
      quantityWords: string[]
      /** What is left of a tap-water or ice line once ignored words go. */
      notIngredientResidues: string[]
      /** Amount, unit, temperature and filler words ignored by the tap-water rule. */
      notIngredientIgnoredWords: string[]
    }
    extract: {
      /** The unit lexicon: unit id to what it measures and the words that write it, lowercased. */
      units: Record<string, { kind: UnitKind; words: string[] }>
      /** Words before a unit that modify it ("heaped tbsp"). */
      unitModifiers: ('heaped' | 'level' | 'rounded')[]
      /** Size words allowed between an amount and its unit ("1 large handful"). */
      sizeWords: string[]
      /** Words that are an amount, with their value ("a pinch", "two cloves"). */
      quantityWords: Record<string, number>
      /** Words after "a" that make the amount vague, so Clef reads it ("a few", "a little"). */
      vagueAmountWords: string[]
      /** Words that join a range besides a dash ("1 to 2"). */
      rangeWords: string[]
      /** Multiplication signs before a pack size ("1 x 400g tin"). */
      multiplySigns: string[]
      /** Operators of a two-measure arithmetic quantity ("1 cup plus 2 tbsp"). */
      arithmeticOperators: Record<string, 'plus' | 'minus'>
      /** Words before the amount that name the part used, ending in "of" ("zest and juice of"). */
      partWords: string[]
      /** Prep words: how to prepare it ("drained", "cut into chunks", "leaves picked"). */
      prepWords: string[]
      /** Adverbs that start a prep run ("finely chopped", "freshly ground"). */
      prepAdverbs: string[]
      /** Words that start a note clause ("to taste", "plus extra for dusting", "such as ..."). */
      noteStarts: string[]
      /** Words in a note that mark the line optional. */
      optionalWords: string[]
    }
    /**
     * Stage 6's source-domain table (docs/spec/v0.1.md section 17.4). Country
     * suffixes decide first, then the registrable domain. `au` is the only
     * system with the 20 ml tablespoon; a metric cup answered by Clef is `uk`.
     */
    unitSystem: {
      countrySuffixes: Record<string, 'uk' | 'us' | 'au'>
      domains: Record<string, 'uk' | 'us' | 'au'>
    }
  }
}

// The v2 framing's line questions, unchanged from the spike
// (docs/ideation/research/jev-spike/run_spike.py, `--framing v2`): thresholds
// are only valid for the exact template they were tuned on.
const ROLE_CRITERIA = {
  header:
    "A section heading inside the ingredient list, such as 'For the dressing:'. Names no ingredient to buy.",
  ingredient: 'Names a food or drink item used in the recipe, with or without an amount.',
  note: 'A remark, tip, serving count or instruction that names no ingredient to buy.',
}
const COMPOUND_CRITERIA = {
  single:
    "Exactly one ingredient, even if its name contains 'and' (e.g. 'sweet and sour sauce', 'fish and chip seasoning').",
  compound:
    "Two or more separate ingredients on one line that would be bought or fetched separately (e.g. 'oil and vinegar').",
  alternatives: "One ingredient slot with interchangeable options (e.g. 'lard or dripping').",
}
// The v2 token criteria (TOKEN_CRITERIA_V2 in run_spike.py), unchanged.
const TOKEN_CRITERIA = {
  quantity:
    "The main amount only: a number, fraction, range, or a word like 'a' in 'a dash'. Not a number inside a pack size, a conversion or a note.",
  unit: 'Unit or container of the main amount: g, ml, tsp, cup, pint, tin, pack, clove, knob, pinch, handful. Not the unit of a pack size or a conversion.',
  size: "Size of each item or container: 'medium', 'small', or both the '227' and the 'g' in '1 x 227g tin'.",
  ingredient:
    "Part of the shopping name of the food, including words that pick out the product ('smoked paprika', 'frozen spinach', 'salted butter', 'caster sugar').",
  prep: "How to prepare it before use: 'diced', 'grated', 'rinsed', or the part used, as in 'zest of' or 'juice of'.",
  note: "Serving, usage or alternative info: 'to season', 'plus more to serve', 'such as Bramley', or a conversion or second amount with its number and unit (the '8' and 'oz' in '225g/8oz', '(1 cup)'), or liquid to dissolve it in.",
  filler:
    "A connecting word with no meaning of its own, such as 'x' or 'of' between amount and ingredient.",
}
// UNIT_SYSTEM_CRITERIA in run_spike.py, unchanged.
const UNIT_SYSTEM_CRITERIA = {
  us_customary:
    "US measures: cup is 240ml, pint is 473ml. Typical of American sites and wording (cilantro, confectioners' sugar).",
  uk_imperial: 'British imperial measures: pint is 568ml. Typical of British sites and wording.',
  metric_cup: 'Metric cup of 250ml, used in Australia, New Zealand and some modern UK recipes.',
  not_applicable: 'The line has no cup or pint measure.',
}
const KIND_CRITERIA = {
  quantified:
    "An ingredient with an amount, even a vague one ('150g pasta', 'a dash of soy sauce'). It scales and goes on the shopping list.",
  unquantified:
    "An ingredient you would buy or get out, but with no amount ('sea salt', 'vegetable oil, for deep-frying').",
  not_ingredient:
    "Not something you would buy or get out; it belongs in the method ('a little hot water to loosen').",
}

/** One threshold for every value of every multi-valued dimension of a taxonomy. */
function everyValueAt(taxonomy: Taxonomy, gate: number): Record<string, Record<string, number>> {
  return Object.fromEntries(
    Object.entries(taxonomy.dimensions)
      .filter(([, spec]) => spec.cardinality === 'multi')
      .map(([dim, spec]) => [
        dim,
        Object.fromEntries(Object.keys(spec.values).map((v) => [v, gate])),
      ]),
  )
}

export const defaultConfig: EngineConfig = {
  model: { id: '@cf/cloudflare/clef', answerFingerprint: null },
  confidenceFormula: 'jev-normalised',
  taxonomy: taxonomyV01,
  framing: {
    version: 'v2',
    questions: {
      role: {
        instructions: "What kind of line is `line` in a recipe's ingredient list?",
        criteria: ROLE_CRITERIA,
      },
      compound: {
        instructions: 'How many separate ingredients does `line` name?',
        criteria: COMPOUND_CRITERIA,
      },
      kind: {
        instructions: 'Would you buy or get out the item in `line`, and does it state an amount?',
        criteria: KIND_CRITERIA,
      },
      token: {
        instructions: 'In the ingredient line "{marked}", which part is the marked word «{token}»?',
        criteria: TOKEN_CRITERIA,
      },
      // SPAN_INSTRUCTIONS_V2 and NONE in run_spike.py, unchanged.
      ingredientSpan: {
        instructions:
          "Which span of `line` is the shopping name of the ingredient, without amount, unit, pack size, preparation or notes? Keep words that pick out the product, as in 'smoked paprika', 'frozen spinach' or 'caster sugar'.",
        criteria: { none: 'The line names no ingredient.' },
      },
      // The resolve question and NONE in run_spike.py, unchanged.
      resolve: {
        instructions: 'Which knowledge-base entry is the ingredient named in `line`?',
        criteria: { none: 'None of these entries is the ingredient in the line.' },
      },
      unitSystem: {
        instructions:
          'Which measurement system do the cup or pint measures in `line` use, given `source_site`?',
        criteria: UNIT_SYSTEM_CRITERIA,
      },
    },
  },
  // The held-out run's verdicts (docs/spec/engine-pipeline.md section 4).
  questions: {
    segmentRole: { mode: 'auto', gate: 0.8 },
    segmentStructure: { mode: 'review-first', gate: 0.8 },
    classifyKind: { mode: 'auto', gate: 0.8 },
    // Extract failed the pass rule; `auto` at 0.6 is the owner's post-hoc setting of
    // 2026-10-14, guarded by the revert trigger in section 4. Reverting is this line only.
    extract: { mode: 'auto', gate: 0.6 },
    resolveIngredient: { mode: 'auto', gate: 0.8 },
    unitSystem: { mode: 'auto', gate: 0.8 },
  },
  // Cuisine and method passed (acc@0.8 1.00); effort did not (0.59, one
  // answer cleared 0.8), so it is a suggestion only.
  tagModes: {
    cuisine: { mode: 'auto', gate: 0.8 },
    method: { mode: 'auto', gate: 0.8 },
    effort: { mode: 'review-first', gate: 0.8 },
  },
  // Meal, protein, carb and equipment passed per value (acc@0.8 0.99 to 1.00,
  // docs/research/golden-set.md): every value applies at 0.8 until dev tuning
  // gives one its own number.
  tagValueGates: everyValueAt(taxonomyV01, 0.8),
  plausibility: { maxGrams: 5000, maxMillilitres: 5000, flagZero: true },
  rules: {
    segment: {
      headerPrefixes: ['for the '],
      splitWords: ['and', 'or'],
      splitMarks: [',', '/'],
    },
    classify: {
      unquantifiedPhrases: ['to taste', 'to serve', 'for frying', 'for greasing'],
      quantityWords: [
        'a',
        'an',
        'one',
        'two',
        'three',
        'four',
        'five',
        'six',
        'seven',
        'eight',
        'nine',
        'ten',
        'eleven',
        'twelve',
        'half',
        'quarter',
        'dozen',
        'few',
        'couple',
      ],
      notIngredientResidues: ['water', 'ice', 'ice cube', 'ice cubes'],
      notIngredientIgnoredWords: [
        // amounts and fillers
        'a',
        'an',
        'of',
        'some',
        'about',
        'approx',
        'approximately',
        'around',
        'enough',
        'to',
        'cover',
        'little',
        'extra',
        'more',
        'plus',
        'splash',
        'dash',
        'drop',
        'drops',
        'handful',
        'glass',
        'jug',
        // units
        'ml',
        'l',
        'litre',
        'litres',
        'liter',
        'liters',
        'cup',
        'cups',
        'tbsp',
        'tsp',
        'tablespoon',
        'tablespoons',
        'teaspoon',
        'teaspoons',
        'pint',
        'pints',
        'fl',
        'oz',
        // temperature and state
        'boiling',
        'boiled',
        'freshly',
        'just',
        'cold',
        'hot',
        'warm',
        'lukewarm',
        'tepid',
        'iced',
        'chilled',
        'tap',
        'crushed',
      ],
    },
    extract: {
      units: {
        g: { kind: 'mass', words: ['g', 'gr', 'gram', 'grams', 'gramme', 'grammes'] },
        kg: { kind: 'mass', words: ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms'] },
        oz: { kind: 'mass', words: ['oz', 'ounce', 'ounces'] },
        lb: { kind: 'mass', words: ['lb', 'lbs', 'pound', 'pounds'] },
        ml: {
          kind: 'volume',
          words: ['ml', 'millilitre', 'millilitres', 'milliliter', 'milliliters'],
        },
        l: { kind: 'volume', words: ['l', 'litre', 'litres', 'liter', 'liters'] },
        tsp: { kind: 'volume', words: ['tsp', 'tsps', 'teaspoon', 'teaspoons'] },
        tbsp: { kind: 'volume', words: ['tbsp', 'tbsps', 'tbs', 'tablespoon', 'tablespoons'] },
        cup: { kind: 'volume', words: ['cup', 'cups'] },
        fl_oz: { kind: 'volume', words: ['fl oz', 'fluid ounce', 'fluid ounces'] },
        pint: { kind: 'volume', words: ['pint', 'pints', 'pt'] },
        clove: { kind: 'count', words: ['clove', 'cloves'] },
        bunch: { kind: 'count', words: ['bunch', 'bunches'] },
        handful: { kind: 'count', words: ['handful', 'handfuls'] },
        knob: { kind: 'count', words: ['knob', 'knobs'] },
        pinch: { kind: 'count', words: ['pinch', 'pinches'] },
        splash: { kind: 'count', words: ['splash', 'splashes'] },
        dash: { kind: 'count', words: ['dash', 'dashes'] },
        drop: { kind: 'count', words: ['drop', 'drops'] },
        sprig: { kind: 'count', words: ['sprig', 'sprigs'] },
        slice: { kind: 'count', words: ['slice', 'slices'] },
        rasher: { kind: 'count', words: ['rasher', 'rashers'] },
        sheet: { kind: 'count', words: ['sheet', 'sheets'] },
        tin: { kind: 'pack', words: ['tin', 'tins'] },
        can: { kind: 'pack', words: ['can', 'cans'] },
        pack: { kind: 'pack', words: ['pack', 'packs'] },
        packet: { kind: 'pack', words: ['packet', 'packets'] },
        jar: { kind: 'pack', words: ['jar', 'jars'] },
        carton: { kind: 'pack', words: ['carton', 'cartons'] },
        bottle: { kind: 'pack', words: ['bottle', 'bottles'] },
        bag: { kind: 'pack', words: ['bag', 'bags'] },
        tub: { kind: 'pack', words: ['tub', 'tubs'] },
        sachet: { kind: 'pack', words: ['sachet', 'sachets'] },
      },
      unitModifiers: ['heaped', 'level', 'rounded'],
      sizeWords: ['small', 'medium', 'large', 'big', 'fat', 'generous', 'good', 'thick', 'thin'],
      quantityWords: {
        a: 1,
        an: 1,
        one: 1,
        two: 2,
        three: 3,
        four: 4,
        five: 5,
        six: 6,
        seven: 7,
        eight: 8,
        nine: 9,
        ten: 10,
        eleven: 11,
        twelve: 12,
        half: 0.5,
        quarter: 0.25,
        dozen: 12,
      },
      vagueAmountWords: ['few', 'couple', 'little', 'bit', 'dozen', 'half', 'quarter', 'lot'],
      rangeWords: ['to'],
      multiplySigns: ['x', '×'],
      arithmeticOperators: { '+': 'plus', plus: 'plus', minus: 'minus' },
      partWords: ['zest', 'juice', 'and', 'of'],
      prepWords: [
        'and',
        'beaten',
        'chopped',
        'chunks',
        'crumbled',
        'crushed',
        'cubed',
        'cubes',
        'cut',
        'deseeded',
        'diced',
        'drained',
        'grated',
        'ground',
        'halved',
        'leaves',
        'melted',
        'minced',
        'peeled',
        'picked',
        'pieces',
        'quartered',
        'rinsed',
        'shredded',
        'sliced',
        'slices',
        'softened',
        'strips',
        'toasted',
        'torn',
        'trimmed',
        'wedges',
      ],
      prepAdverbs: ['coarsely', 'finely', 'freshly', 'lightly', 'roughly', 'thinly'],
      noteStarts: ['about', 'for', 'if', 'into', 'optional', 'or', 'plus', 'such', 'to'],
      optionalWords: ['optional'],
    },
    unitSystem: {
      countrySuffixes: { 'co.uk': 'uk', uk: 'uk', 'com.au': 'au', au: 'au' },
      domains: {
        'bbcgoodfood.com': 'uk',
        'bbc.co.uk': 'uk',
        'jamieoliver.com': 'uk',
        'nigella.com': 'uk',
        'deliciousmagazine.co.uk': 'uk',
        'olivemagazine.com': 'uk',
        'theguardian.com': 'uk',
        'waitrose.com': 'uk',
        'sainsburysmagazine.co.uk': 'uk',
        'donalskehan.com': 'uk',
        'taste.com.au': 'au',
        'delicious.com.au': 'au',
        'recipetineats.com': 'au',
        'seriouseats.com': 'us',
        'allrecipes.com': 'us',
        'nytimes.com': 'us',
        'bonappetit.com': 'us',
        'epicurious.com': 'us',
        'foodnetwork.com': 'us',
        'simplyrecipes.com': 'us',
        'budgetbytes.com': 'us',
        'kingarthurbaking.com': 'us',
        'smittenkitchen.com': 'us',
        'food52.com': 'us',
      },
    },
  },
}

export const packageVersion: string = packageJson.version

/**
 * The engine version: the package version plus a hash of the configuration.
 * Any change to any configuration value is a new engine version.
 */
export function engineVersion(config: EngineConfig, version: string = packageVersion): string {
  const hash = createHash('sha256').update(canonicalJson(config)).digest('hex')
  return `${version}+${hash.slice(0, 16)}`
}

/** JSON with object keys sorted, so equal configs hash equally whatever their key order. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`
  }
  return JSON.stringify(value)
}
