# Curation notes

Judged groups in the own layer, for the PR's "Curation calls". Each section is one builder's
slice; later slices append theirs. Rule used throughout: unknown beats wrong, so where one size
or one aisle did not dominate, the fact is left out or marked `estimate`.

## Aisles and typical packs (#39 part 1)

Aisle ids live in `src/aisles.ts`; the nine and their walk order are verbatim from
`docs/spec/shopping-list.md` section 9. `aisles.yaml` puts an aisle on every one of OFF's high
roots (an explicit `other` where nothing shops for it) so the build can fail on any ingredient
with none. A nearer override wins; ties between two parents are broken with an explicit entry.

Judged:

- **Herbs.** OFF has one entry per herb for fresh and dried. Fresh in Fruit & veg for the herbs
  UK recipes mostly buy fresh (parsley, coriander leaf, basil, mint, chives, dill, chervil,
  tarragon, thyme, rosemary, sage, lemongrass); every other herb (oregano, marjoram, bay,
  za'atar, herbes de Provence) and the `dried-*` entries OFF has go to Spices & seasonings.
  A "dried basil" line parent-resolves to its own `dried-basil` entry; fresh-or-dried for the
  bare herb is a guess for thyme, rosemary and sage.
- **Spice seeds** (cumin, coriander seed, fennel, celery, aniseed, cardamom seed, fenugreek,
  black cumin, dill seed, mustard seed) sit under OFF's `seed`, which is Cupboard; moved to Spices.
- **Pulses.** `legume` to Cupboard (dried and tinned). Fresh `pea`, `green-bean`, `runner-bean`,
  `sweetcorn` and bean sprouts back to Fruit & veg; `frozen-peas` (own) to Frozen.
- **Fresh ginger** Fruit & veg, ground ginger Spices, ginger paste condiments. Garlic and onion
  powders, dried garlic and dehydrated onion Spices.
- **Olives, capers, coconut (milk), cocoa, coffee, tea, vanilla, quinoa, yeast, jam, spreads**
  to Cupboard. Pickles and chilli/garlic/ginger pastes to Oils, sauces & condiments.
- **Puff pastry** to Frozen as the spec says; most of it is bought chilled, so this may move.
  Other doughs and pastry Cupboard; sourdough (bread) Bakery.
- **Fresh pasta** (`fresh-pasta`) to Dairy & eggs as the spec says (UK chilled); dried pasta,
  noodles, lasagne sheets Cupboard. OFF has no fresh versus dried lasagne.
- **Tofu** Dairy & eggs (spec); tempeh, hummus, guacamole, ready-made dishes left in Other.
- **Other**: all drinks and juices (no drinks aisle yet, spec), alcohol, additives, flavourings,
  extracts, proteins and unclassified OFF branches. These are not shopping-list foods yet.
- **Own golden-set ingredients** added so every golden line has a home: cake and strong bread
  flour, ground cumin and coriander, chilli flakes, saffron, choy sum, stock cubes (vegetable,
  beef, chicken), naan, crusty bread, egg noodles, orzo, jarred roasted red peppers, balti and
  tikka paste, beef brisket, ribeye, stewing beef, floury potatoes, Shaoxing wine, ale, frozen
  peas. Parent edges are "is a"; no dietary, measure or `seasoning` facts yet (later slices).

Typical packs (`packs.yaml`), all UK supermarket sizes. `source`: the 400 g tin of tomatoes
(spec). Everything else `estimate`, judged: butter 250 g block, margarine 500 g tub, creams
300 ml, yoghurts 500 g, feta 200 g, eggs box of 6 (12 is also common), mince 500 g, flours 1.5 kg
(plain, self-raising, strong), sugars 1 kg (granulated, caster) and 500 g (icing, light brown),
spaghetti 500 g, fresh pasta 300 g, dark chocolate bar 100 g, olive oils 500 ml, vegetable and
sunflower oil 1 l, jam jar 340 g, curry paste jar 283 g, jarred peppers 280 g, canned tuna 145 g,
puff pastry 320 g, mushrooms punnet 250 g, coriander and basil pack 30 g, tinned chickpeas and
beans 400 g (gross tin weight, not drained weight), coconut milk 400 ml, tomato purée tube 200 g.
Deliberately left without a pack because no size dominates: stock cubes (6, 8, 10 or 12),
milk, bread, spices, jars of sauce, bunch of coriander (no weight source), rice (500 g and 1 kg).

Always-have suggestions (`always-have.yaml`): salt, black pepper, olive oil, vegetable oil,
plain flour, exactly the spec's list.

## Scaling flags and dietary properties (#39 part 2)

`scaling.yaml` holds `whole_only` and `seasoning`; the lists are the spec's (scaling.md section 6),
put on high branches. Judged:

- **whole_only on `chili-pepper` and `egg`** covers every descendant (egg powder, chilli flakes).
  The spec says "chillies when counted", and the scale module only rounds a counted line, so no
  per-form `false` overrides were added. QUESTION for the scale module (#46): check the line is a count.
- **`clove`** is the spice (OFF's `garlic-clove` is separate); `cardamom-pod`, `green-cardamom` and
  `black-cardamom` all flagged because OFF files the colours beside the pod, not under it.
- **bay leaf** is both flags (a herb, but counted in leaves; the note shown is whole-only first).
- **seasoning on `spice`** takes in curry powders, curry and spice pastes, garam masala and other blends.
  Fresh ginger (also under `spice` in OFF) and the mild peppers OFF files under chilli (banana,
  friggitello, Hungarian, pimiento) are `false`; ground ginger `true`.
- **Dried herbs**: the `dried-*` entries and oregano, marjoram, thyme, rosemary, sage, za'atar and
  herbes de Provence are flagged (thyme, rosemary and sage are fresh or dried, a guess, so fresh
  thyme gets the note too). Fresh parsley, coriander, basil, mint, chives, dill, chervil and tarragon are not.
- **MSG** is not in OFF: added as an own ingredient (`monosodium-glutamate`, name "MSG", Spices aisle).

Dietary properties (`dietary.yaml`): "no" only where a whole branch is plain, "unknown" where it is
mixed. Judged:

- **Plain branches** `vegetable`, `fruit`, `mushroom`, `legume`, `salt`, `herb`, `pepper`: no on all seven
  (peanut and `nut` override to yes for nuts; coconut is no). A chocolate and coconut filling OFF
  files under fruit is explicitly unknown. `spice` is no on the animal and milk and egg properties but
  not gluten or nuts; `mixed-spices` gluten and `curry-paste` and `stock-cube` everything are unknown.
- **Animal branches**: meat and poultry yes for meat; fish and shellfish yes for fish; egg and dairy
  yes with other animal product yes (as the OFF seeding in the build does); honey and gelatin other
  animal product yes. Animal fat (lard, suet, tallow) counts as meat for the vegetarian tags.
  `prawn` is not in OFF, so there is no prawn ingredient yet; shrimp, crab, mussel and squid are fish and shellfish yes via `shellfish`.
- **Gluten**: yes on wheat, barley, rye, spelt, standard oat, gluten, wheat flour, bread, pasta,
  biscuit, cake, seitan and own egg noodles; no on rice, corn, buckwheat, quinoa, corn starch. Gluten-free
  variants of bread or pasta would need a child with an explicit no. Naan's milk is left unknown (vegan
  naan exists); parmesan is not in OFF so it has no value.
- **Brand-variable**: soy sauce gluten yes (tamari unknown), Worcestershire sauce fish yes and gluten unknown
  (malt vinegar), fish sauce fish yes, mayonnaise egg yes. Stock cubes unknown except the meat and
  poultry facts of beef, chicken and vegetable cubes; broths named for a meat are meat yes.
- Not set at all (reads unknown): chocolate, margarine, pastry, wine, beer, ready sauces, pasta and noodles
  other than egg noodles, cheese rennet.

### Not fixed

- **Retired ids**: measures, aisle and dietary on a retired id do not follow `replaced_by`. The specs
  only ask for `replaced_by` to be followed when re-resolving a recipe line or a correction
  (food-knowledge-base.md section 8), not for facts, and retired ingredients are not resolved to, so
  nothing reads their facts. Left as is.

## Gap list and accepted gaps (#39 part 3)

`pnpm kb gaps` resolves every dev-split golden-set ingredient string against the artifact snapshot and
fails on any that neither resolves nor is in `own/accepted-gaps.yaml`. Judged:

- **`prawn` and `parmesan`** added as own ingredients (OFF has neither). Prawn is under `shellfish`,
  not `shrimp`: UK use treats them as near-synonyms but they are not the same animal, so the claim
  stays one level up; it inherits meat-and-fish and fish and shellfish yes. Parmesan is under `cheese`
  (not `parmigiano-reggiano`, which is the protected name); it inherits the cheese dietary facts, so
  gluten, egg and nuts stay unknown and vegetarian is not claimed (rennet). No pack: no size dominates.
- **"salt and vinegar crisps"** is accepted as a gap: a bought snack, not an ingredient.
- **Parent resolution** drops leading modifier words ("unwaxed lemon" to lemon, "greek yoghurt" to
  yogurt, "all-purpose flour" to flour, which is a broad parent for a US name of plain flour).
- Only the dev split is read; held-out lines are never opened, so `prawn` and `parmesan` rest on
  `docs/research/seed-coverage.md`, not on a check.

## Fix round 1 (#39 review)

- **Seasoning on spices OFF files elsewhere**: cumin, coriander-seed, fennel-seed, aniseed, celery-seed,
  dill-seed, sumac, garlic-powder, onion-powder, dried-garlic and dehydrated-onion are `seasoning: true`
  (scaling.md section 6 says "ground and whole spices"). `own-artifact.test.ts` fails for any Spices-aisle
  ingredient left false, except fresh herbs (under `herb`) and a short listed set: curing salts (a
  preserving agent, not seasoned to taste) and hemp or perilla oils, hemp flour and herbal tea (OFF
  files them under herb).
- **"coriander"**: OFF's `coriander` is the plant (shopped dried); recipes mean the leaf. Rather than
  move the aisle of the whole branch, "coriander" is a UK name of `coriander-leaf`, which has the
  Fruit & veg aisle and the 30 g pack. Ground coriander and seed still resolve by their own names.
- **Plant milk and dried fruit**: soy-milk is Dairy & eggs like the other plant milks; sultana and
  prune are Cupboard, matching the dried-fruit rule.
- **whole_only false overrides** on non-counted forms under egg and chili-pepper: fish roe, meringue,
  egg powders and derivatives, chilli powders, pastes, purees, flakes, chilli in vinegar and the seed oil.
  Liquid egg, egg white and egg yolk stay inherited (recipes count them: "2 egg whites"). The #46
  counted-line dependency still stands: the scale module only rounds a counted line, so these
  overrides are a second guard, not the only one.
- **Gap list** prints a `parent: <name> -> <slug> (origins)` line per parent resolution.
- Deleted the `slugs.txt`, `tree.txt` and `roots.txt` OFF dumps; `build.test.ts` covers own-layer
  slugs that do not exist.
