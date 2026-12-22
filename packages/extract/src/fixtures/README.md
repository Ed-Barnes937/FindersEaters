# Extractor fixtures

These pages are **hand-written, trimmed approximations** of the seed sites' markup (`docs/spec/v0.1.md` section 17.4). They were not saved from live fetches: the repo's tests never touch the network, and the real pages are large and carry other people's copyright. Each one reproduces the structural features the extractor depends on (where JSON-LD sits, how the ingredient block is marked up, what the JSON-LD drops), with short invented recipes.

| File                         | Style of                      | What it exercises                                                                             |
| ---------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------- |
| `bbcgoodfood-jalfrezi.html`  | BBC Good Food                 | JSON-LD drops the comma in "4 eggs beaten"-style lines; HTML block has "For the ..." headings |
| `bbcgoodfood-leek-soup.html` | BBC Good Food                 | Lost commas, single unheaded list, HowToStep method                                           |
| `recipetineats.html`         | WP Recipe Maker               | `@graph`, `HowToSection` method, plugin groups, `publisher`                                   |
| `jamieoliver.html`           | Jamie Oliver                  | Method as one string split on line breaks, `og:site_name`, relative canonical on same domain  |
| `nytcooking.html`            | NYT Cooking                   | Array `recipeYield`, array `image`, `@type` array                                             |
| `seriouseats-device.html`    | Serious Eats (device capture) | Structured-ingredients markup with `<p>` headings, tracking params and fragment in the URL    |
| `microdata-only.html`        | generic                       | Microdata Recipe, no JSON-LD                                                                  |
| `wprm-no-jsonld.html`        | generic WPRM                  | Plugin block only (`html_only`)                                                               |
| `recipe-list.html`           | generic                       | An ItemList of recipes (`recipe_list`)                                                        |

Synthetic cases (two recipes, malformed JSON-LD, unaligned block, limits) are built inline in `extract.test.ts`.
