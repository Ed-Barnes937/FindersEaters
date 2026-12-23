// The V0.1 tag taxonomy (docs/spec/tag-taxonomy.md), as engine configuration.
// The text is the spike's, unchanged: `load_taxonomy_v01` in
// docs/ideation/research/jev-spike/run_spike.py parses it from the spec, and
// thresholds are only valid for the exact template they were tuned on.
// taxonomy.test.ts checks it against the spec and against the query module's copy.

/** One value of a dimension: its label and the definition Clef is given. */
export interface TagValue {
  label: string
  definition: string
}

/**
 * One fixed dimension. A single-valued one is one Clef Choice over its values
 * (plus `none`); a multi-valued one is one Noul per value.
 */
export interface TagDimension {
  cardinality: 'single' | 'multi'
  /** The question, then any rule the spec adds, as one text. */
  question: string
  /** By slug, in taxonomy order. */
  values: Record<string, TagValue>
}

/** The taxonomy, versioned as a whole. Diet is derived, not asked, so it is not here. */
export interface Taxonomy {
  version: string
  /** By dimension slug, in the spike's order. */
  dimensions: Record<string, TagDimension>
}

export const taxonomyV01: Taxonomy = {
  version: 'v01',
  dimensions: {
    meal: {
      cardinality: 'multi',
      question: 'Would a UK home cook serve this as …?',
      values: {
        breakfast: {
          label: 'Breakfast',
          definition:
            'Eaten as the first meal of the day: porridge, eggs on toast, pancakes, granola, a fry-up.',
        },
        lunch: {
          label: 'Lunch',
          definition:
            'A lighter meal suited to the middle of the day: soups, salads, sandwiches, wraps, things on toast, small plates.',
        },
        dinner: {
          label: 'Dinner',
          definition:
            'The main meal of the day, served on its own or with simple sides: curries, pasta dishes, pies, roasts, stews, stir-fries.',
        },
        side: {
          label: 'Side',
          definition:
            'Served alongside a main rather than as a meal: roast potatoes, rice, slaw, garlic bread, dressed greens.',
        },
        dessert: {
          label: 'Dessert',
          definition: 'A sweet course eaten after a meal: puddings, crumbles, tarts, ice cream.',
        },
        baking: {
          label: 'Baking',
          definition:
            'Sweet or savoury bakes eaten between meals or kept in a tin: cakes, biscuits, scones, loaves, bread.',
        },
        snack: {
          label: 'Snack',
          definition:
            'Small savoury bites eaten between meals or as nibbles: dips, energy balls, popcorn, sausage rolls.',
        },
        basics: {
          label: 'Basics',
          definition:
            'A component made to use in other recipes, not eaten on its own: stocks, sauces, dressings, pastry, spice mixes, chutneys.',
        },
      },
    },
    cuisine: {
      cardinality: 'single',
      question:
        'Which culinary tradition would a UK home cook say this dish comes from? tag the tradition the dish is identified with, not where its ingredients come from. Anglicised classics take the tradition they name (spaghetti bolognese is `italian`, chicken tikka masala is `indian`). Fusion takes the dominant tradition. Dishes with no clear tradition (plain roast vegetables, a green salad) are `none`.',
      values: {
        british: {
          label: 'British',
          definition:
            'British and Irish home cooking: roasts, pies, stews, crumbles, fry-ups, cottage pie.',
        },
        french: {
          label: 'French',
          definition: 'French cooking: gratins, bourguignon, quiche, tarte tatin.',
        },
        italian: {
          label: 'Italian',
          definition: 'Italian cooking: pasta dishes, risotto, pizza, Italian-American classics.',
        },
        spanish_portuguese: {
          label: 'Spanish and Portuguese',
          definition: 'Iberian cooking: paella, tortilla, tapas, piri-piri (Portuguese style).',
        },
        greek_turkish: {
          label: 'Greek and Turkish',
          definition: 'Greek, Cypriot and Turkish cooking: moussaka, souvlaki, kofte, pide.',
        },
        middle_eastern: {
          label: 'Middle Eastern',
          definition:
            'Levantine, Persian and Gulf cooking: shawarma, fattoush, khoresh, mezze plates.',
        },
        north_african: {
          label: 'North African',
          definition:
            'Moroccan, Algerian, Tunisian, Libyan and Egyptian cooking: tagines, shakshuka, harissa dishes.',
        },
        african: {
          label: 'African',
          definition: 'Sub-Saharan African cooking: jollof, peanut stews, bobotie, injera dishes.',
        },
        central_eastern_european: {
          label: 'Central and Eastern European',
          definition:
            'German, Austrian, Polish, Hungarian, Russian and Ukrainian cooking: goulash, pierogi, schnitzel.',
        },
        nordic: {
          label: 'Nordic',
          definition:
            'Scandinavian and Finnish cooking: meatballs with lingonberry, gravlax, cinnamon buns.',
        },
        indian: {
          label: 'Indian',
          definition:
            'South Asian cooking (India, Pakistan, Bangladesh, Sri Lanka, Nepal) and British-Indian restaurant dishes: curries, dals, biryanis.',
        },
        chinese: {
          label: 'Chinese',
          definition:
            'Chinese cooking and British-Chinese takeaway dishes: stir-fries, chow mein, sweet and sour, dumplings.',
        },
        japanese: {
          label: 'Japanese',
          definition: 'Japanese cooking: katsu, ramen, teriyaki, donburi.',
        },
        korean: {
          label: 'Korean',
          definition: 'Korean cooking: bibimbap, bulgogi, kimchi dishes.',
        },
        thai: { label: 'Thai', definition: 'Thai cooking: green and red curries, pad thai, larb.' },
        south_east_asian: {
          label: 'South-East Asian',
          definition:
            'Vietnamese, Malaysian, Indonesian, Filipino and Singaporean cooking: pho, rendang, nasi goreng, adobo.',
        },
        mexican: {
          label: 'Mexican',
          definition: 'Mexican and Tex-Mex cooking: tacos, fajitas, chilli con carne, enchiladas.',
        },
        latin_american: {
          label: 'Latin American',
          definition:
            'Central and South American cooking other than Mexican: empanadas, ceviche, feijoada.',
        },
        caribbean: {
          label: 'Caribbean',
          definition: 'Caribbean cooking: jerk, rice and peas, curry goat, roti.',
        },
        american: {
          label: 'American',
          definition:
            'US cooking other than Tex-Mex and Italian-American: burgers, mac and cheese, barbecue, pancakes.',
        },
        none: { label: '-', definition: 'No clear tradition, or a generic preparation.' },
      },
    },
    protein: {
      cardinality: 'multi',
      question:
        'Is X one of the main proteins the dish is built around? A main protein is one a cook would name when describing the dish ("chicken and chorizo stew"). Flavourings and garnishes are not main proteins: two rashers of bacon in a lentil soup are not `pork`; parmesan grated over pasta is not `cheese`.',
      values: {
        chicken: { label: 'Chicken', definition: 'Chicken in any cut or form.' },
        other_poultry: {
          label: 'Turkey and duck',
          definition: 'Turkey, duck, goose and other poultry except chicken.',
        },
        beef: { label: 'Beef', definition: 'Beef and veal, including mince and steak.' },
        pork: {
          label: 'Pork',
          definition: 'Pork, including bacon, ham, gammon, sausages and chorizo.',
        },
        lamb: { label: 'Lamb', definition: 'Lamb and mutton.' },
        game: { label: 'Game', definition: 'Venison, rabbit, pheasant, pigeon and other game.' },
        fish: {
          label: 'Fish',
          definition: 'Finned fish, fresh, frozen, smoked or tinned: salmon, cod, mackerel, tuna.',
        },
        shellfish: {
          label: 'Shellfish',
          definition: 'Prawns, mussels, crab, squid, scallops and other shellfish.',
        },
        egg: {
          label: 'Egg',
          definition:
            'Eggs as a main element of the dish (frittata, shakshuka), not as a binder or glaze.',
        },
        cheese: {
          label: 'Cheese',
          definition:
            'Cheese as a main element (macaroni cheese, halloumi skewers), not as a topping.',
        },
        pulses: {
          label: 'Pulses',
          definition: 'Beans, lentils, chickpeas and peas used as a main element.',
        },
        soy: {
          label: 'Tofu and tempeh',
          definition: 'Tofu, tempeh and edamame as a main element.',
        },
        meat_alternative: {
          label: 'Meat alternatives',
          definition: 'Plant-based or mycoprotein substitutes: Quorn, plant mince, vegan sausages.',
        },
      },
    },
    carb: {
      cardinality: 'multi',
      question:
        'Is X the main starchy base of the meal, as cooked or as the recipe says to serve it?',
      values: {
        rice: {
          label: 'Rice',
          definition: 'Rice of any kind, cooked in the dish or served with it.',
        },
        pasta: { label: 'Pasta', definition: 'Wheat or egg pasta, including gnocchi.' },
        noodles: {
          label: 'Noodles',
          definition: 'Asian-style noodles: egg, rice, udon, soba, glass.',
        },
        potato: {
          label: 'Potato',
          definition: 'Potatoes and sweet potatoes in any form: mash, roast, chips, jackets.',
        },
        bread: {
          label: 'Bread',
          definition: 'Bread, wraps, flatbreads, tortillas, buns and toast as the base.',
        },
        pastry: {
          label: 'Pastry',
          definition: 'Pastry as the base or casing: pies, tarts, pasties, en croute.',
        },
        grains: {
          label: 'Other grains',
          definition:
            'Grains other than rice and wheat pasta: couscous, bulgur, quinoa, pearl barley, polenta, freekeh.',
        },
      },
    },
    method: {
      cardinality: 'single',
      question:
        'What is the defining cooking step of this dish? The defining step is the one that gives the dish its character, usually the longest or last cooking step, not preparation like browning onions first.',
      values: {
        roast: {
          label: 'Roast',
          definition:
            'Cooked uncovered in a hot oven to brown the main item: roast joints, roast vegetables, tray roasts and traybakes of meat or veg.',
        },
        bake: {
          label: 'Bake',
          definition:
            'Cooked in the oven as a mixture, dough, batter or assembled dish: cakes, bread, pies, lasagne, gratins, crumbles.',
        },
        grill: {
          label: 'Grill',
          definition:
            'Cooked by direct radiant heat: under a grill, on a griddle pan or over a barbecue.',
        },
        fry: {
          label: 'Fry',
          definition:
            'Cooked quickly in a pan with a little fat: stir-fries, sautés, pan-fried fish, omelettes, fritters.',
        },
        deep_fry: {
          label: 'Deep fry',
          definition:
            'Submerged in hot oil, or air-fried as a substitute for it: chips, tempura, fried chicken.',
        },
        simmer: {
          label: 'Simmer',
          definition:
            'Cooked in liquid on the hob for under two hours: curries, soups, sauces, risotto, poached and boiled dishes.',
        },
        slow_cook: {
          label: 'Slow cook',
          definition:
            'Cooked at low heat for two hours or more, in any appliance: slow cooker, low oven, or a long hob braise.',
        },
        steam: {
          label: 'Steam',
          definition: 'Cooked in steam: steamed fish, dumplings, steamed puddings.',
        },
        pressure_cook: {
          label: 'Pressure cook',
          definition: 'Cooked under pressure in a pressure cooker or multicooker.',
        },
        no_cook: {
          label: 'No cook',
          definition:
            'No heat applied to the dish as a whole: salads, cold desserts, dips, overnight oats.',
        },
      },
    },
    effort: {
      cardinality: 'single',
      question:
        'How much hands-on effort and skill does this take for a typical home cook? Hands-on time only; waiting time (marinating, slow cooking) does not count.',
      values: {
        easy: {
          label: 'Easy',
          definition:
            'About 20 minutes or less hands-on, basic skills only (chop, stir, fry, boil), one main thing on the go at once.',
        },
        medium: {
          label: 'Medium',
          definition:
            'Up to about an hour hands-on, or a few components to time together, or one technique that needs attention (making a roux, a risotto).',
        },
        hard: {
          label: 'Hard',
          definition:
            'Over an hour hands-on, or demanding technique (laminated or hot-water pastry, tempering, deboning), or many components that must come together at once.',
        },
      },
    },
    equipment: {
      cardinality: 'multi',
      question:
        'Does the recipe as written need X? Only equipment beyond a hob, pans, knives, bowls and basic utensils counts. When the recipe offers alternatives ("in a slow cooker or a low oven"), tag only the first-named, primary route.',
      values: {
        oven: { label: 'Oven', definition: 'Uses the oven for any step.' },
        grill: { label: 'Grill', definition: 'Uses an overhead grill.' },
        slow_cooker: { label: 'Slow cooker', definition: 'Uses a slow cooker.' },
        pressure_cooker: {
          label: 'Pressure cooker',
          definition: 'Uses a pressure cooker or electric multicooker under pressure.',
        },
        air_fryer: { label: 'Air fryer', definition: 'Uses an air fryer.' },
        bbq: { label: 'Barbecue', definition: 'Uses a barbecue or outdoor grill.' },
        microwave: {
          label: 'Microwave',
          definition: 'Uses a microwave for a cooking step (not just to reheat).',
        },
        blender: {
          label: 'Blender',
          definition: 'Uses a blender, stick blender or food processor.',
        },
        electric_mixer: {
          label: 'Electric mixer',
          definition: 'Uses a stand mixer or hand-held electric whisk.',
        },
      },
    },
  },
}
