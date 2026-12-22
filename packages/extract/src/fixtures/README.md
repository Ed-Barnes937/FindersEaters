# Extractor fixtures

**Every fixture here is hand-built. None is a saved copy of a live page.** Agents may not fetch live pages, and the real pages are large and carry other people's copyright. Each page reproduces the structural features the extractor depends on (where JSON-LD sits, how the ingredient block is marked up, what the JSON-LD drops). The two BBC Good Food pages carry the golden set's real ingredient text and headings (R10 jalfrezi, R09 leek soup, `docs/ideation/research/jev-spike/golden.json`) and a test checks them against that file, but their surrounding markup is still our approximation of BBC's. The other pages use short invented recipes.

**Owner checklist item:** replace these with trimmed pages saved from the seed sites (`docs/spec/v0.1.md` section 17.4) so real markup is tested.

| File                         | Style of                      | What it exercises                                                                                       |
| ---------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------- |
| `bbcgoodfood-jalfrezi.html`  | BBC Good Food                 | Golden R10 lines verbatim; JSON-LD drops a comma, HTML block restores it and has "For the ..." headings |
| `bbcgoodfood-leek-soup.html` | BBC Good Food                 | Golden R09 lines verbatim, single unheaded list, HowToStep method                                       |
| `recipetineats.html`         | WP Recipe Maker               | `@graph`, `HowToSection` method, plugin groups, `publisher`                                             |
| `jamieoliver.html`           | Jamie Oliver                  | Method as one string split on line breaks, `og:site_name`, relative canonical on same domain            |
| `nytcooking.html`            | NYT Cooking                   | Array `recipeYield`, array `image`, `@type` array                                                       |
| `seriouseats-device.html`    | Serious Eats (device capture) | Structured-ingredients markup with `<p>` headings, tracking params and fragment in the URL              |
| `microdata-only.html`        | generic                       | Microdata Recipe, no JSON-LD                                                                            |
| `wprm-no-jsonld.html`        | generic WPRM                  | Plugin block only (`html_only`)                                                                         |
| `recipe-list.html`           | generic                       | An ItemList of recipes (`recipe_list`)                                                                  |

Synthetic cases (two recipes, malformed JSON-LD, unaligned block, limits) are built inline in `extract.test.ts`.
