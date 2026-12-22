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
