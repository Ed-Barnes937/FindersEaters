# The own layer

Reviewed YAML kept in the product repo, curated through pull requests (`docs/spec/food-knowledge-base.md` sections 3, 5, 6 and 9). Ingredients are referenced by slug: an OFF id without `en:`, or an own slug (or an old one kept in `slug_aliases`). One file per concern:

| File                    | Holds                                                                             |
| ----------------------- | --------------------------------------------------------------------------------- |
| `ingredients.yaml`      | own ingredients (`key`, `slug`, `name`, "is a" `parents`)                         |
| `names.yaml`            | names ahead of OFF's, en-gb first, and display names                              |
| `edges.yaml`            | `add`, `remove` or `reclassify` an edge ("is a" or "made from")                   |
| `dietary.yaml`          | the seven tri-state properties, set on high branches                              |
| `measures.yaml`         | canonical measure, item weights and density with `quality`                        |
| `packs.yaml`            | typical packs (`tube` 200 g)                                                      |
| `aisles.yaml`           | aisles on high "is a" branches                                                    |
| `scaling.yaml`          | `whole_only` and `seasoning` flags on high "is a" branches                        |
| `links.yaml`            | an ingredient's Intake24 food code and USDA FDC id                                |
| `protein-branches.yaml` | the hierarchy nodes each `protein` tag gates on                                   |
| `retired.yaml`          | an ingredient that is gone, with `replaced_by`                                    |
| `expectations.yaml`     | names that must resolve to a given ingredient (UK clashes)                        |
| `always-have.yaml`      | the always-have editor's suggested ingredients, most common first                 |
| `accepted-gaps.yaml`    | golden-set ingredients that deliberately do not resolve, with reasons (`kb gaps`) |

`pnpm --filter @finders-eaters/kb kb gaps` checks the dev golden-set ingredients against the built artifact and fails on any that do not resolve and are not accepted. `kb build` downloads the pinned sources, applies this layer and validates. The nine aisle ids are in `src/aisles.ts`; the build fails if an ingredient has no aisle of its own or inherited down "is a". Judged content is listed in `CURATION-NOTES.md`.
