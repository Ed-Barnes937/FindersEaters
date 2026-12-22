import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { extract, extractorVersion } from './index.ts'

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')
}

/** Ingredient lines of a golden-set recipe: the independent source of truth for the BBC fixtures. */
function goldenLines(id: string): string[] {
  const golden = JSON.parse(
    readFileSync(
      new URL('../../../docs/ideation/research/jev-spike/golden.json', import.meta.url),
      'utf8',
    ),
  ) as { recipes: { id: string; ingredients: string[] }[] }
  const recipe = golden.recipes.find((r) => r.id === id)
  if (!recipe) throw new Error(`golden recipe ${id} not found`)
  return recipe.ingredients.map((l) => l.replace(/\s+/g, ' '))
}

function readable(html: string, url: string) {
  const result = extract(html, url)
  if ('unreadable' in result) throw new Error(`unreadable: ${result.unreadable}`)
  return result
}

function jsonLdPage(recipe: unknown, body = ''): string {
  return `<html><head><script type="application/ld+json">${JSON.stringify(recipe)}</script></head><body>${body}</body></html>`
}

const t = (...texts: string[]) => texts.map((text) => ({ text }))

describe('extractorVersion', () => {
  it('is exported as a positive integer for the capture row', () => {
    expect(Number.isInteger(extractorVersion)).toBe(true)
    expect(extractorVersion).toBeGreaterThan(0)
  })
})

describe('seed site fixtures', () => {
  it('BBC Good Food jalfrezi (golden R10): section headings and the comma dropped by JSON-LD come back from the HTML block', () => {
    const r = readable(
      fixture('bbcgoodfood-jalfrezi.html'),
      'https://www.bbcgoodfood.com/recipes/chicken-jalfrezi?utm_source=x',
    )
    expect(r.source.title).toBe('Chicken jalfrezi')
    expect(r.source.ingredientLines).toEqual(
      goldenLines('R10').map((text) =>
        text.startsWith('For the ') ? { text, heading: true } : { text },
      ),
    )
    const texts = r.source.ingredientLines.map((l) => l.text)
    expect(texts).toContain('handful of fresh, chopped coriander leaves')
    expect(r.source.ingredientLines.filter((l) => l.heading).map((l) => l.text)).toEqual([
      'For the sauce',
      'For the meat & veg',
    ])
    expect(r.source.method).toEqual(
      t(
        'Heat the oil and fry the onion until soft.',
        'Add the garlic and spice, then the chicken.',
        'Stir in the tomatoes and peppers and simmer for 20 mins.',
      ),
    )
    expect(r.source.yield).toBe('Serves 4')
    expect(r.source.times).toEqual({ prepTime: 'PT15M', cookTime: 'PT30M' })
    expect(r.provenance).toEqual({
      kind: 'url',
      url: 'https://www.bbcgoodfood.com/recipes/chicken-jalfrezi',
      siteName: 'BBC Good Food',
      imageUrl: 'https://images.immediate.co.uk/jalfrezi.jpg',
      sourceDomain: 'bbcgoodfood.com',
    })
    expect(r.report.warnings).toEqual([])
  })

  it('BBC Good Food leek soup: golden-set lines verbatim, numeric yield as digits', () => {
    const r = readable(
      fixture('bbcgoodfood-leek-soup.html'),
      'https://www.bbcgoodfood.com/recipes/leek-and-potato-soup',
    )
    expect(r.source.title).toBe('Leek and potato soup (vichyssoise)')
    expect(r.source.ingredientLines).toEqual(t(...goldenLines('R09')))
    expect(r.source.yield).toBe('4')
    expect(r.source.times).toEqual({ totalTime: 'PT40M' })
    expect(r.provenance.imageUrl).toBeUndefined()
  })

  it('RecipeTin Eats (WP Recipe Maker): @graph, plugin groups, HowToSection headings, array yield', () => {
    const r = readable(
      fixture('recipetineats.html'),
      'https://www.recipetineats.com/honey-garlic-chicken/',
    )
    expect(r.source.title).toBe('Honey Garlic Chicken')
    expect(r.source.ingredientLines).toEqual([
      { text: 'Chicken', heading: true },
      { text: '600 g chicken thighs' },
      { text: '1 tbsp soy sauce' },
      { text: 'Glaze', heading: true },
      { text: '3 tbsp honey' },
      { text: '2 cloves garlic, minced' },
      { text: '1 tbsp cornflour' },
    ])
    expect(r.source.method).toEqual([
      { text: 'Marinate', heading: true },
      { text: 'Toss the chicken with soy sauce.' },
      { text: 'Cook', heading: true },
      { text: 'Sear the chicken.' },
      { text: 'Add the honey and garlic and glaze.' },
    ])
    expect(r.source.yield).toBe('4 servings')
    expect(r.provenance.imageUrl).toBe(
      'https://www.recipetineats.com/wp-content/uploads/chicken-1x1.jpg',
    )
    expect(r.provenance.siteName).toBe('RecipeTin Eats')
    expect(r.provenance.sourceDomain).toBe('recipetineats.com')
  })

  it('Jamie Oliver: instruction string split on line breaks, relative canonical, og image fallback', () => {
    const r = readable(
      fixture('jamieoliver.html'),
      'https://www.jamieoliver.com/recipes/pasta-recipes/quick-prawn-linguine/?fbclid=abc',
    )
    expect(r.source.method).toEqual(
      t(
        'Cook the linguine in boiling salted water.',
        'Fry the garlic and chilli in oil, then add the prawns.',
        'Toss everything together with a splash of pasta water.',
      ),
    )
    expect(r.source.ingredientLines).toEqual(
      t(
        '200 g linguine',
        '150 g raw peeled king prawns',
        '1 clove of garlic',
        '1 fresh red chilli',
        'olive oil',
      ),
    )
    expect(r.provenance.url).toBe(
      'https://www.jamieoliver.com/recipes/pasta-recipes/quick-prawn-linguine/',
    )
    expect(r.provenance.imageUrl).toBe('https://img.jamieoliver.com/og-linguine.jpg')
    expect(r.provenance.siteName).toBe('Jamie Oliver')
  })

  it('NYT Cooking: @type array, first lettered yield, first image', () => {
    const r = readable(
      fixture('nytcooking.html'),
      'https://cooking.nytimes.com/recipes/1-lemon-roast-chicken',
    )
    expect(r.source.title).toBe('Lemon Roast Chicken')
    expect(r.source.yield).toBe('4 servings')
    expect(r.source.times).toEqual({ prepTime: 'PT10M', cookTime: 'PT1H' })
    expect(r.provenance.imageUrl).toBe('https://static01.nyt.com/images/lemon-chicken-1.jpg')
    expect(r.provenance.sourceDomain).toBe('nytimes.com')
    expect(r.provenance.siteName).toBe('NYT Cooking')
    expect(r.source.ingredientLines).toEqual(
      t('1 (4-pound) chicken', '2 lemons, halved', 'Kosher salt and black pepper'),
    )
  })

  it('Serious Eats device capture: headings from <p> markers, tracking params and fragment dropped', () => {
    const r = readable(
      fixture('seriouseats-device.html'),
      'https://www.seriouseats.com/smashed-burgers',
    )
    expect(r.source.ingredientLines).toEqual([
      { text: 'For the burgers', heading: true },
      { text: '1 pound ground chuck' },
      { text: '4 slices American cheese' },
      { text: '4 soft buns' },
      { text: 'To serve', heading: true },
      { text: '1 tablespoon vegetable oil' },
      { text: '2 pickles, thinly sliced' },
    ])
    expect(r.provenance.url).toBe('https://www.seriouseats.com/smashed-burgers')
    expect(r.source.yield).toBe('4 burgers')
  })
})

describe('microdata and plugin-only pages', () => {
  it('reads a microdata Recipe when there is no JSON-LD', () => {
    const r = readable(fixture('microdata-only.html'), 'https://grans.example.com/pancakes')
    expect(r.source.title).toBe('Pancakes')
    expect(r.source.ingredientLines).toEqual(t('100g plain flour', '2 eggs', '300ml milk'))
    expect(r.source.method).toEqual(
      t('Whisk everything into a batter.', 'Fry ladlefuls until golden.'),
    )
    expect(r.source.yield).toBe('Makes 8')
    expect(r.source.times).toEqual({ prepTime: 'PT5M' })
    expect(r.provenance.imageUrl).toBe('https://cdn.example.com/pancakes.jpg')
    expect(r.provenance.siteName).toBe("Gran's Kitchen")
  })

  it('uses the plugin block alone when there is no JSON-LD, and reports html_only', () => {
    const r = readable(fixture('wprm-no-jsonld.html'), 'https://blog.example.com/tomato-toast')
    expect(r.source.title).toBe('Tomato Toast')
    expect(r.source.ingredientLines).toEqual([
      { text: 'Topping', heading: true },
      { text: '2 tomatoes, sliced' },
      { text: '1 pinch salt' },
    ])
    expect(r.source.method).toEqual([])
    expect(r.report.warnings).toEqual(['html_only'])
  })
})

describe('outcomes without a recipe', () => {
  it('a page of recipe links is recipe_list', () => {
    expect(extract(fixture('recipe-list.html'), 'https://example.com/pasta')).toEqual({
      unreadable: 'recipe_list',
    })
  })

  it('a page with no recipe is no_recipe', () => {
    expect(extract('<html><body><p>Hello</p></body></html>', 'https://example.com/')).toEqual({
      unreadable: 'no_recipe',
    })
  })

  it('a Recipe with no ingredients is not a candidate', () => {
    const html = jsonLdPage({ '@type': 'Recipe', name: 'Empty', recipeIngredient: ['', '  '] })
    expect(extract(html, 'https://example.com/')).toEqual({ unreadable: 'no_recipe' })
  })

  it('more than 200 ingredient lines, or a line over 2000 characters, is too_large', () => {
    const many = Array.from({ length: 201 }, (_, i) => `${i} eggs`)
    expect(
      extract(
        jsonLdPage({ '@type': 'Recipe', name: 'x', recipeIngredient: many }),
        'https://example.com/',
      ),
    ).toEqual({
      unreadable: 'too_large',
    })
    const long = { '@type': 'Recipe', name: 'x', recipeIngredient: ['a'.repeat(2001)] }
    expect(extract(jsonLdPage(long), 'https://example.com/')).toEqual({ unreadable: 'too_large' })
    const steps = {
      '@type': 'Recipe',
      name: 'x',
      recipeIngredient: ['egg'],
      recipeInstructions: Array.from({ length: 201 }, () => 'stir'),
    }
    expect(extract(jsonLdPage(steps), 'https://example.com/')).toEqual({ unreadable: 'too_large' })
  })
})

describe('finding the recipe', () => {
  const base = { '@type': 'Recipe', name: 'A', recipeIngredient: ['1 egg'] }

  it('reads a top-level array, @graph and mainEntity', () => {
    for (const data of [
      [{ '@type': 'WebSite' }, base],
      { '@graph': [base] },
      { '@type': 'WebPage', mainEntity: base },
    ]) {
      expect(readable(jsonLdPage(data), 'https://example.com/a').source.title).toBe('A')
    }
  })

  it('skips a malformed JSON-LD block and still reads the good one', () => {
    const html = `<script type="application/ld+json">{ not json</script>${jsonLdPage(base)}`
    expect(readable(html, 'https://example.com/a').source.title).toBe('A')
  })

  it('prefers the Recipe whose url matches the page, with a multiple_recipes warning', () => {
    const a = { ...base, name: 'A', url: 'https://example.com/a' }
    const b = { ...base, name: 'B', url: 'https://example.com/b' }
    const r = readable(jsonLdPage([a, b]), 'https://example.com/b')
    expect(r.source.title).toBe('B')
    expect(r.report.warnings).toEqual(['multiple_recipes'])
  })

  it('takes the first Recipe when none matches the page url', () => {
    const a = { ...base, name: 'A' }
    const b = { ...base, name: 'B' }
    const r = readable(jsonLdPage([a, b]), 'https://example.com/z')
    expect(r.source.title).toBe('A')
    expect(r.report.warnings).toEqual(['multiple_recipes'])
  })
})

describe('mapping', () => {
  it('strips tags and decodes entities in text, leaving everything else alone', () => {
    const recipe = {
      '@type': 'Recipe',
      name: 'Mac &amp; <em>cheese</em>',
      recipeIngredient: ['  2   cups MACARONI ', '<b>1</b> tsp salt &amp; pepper'],
    }
    const r = readable(jsonLdPage(recipe), 'https://example.com/m')
    expect(r.source.title).toBe('Mac & cheese')
    expect(r.source.ingredientLines).toEqual(t('2 cups MACARONI', '1 tsp salt & pepper'))
  })

  it('method: HowToStep falls back to name, strings split on line breaks', () => {
    const recipe = {
      '@type': 'Recipe',
      name: 'x',
      recipeIngredient: ['egg'],
      recipeInstructions: [{ '@type': 'HowToStep', name: 'Whisk' }, 'Bake.<br>Cool.'],
    }
    expect(readable(jsonLdPage(recipe), 'https://example.com/').source.method).toEqual(
      t('Whisk', 'Bake.', 'Cool.'),
    )
  })

  it('yield: string as is, number as digits, array prefers an element with a letter', () => {
    const y = (recipeYield: unknown) =>
      readable(
        jsonLdPage({ '@type': 'Recipe', name: 'x', recipeIngredient: ['egg'], recipeYield }),
        'https://example.com/',
      ).source.yield
    expect(y('Serves 6')).toBe('Serves 6')
    expect(y(6)).toBe('6')
    expect(y(['6', '6 servings'])).toBe('6 servings')
    expect(y(['6', '8'])).toBe('6')
    expect(y(undefined)).toBeNull()
  })

  it('site name falls back to publisher.name then the domain; only https images are kept', () => {
    const recipe = {
      '@type': 'Recipe',
      name: 'x',
      recipeIngredient: ['egg'],
      publisher: { name: 'The Pub' },
      image: 'http://example.com/i.jpg',
    }
    const r = readable(jsonLdPage(recipe), 'https://www.example.co.uk/x')
    expect(r.provenance.siteName).toBe('The Pub')
    expect(r.provenance.imageUrl).toBeUndefined()
    const bare = readable(
      jsonLdPage({ '@type': 'Recipe', name: 'x', recipeIngredient: ['egg'], image: '/i.jpg' }),
      'https://www.example.co.uk/x',
    )
    expect(bare.provenance.siteName).toBe('example.co.uk')
    expect(bare.provenance.sourceDomain).toBe('example.co.uk')
    expect(bare.provenance.imageUrl).toBe('https://www.example.co.uk/i.jpg')
  })

  it('ignores a canonical link on another registrable domain', () => {
    const html = `<link rel="canonical" href="https://other.com/x">${jsonLdPage({ '@type': 'Recipe', name: 'x', recipeIngredient: ['egg'] })}`
    expect(readable(html, 'https://example.com/x#top').provenance.url).toBe('https://example.com/x')
  })
})

describe('merging with the HTML ingredient block', () => {
  const recipe = (lines: string[]) => ({ '@type': 'Recipe', name: 'x', recipeIngredient: lines })
  const list = (items: string[], head = '') =>
    `<div>${head}<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul></div>`

  it('a partial match keeps the JSON-LD lines unchanged, with no headings, and reports html_block_unaligned', () => {
    const ld = ['4 eggs beaten', '100g flour', '1 tsp salt', '2 tbsp milk', '1 knob butter']
    const html = jsonLdPage(
      recipe(ld),
      `<h3>For the batter</h3>${list(['4 eggs, beaten', '100g flour', '1 tsp salt', '2 tbsp milk', '1 knob of butter'])}`,
    )
    const r = readable(html, 'https://example.com/x')
    expect(r.source.ingredientLines).toEqual(t(...ld))
    expect(r.report.warnings).toEqual(['html_block_unaligned'])
  })

  it('a full match uses the HTML texts, ignores extra HTML items, and puts headings where they sit', () => {
    const html = jsonLdPage(
      recipe(['4 eggs beaten', '100g flour']),
      `${list(['4 eggs, beaten', 'optional extra'], '<h3>Wet</h3>')}${list(['100g flour'], '<b>Dry</b>')}`,
    )
    const r = readable(html, 'https://example.com/x')
    expect(r.source.ingredientLines).toEqual([
      { text: 'Wet', heading: true },
      { text: '4 eggs, beaten' },
      { text: 'Dry', heading: true },
      { text: '100g flour' },
    ])
    expect(r.report.warnings).toEqual([])
  })

  it('does not treat text containing a digit or over 80 characters as a heading', () => {
    const html = jsonLdPage(
      recipe(['1 egg', '2 apples']),
      `<div><h4>Serves 4</h4><ul><li>1 egg</li></ul><p>${'x'.repeat(81)}</p><ul><li>2 apples</li></ul></div>`,
    )
    expect(readable(html, 'https://example.com/x').source.ingredientLines).toEqual(
      t('1 egg', '2 apples'),
    )
  })

  it('JSON-LD alone is used when no block holds 80 percent of the lines', () => {
    const html = jsonLdPage(recipe(['1 egg', '2 apples']), list(['totally', 'different']))
    const r = readable(html, 'https://example.com/x')
    expect(r.source.ingredientLines).toEqual(t('1 egg', '2 apples'))
    expect(r.report.warnings).toEqual([])
  })

  it('matches in order: a block with the lines reversed is unaligned', () => {
    const lines = ['1 egg', '2 apples', '3 pears', '4 plums', '5 figs']
    const html = jsonLdPage(
      recipe(lines),
      list(['1 egg', '3 pears', '2 apples', '4 plums', '5 figs']),
    )
    const r = readable(html, 'https://example.com/x')
    expect(r.source.ingredientLines).toEqual(t(...lines))
    expect(r.report.warnings).toEqual(['html_block_unaligned'])
  })
})

describe('markup inside JSON-LD strings and image fallback', () => {
  const url = 'https://example.com/x'
  const base = { '@type': 'Recipe', name: 'X', recipeIngredient: ['1 egg'] }

  it('keeps block-level boundaries in a recipeInstructions string as separate lines', () => {
    const r = readable(jsonLdPage({ ...base, recipeInstructions: '<p>a</p><p>b</p>' }), url)
    expect(r.source.method).toEqual(t('a', 'b'))
  })

  it('keeps li boundaries in a recipeInstructions string as separate lines', () => {
    const r = readable(
      jsonLdPage({ ...base, recipeInstructions: '<ol><li>a</li><li>b</li></ol>' }),
      url,
    )
    expect(r.source.method).toEqual(t('a', 'b'))
  })

  it('does not fuse block-level markup inside an ingredient string', () => {
    const r = readable(
      jsonLdPage({ ...base, recipeIngredient: ['<p>1 egg</p><p>2 pears</p>'] }),
      url,
    )
    expect(r.source.ingredientLines).toEqual(t('1 egg 2 pears'))
  })

  it('falls back to og:image when the JSON-LD image is an empty string', () => {
    const r = readable(
      jsonLdPage({ ...base, image: '' }).replace(
        '<head>',
        '<head><meta property="og:image" content="https://example.com/og.jpg" />',
      ),
      url,
    )
    expect(r.provenance.imageUrl).toBe('https://example.com/og.jpg')
  })
})

describe('purity', () => {
  it('returns the same result for the same input', () => {
    const html = fixture('bbcgoodfood-jalfrezi.html')
    const url = 'https://www.bbcgoodfood.com/recipes/chicken-jalfrezi'
    expect(extract(html, url)).toEqual(extract(html, url))
  })
})
