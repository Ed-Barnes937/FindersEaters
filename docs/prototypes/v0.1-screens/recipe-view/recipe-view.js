// Recipe view prototype (#82). States, not working logic: every value below is fake data
// written out by hand for one state. Nothing is computed, stored or sent anywhere.
// Each page is a shell <body data-state="..."> that loads this file; the index lists them all.
// Add ?bare to a page URL to hide the prototype strip (used for screenshots).
(function () {
  'use strict';

  // ---------- Icons (inline SVG, colour from currentColor so tokens drive them) ----------
  const svg = (d, size, extra) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra || ''}>${d}</svg>`;
  const HEART = 'M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z';
  const I = {
    back: svg('<path d="M15 5l-7 7 7 7"/>', 20),
    heart: svg(`<path d="${HEART}"/>`, 24),
    heartOn: svg(`<path d="${HEART}" fill="currentColor"/>`, 24),
    more: svg('<circle cx="12" cy="5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="19" r="1.4" fill="currentColor"/>', 24),
    out: svg('<path d="M9 5h10v10M19 5L6 18"/>', 14),
    minus: svg('<path d="M6 12h12"/>', 20),
    plus: svg('<path d="M12 6v12M6 12h12"/>', 20),
    x: svg('<path d="M7 7l10 10M17 7L7 17"/>', 16),
    info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/>', 16),
    scale: svg('<path d="M4 12h16M14 6l6 6-6 6"/>', 16),
    clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', 16),
    edit: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/>', 18),
    trash: svg('<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>', 18),
  };

  // ---------- Shared copy (verbatim from the specs and BRIEF.md) ----------
  const DIET_NOTE = 'A guide, not allergen safety. Check packaged ingredients like stock and soy sauce.';
  const timesLine = (f) => `Scaled ${f}. Cooking times and tin or pan sizes are as written - check the method.`;
  const N = {
    whole: (from) => `Rounded from ${from}`,
    tin: 'Part tin - keep the rest',
    pack: 'Part pack - keep the rest',
    seasoning: 'Strong flavour - start with less and add to taste',
  };

  // ---------- Recipes (fake data) ----------
  const DAL_LINES = [
    { t: '1 cup red lentils, rinsed', hint: '(200 g)' },
    { t: '3 cups water', hint: '(750 ml)' },
    { t: '½ tsp ground turmeric' },
    { t: '1 tsp salt' },
    { sec: 'For the tarka' },
    { t: '2 tbsp ghee or butter' },
    { t: '1 onion, finely chopped' },
    { t: '3 garlic cloves, finely chopped' },
    { t: '1 tbsp finely grated ginger' },
    { t: '1 tsp cumin seeds' },
    { t: '1 green chilli, finely sliced' },
    { t: 'coriander, to serve' },
  ];
  const dal = {
    title: 'Tarka dal', back: 'Recipes',
    prov: { from: 'RecipeTin Eats' },
    facts: ['40 min', 'Easy', 'Last cooked 12 Dec'],
    tags: [['Meal', ['Dinner']], ['Cuisine', ['Indian']], ['Main protein', ['Pulses']], ['Method', ['Simmer']], ['Effort', ['Easy']], ['Diet', ['Vegetarian', 'Gluten free']]],
    yours: ['freezes well', 'weeknight'],
    serv: { val: '4 servings' },
    lines: DAL_LINES,
    method: [
      'Put the lentils, water and turmeric in a saucepan. Bring to the boil, then simmer for 20 minutes, stirring now and then, until soft.',
      'Stir in the salt. Add a splash of water if it is too thick.',
      'For the tarka, heat the ghee in a small frying pan and fry the onion for 5 minutes until golden.',
      'Add the garlic, ginger, cumin seeds and chilli and fry for 1 minute more.',
      'Pour the tarka over the dal and scatter with coriander.',
    ],
  };

  const chilliBase = {
    title: 'Chilli con carne', back: 'Recipes', fav: true,
    prov: { from: 'BBC Good Food' },
    facts: ['1 hr 30 min', 'Easy', 'Last cooked 1 Dec'],
    tags: [['Meal', ['Dinner']], ['Cuisine', ['Mexican']], ['Main protein', ['Beef']], ['Carb', ['Rice']], ['Method', ['Simmer']], ['Effort', ['Easy']], ['Diet', ['Gluten free', 'Dairy free']]],
    yours: ['freezes well'],
    method: [
      'Heat the oil in a large pan and fry the onions for 8 minutes until soft. Add the garlic, chilli powder and cumin and cook for 1 minute.',
      'Turn up the heat, add the mince and brown it, breaking it up as you go.',
      'Pour in the stock and tomatoes, add the bay leaves, then simmer gently for 1 hour, stirring now and then.',
      'Stir in the kidney beans and cook for 10 minutes more. Season and serve with rice.',
    ],
  };
  const chilli15 = Object.assign({}, chilliBase, {
    serv: { val: '6 servings', factor: '×1.5' },
    lines: [
      { t: '[[1½]] tbsp vegetable oil' },
      { t: '[[3]] large onions, finely chopped' },
      { t: '[[3]] garlic cloves, crushed' },
      { t: '[[1½]] tsp hot chilli powder' },
      { t: '[[1½]] tsp ground cumin' },
      { t: '[[750]]g lean beef mince' },
      { t: '[[450]]ml beef stock' },
      { t: '[[3]] x 400g cans chopped tomatoes' },
      { t: '[[1½ tins (600 g)]] kidney beans, drained', note: N.tin },
      { t: '[[5]] bay leaves', note: N.whole('4½') },
      { t: '[[1½]] cups long grain rice, to serve', hint: '(280 g)' },
      { t: 'salt and pepper, to taste' },
    ],
  });
  const chilli2 = Object.assign({}, chilliBase, {
    serv: { val: '8 servings', factor: '×2' },
    lines: [
      { t: '[[2]] tbsp vegetable oil' },
      { t: '[[4]] large onions, finely chopped' },
      { t: '[[4]] garlic cloves, crushed' },
      { t: '[[2]] tsp hot chilli powder', note: N.seasoning },
      { t: '[[2]] tsp ground cumin', note: N.seasoning },
      { t: '[[1 kg]] lean beef mince' },
      { t: '[[600]]ml beef stock' },
      { t: '[[4]] x 400g cans chopped tomatoes' },
      { t: '[[2 tins]] kidney beans, drained' },
      { t: '[[6]] bay leaves', note: N.seasoning },
      { t: '[[2]] cups long grain rice, to serve', hint: '(370 g)' },
      { t: 'salt and pepper, to taste' },
    ],
  });

  const buns = {
    title: 'Hot cross buns', back: 'Recipes',
    prov: { own: true },
    facts: ['2 hr 45 min', 'Medium', 'Not cooked yet'],
    tags: [['Meal', ['Baking']], ['Cuisine', ['British']], ['Carb', ['Bread']], ['Method', ['Bake']], ['Effort', ['Medium']], ['Equipment', ['Oven']], ['Diet', ['Vegetarian']]],
    yours: ['Easter'],
    serv: { val: '18 buns', factor: '×1.5' },
    lines: [
      { t: '[[750]]g strong white bread flour' },
      { t: '[[1½ x 7g sachets (10 g)]] fast-action yeast', note: N.pack },
      { t: '[[110]]g caster sugar' },
      { t: '[[1½]] tsp ground cinnamon' },
      { t: '[[230]]g mixed dried fruit' },
      { t: '[[450]]ml warm milk' },
      { t: '[[75]]g butter, melted' },
      { t: '[[2]] eggs, beaten', note: N.whole('1½') },
      { sec: 'For the crosses' },
      { t: '[[110]]g plain flour' },
      { t: '[[6]] tbsp water' },
      { sec: 'For the glaze' },
      { t: '[[3]] tbsp apricot jam' },
    ],
    method: [
      'Mix the flour, yeast, sugar, cinnamon and dried fruit in a large bowl. Add the milk, butter and egg and bring together into a soft dough.',
      'Knead for 10 minutes, then cover and leave to rise for 1 hour until doubled.',
      'Shape into 12 balls, set them on a lined tray and leave to rise for 45 minutes.',
      'Mix the flour and water into a paste and pipe a cross on each bun. Bake at 200C for 20 minutes, then brush with warm jam.',
    ],
  };

  const loaf = {
    title: 'Banana bread', back: 'Recipes',
    prov: { book: 'The Sunday Baker', page: 48 },
    facts: ['1 hr 15 min', 'Easy', 'Last cooked 8 Nov'],
    tags: [['Meal', ['Baking', 'Snack']], ['Cuisine', ['British']], ['Method', ['Bake']], ['Effort', ['Easy']], ['Equipment', ['Oven']], ['Diet', ['Vegetarian']]],
    yours: [],
    serv: { val: '2 loaves', factor: '×2' },
    lines: [
      { t: '[[6]] ripe bananas, mashed' },
      { t: '[[200]]g butter, softened' },
      { t: '[[300]]g light brown sugar' },
      { t: '[[4]] eggs' },
      { t: '[[450]]g self-raising flour' },
      { t: '[[2]] tsp baking powder' },
      { t: '[[2]] tsp ground cinnamon', note: N.seasoning },
      { t: '[[100]]g walnuts, chopped' },
    ],
    method: [
      'Heat the oven to 180C and line a 900g loaf tin.',
      'Beat the butter and sugar until pale, then beat in the eggs one at a time and stir in the bananas.',
      'Fold in the flour, baking powder, cinnamon and walnuts.',
      'Scrape into the tin and bake for 1 hour, until a skewer comes out clean.',
    ],
  };

  const soup = {
    title: 'Granny’s leek and potato soup', back: 'Recipes',
    prov: { own: true },
    facts: ['50 min', 'Easy', 'Last cooked 20 Oct'],
    tags: [['Meal', ['Lunch', 'Dinner']], ['Cuisine', ['British']], ['Carb', ['Potato']], ['Method', ['Simmer']], ['Effort', ['Easy']], ['Equipment', ['Blender']]],
    yours: ['from Gran'],
    serv: { unknown: true },
    lines: [
      { t: '3 leeks, sliced' },
      { t: '2 large potatoes, peeled and diced' },
      { t: '1 onion, chopped' },
      { t: 'a knob of butter' },
      { t: '1 litre chicken stock' },
      { t: '100ml double cream' },
      { t: 'salt and pepper' },
    ],
    method: [
      'Melt the butter in a large pan and soften the leeks and onion for 10 minutes without colouring.',
      'Add the potatoes and stock, bring to the boil and simmer for 25 minutes.',
      'Blend until smooth, stir in the cream and season.',
    ],
  };

  const pasta = {
    title: 'Fennel and sausage pasta', back: 'Plan',
    prov: { book: 'Weeknight Kitchen', page: 112 },
    facts: ['30 min', 'Easy', 'Last cooked 8 Dec'],
    tags: [['Meal', ['Dinner']], ['Cuisine', ['Italian']], ['Main protein', ['Pork']], ['Carb', ['Pasta']], ['Method', ['Simmer']], ['Effort', ['Easy']]],
    yours: ['weeknight'],
    serv: { val: '2 servings', factor: '×½', plan: true },
    lines: [
      { t: '[[½]] tbsp olive oil' },
      { t: '[[3]] pork sausages, skins removed' },
      { t: '[[½]] fennel bulb, finely sliced' },
      { t: '[[1]] garlic clove, sliced' },
      { t: '[[½]] tsp fennel seeds' },
      { t: '[[½ tin (200 g)]] chopped tomatoes', note: N.tin },
      { t: '[[180]]g rigatoni' },
      { t: '[[20]]g parmesan, finely grated' },
      { t: '[[½]] lemon, zested' },
    ],
    method: [
      'Heat the oil and fry the sausage meat, breaking it up, until browned.',
      'Add the fennel, garlic and fennel seeds and cook for 5 minutes until soft.',
      'Add the tomatoes and simmer for 10 minutes while the pasta cooks.',
      'Toss the pasta through the sauce with a splash of pasta water, the parmesan and lemon zest.',
    ],
    foot: { sec: 'In this plan · Any day' },
  };

  const tikka = {
    title: 'Chicken tikka masala', back: 'Recipes',
    prov: { from: 'BBC Good Food' },
    review: 3,
    facts: ['1 hr 10 min', 'Medium', 'Not cooked yet'],
    tags: [['Meal', ['Dinner']], ['Cuisine', ['Indian']], ['Main protein', ['Chicken']], ['Carb', ['Rice']], ['Method', ['Simmer']], ['Effort', ['Medium']], ['Diet', ['Gluten free']]],
    yours: ['friday night'],
    serv: { val: '4 servings' },
    lines: [
      { sec: 'For the marinade' },
      { t: '4 skinless chicken breasts, cut into chunks' },
      { t: '150g natural yogurt' },
      { t: '1 tbsp garam masala' },
      { t: 'a thumb-sized piece of ginger, grated' },
      { t: '3 garlic cloves, crushed' },
      { sec: 'For the sauce' },
      { t: '25g butter' },
      { t: '1 onion, finely chopped' },
      { t: '2 tbsp tikka masala paste' },
      { t: '1 x 400g can chopped tomatoes' },
      { t: '150ml double cream' },
      { t: 'coriander, to serve' },
      { t: 'salt and pepper, to taste' },
    ],
    method: [
      'Mix the chicken with the yogurt, garam masala, ginger and garlic. Leave for at least 30 minutes.',
      'Melt the butter and fry the onion for 8 minutes. Stir in the paste and cook for 1 minute.',
      'Add the tomatoes and simmer for 15 minutes, then add the chicken and cook for 15 minutes more.',
      'Stir in the cream, season and scatter with coriander.',
    ],
  };

  const curry = {
    title: 'Thai green curry', back: 'Recipes',
    prov: { from: 'RecipeTin Eats' },
    reading: true,
    facts: ['Not cooked yet'],
    tags: [],
    yours: [],
    serv: null,
    lines: [
      { t: '2 tbsp vegetable oil' },
      { t: '4 tbsp Thai green curry paste' },
      { t: '400ml coconut milk' },
      { t: '1 cup chicken stock' },
      { t: '500g chicken thighs, sliced' },
      { t: '1 tbsp fish sauce' },
      { t: '2 tsp sugar' },
      { t: '4 makrut lime leaves' },
      { t: '1 cup Thai basil leaves' },
    ],
    method: [
      'Fry the curry paste in the oil for 2 minutes until fragrant.',
      'Add the coconut milk, stock, chicken, fish sauce, sugar and lime leaves. Simmer for 10 minutes.',
      'Stir through the basil and serve with rice.',
    ],
  };

  // Short title so the overflow menu, anchored under the More button, leaves it readable.
  const harira = {
    title: 'Harira', back: 'Recipes',
    prov: { from: 'BBC Good Food' },
    facts: ['1 hr', 'Easy', 'Last cooked 20 Oct'],
    tags: [['Meal', ['Lunch', 'Dinner']], ['Cuisine', ['North African']], ['Main protein', ['Lamb', 'Pulses']], ['Method', ['Simmer']], ['Effort', ['Easy']], ['Diet', ['Dairy free']]],
    yours: [],
    serv: { val: '4 servings' },
    lines: [
      { t: '1 tbsp olive oil' },
      { t: '250g diced lamb' },
      { t: '1 onion, chopped' },
      { t: '1 tsp ground cinnamon' },
      { t: '1 x 400g can chopped tomatoes' },
      { t: '1 x 400g can chickpeas, drained' },
      { t: '100g red lentils' },
      { t: '1.2 litres stock' },
    ],
    method: ['Brown the lamb in the oil, then soften the onion.', 'Add the cinnamon, tomatoes, lentils and stock. Simmer for 40 minutes.', 'Stir in the chickpeas, heat through and serve with lemon.'],
  };

  // ---------- States ----------
  const STATES = [
    { id: 'base', name: 'Base view, as written', desc: 'Provenance linking out, favourite off, facts, fixed tags as search links with the dietary note under Diet, your tags, servings stepper at ×1 (original text, metric hints on cup lines), method, Add to plan.', r: dal },
    { id: 'base-favourite-add-tag', name: 'Favourite on, adding a tag', desc: 'Same recipe with the heart on and "+ Add tag" open: the field, autocomplete from the household’s tags (case-insensitive) and the option to add a new one.', r: Object.assign({}, dal, { fav: true }), addTag: true },
    { id: 'scaled', name: 'Scaled ×1.5', desc: 'Stepper at 6 servings (recipe serves 4), factor badge, the times-and-sizes line, changed quantities marked, whole-only rounding (bay leaves), part tin, metric hint scaled with the line.', r: chilli15 },
    { id: 'scaled-x2', name: 'Scaled ×2', desc: 'Stepper at 8 servings: seasoning notes (above ×1.5), g promoted to kg, pack count scaled while the pack size stays, metric hint.', r: chilli2 },
    { id: 'makes-half', name: 'Makes-recipe, half batches', desc: '"Makes 12": the stepper moves 6, 12, 18, 24 and shows 18 buns at ×1.5. Part pack (yeast sachet) and whole-only eggs.', r: buns },
    { id: 'makes-whole', name: 'Makes-recipe, whole batches', desc: '"Makes 1 loaf": the stepper moves 1, 2, 3 and shows 2 loaves at ×2. Book provenance. No user tags yet.', r: loaf },
    { id: 'unknown-servings', name: 'Servings unknown', desc: 'No stepper: "Servings unknown" with Set servings. Lines as written. No diet tags, so no dietary note.', r: soup },
    { id: 'set-servings', name: 'Set servings sheet', desc: 'The small sheet Set servings opens: serves or makes, a number, saved as a correction to the recipe.', r: soup, overlay: 'servings' },
    { id: 'plan-item', name: 'Opened from a plan item', desc: 'Back goes to Plan. The stepper is labelled "For this plan" and edits that plan item: 2 servings of a recipe that serves 4 (×½), with a part tin. The bar shows the plan item instead of Add to plan.', r: pasta },
    { id: 'needs-review', name: 'Things to check', desc: 'The "3 things to check" banner under provenance, linking to the review screen.', r: tikka },
    { id: 'still-being-read', name: 'Still being read', desc: 'A partial read: lines and method as written, no fixed tags, no stepper and no metric hints until the read finishes. Your tags and Add to plan still work.', r: curry },
    { id: 'delete-menu', name: 'Overflow menu', desc: 'The overflow menu: Review and correct, Delete.', r: harira, overlay: 'menu' },
    { id: 'delete-confirm', name: 'Delete confirmation', desc: 'Delete asks first and says what else is affected.', r: harira, overlay: 'delete' },
  ];

  // ---------- Rendering ----------
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const amounts = (s) => esc(s).replace(/\[\[(.+?)\]\]/g, '<span class="amt">$1</span>');
  const slug = (s) => s.toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, '');
  const DIM = { Meal: 'meal', Cuisine: 'cuisine', 'Main protein': 'protein', Carb: 'carb', Method: 'method', Effort: 'effort', Equipment: 'equipment', Diet: 'diet' };

  function provenance(p) {
    if (p.from) return `<p class="prov"><a href="#original" title="Opens the original page">From ${esc(p.from)} ${I.out}</a></p>`;
    if (p.book) return `<p class="prov">${esc(p.book)}${p.page ? `, page ${p.page}` : ''}</p>`;
    return '<p class="prov">Our recipe</p>';
  }

  function servings(s) {
    if (!s) return '';
    if (s.unknown) {
      return `<div class="serv"><div class="serv-row"><span class="unknown">Servings unknown</span><span class="dot" aria-hidden="true">·</span><button class="text-btn" type="button">Set servings</button></div></div>`;
    }
    const badge = s.factor ? `<span class="badge" aria-label="Scaled ${esc(s.factor)}">${esc(s.factor)}</span>` : '';
    return `<div class="serv">${s.plan ? '<span class="label">For this plan</span>' : ''}
      <div class="serv-row"><div class="stepper"><button type="button" aria-label="Fewer">${I.minus}</button><span class="val">${esc(s.val)}</span><button type="button" aria-label="More">${I.plus}</button></div>${badge}</div>
      ${s.plan ? '<p class="helper">Changes this plan item only.</p>' : ''}</div>`;
  }

  function fixedTags(tags) {
    if (!tags.length) return '';
    const rows = tags.map(([label, values]) => {
      const chips = values.map((v) => `<a class="chip" href="#q=${DIM[label]}:${slug(v)}" title="/recipes?q=${DIM[label]}:${slug(v)}">${esc(v)}</a>`).join('');
      const note = label === 'Diet' ? `<p class="diet-note">${I.info}<span>${DIET_NOTE}</span></p>` : '';
      return `<dt>${esc(label)}</dt><dd><div class="chips">${chips}</div>${note}</dd>`;
    }).join('');
    return `<h2 class="sec">Tags</h2><dl class="tags">${rows}</dl><a class="text-btn edit-tags" href="#review">Edit tags</a>`;
  }

  function yourTags(tags, adding) {
    const chips = tags.map((t) => `<span class="chip removable">${esc(t)}<button type="button" aria-label="Remove ${esc(t)}">${I.x}</button></span>`).join('');
    const add = adding
      ? `<div class="tag-add"><div class="field"><span>Fri</span><span class="caret" aria-hidden="true"></span><span class="grow"></span><button class="icon-btn" type="button" aria-label="Cancel">${I.x}</button></div>
         <ul class="ac" role="listbox"><li role="option"><span><mark>fri</mark>day night</span></li><li role="option" class="new">${I.plus}<span>Add "Fri"</span></li></ul></div>`
      : '<button class="chip add" type="button">+ Add tag</button>';
    return `<h2 class="sec">Your tags</h2>${adding ? `<div class="chips">${chips}</div>${add}` : `<div class="chips">${chips}${add}</div>`}`;
  }

  function ingredients(r) {
    const scaled = r.serv && r.serv.factor;
    const lines = r.lines.map((l) => {
      if (l.sec) return `<li class="ing-sec">${esc(l.sec)}</li>`;
      const hint = l.hint ? ` <span class="hint">${esc(l.hint)}</span>` : '';
      const note = l.note ? `<div class="snote">${I.scale}<span>${esc(l.note)}</span></div>` : '';
      return `<li>${amounts(l.t)}${hint}${note}</li>`;
    }).join('');
    const times = scaled ? `<p class="times">${I.clock}<span>${esc(timesLine(r.serv.factor))}</span></p>` : '';
    return `<h2 class="sec">Ingredients</h2>${times}<ul class="ings">${lines}</ul>`;
  }

  function method(steps) {
    return `<h2 class="sec">Method</h2><ol class="method">${steps.map((s, i) => `<li><span class="n">${i + 1}</span><span>${esc(s)}</span></li>`).join('')}</ol>`;
  }

  function overlay(kind, r) {
    if (kind === 'menu') {
      return `<ul class="menu" role="menu"><li role="menuitem">${I.edit}<span>Review and correct</span></li><li role="menuitem" class="danger">${I.trash}<span>Delete</span></li></ul>`;
    }
    if (kind === 'delete') {
      return `<div class="scrim"></div><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title"><div class="handle"></div>
        <h2 id="sheet-title">Delete ${esc(r.title)}?</h2><p>It comes out of your current plan. It stays in 2 past plans.</p>
        <div class="actions"><button class="btn danger" type="button">Delete recipe</button><button class="btn secondary" type="button">Keep it</button></div></div>`;
    }
    if (kind === 'servings') {
      return `<div class="scrim"></div><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title"><div class="handle"></div>
        <h2 id="sheet-title">How many does this serve?</h2>
        <div class="seg"><button type="button" aria-pressed="true">Serves</button><button type="button" aria-pressed="false">Makes</button></div>
        <div class="stepper"><button type="button" aria-label="Fewer">${I.minus}</button><span class="val">4</span><button type="button" aria-label="More">${I.plus}</button></div>
        <p class="helper">Saved as a correction to this recipe.</p>
        <div class="actions"><button class="btn pri" type="button">Save</button></div></div>`;
    }
    return '';
  }

  function protoStrip(i) {
    const prev = i > 0 ? `<a href="${STATES[i - 1].id}.html">Previous</a>` : '';
    const next = i < STATES.length - 1 ? `<a href="${STATES[i + 1].id}.html">Next</a>` : '';
    return `<div class="proto"><span><a href="index.html">Recipe view prototype</a> · ${i + 1} of ${STATES.length}: <b>${esc(STATES[i].name)}</b></span><span class="nav">${prev}${next}</span></div>`;
  }

  function page(st, i) {
    const r = st.r;
    const banner = r.review ? `<div class="banner"><span class="grow"><strong>${r.review} things to check</strong></span><a href="#review">Check now</a></div>` : '';
    const reading = r.reading ? '<div class="banner"><span class="grow">Still being read. Lines show as written for now.</span></div>' : '';
    const facts = `<p class="facts">${r.facts.map(esc).join('<span class="dot" aria-hidden="true">·</span>')}</p>`;
    const foot = r.foot && r.foot.sec
      ? `<div class="foot"><a class="btn secondary" href="#plan">${esc(r.foot.sec)}</a></div>`
      : '<div class="foot"><button class="btn pri" type="button">Add to plan</button></div>';
    return `${protoStrip(i)}
      <div class="overlay-root">
      <header class="appbar"><a class="back" href="#back">${I.back}${esc(r.back)}</a><span class="spacer"></span>
        <button class="icon-btn${r.fav ? ' on' : ''}" type="button" aria-label="Favourite" aria-pressed="${r.fav ? 'true' : 'false'}">${r.fav ? I.heartOn : I.heart}</button>
        <button class="icon-btn${st.overlay === 'menu' ? ' pressed' : ''}" type="button" aria-label="More" aria-haspopup="menu">${I.more}</button></header>
      ${st.overlay === 'menu' ? overlay('menu', r) : ''}
      </div>
      <h1>${esc(r.title)}</h1>
      <main class="content">
        ${provenance(r.prov)}${banner}${reading}${facts}${servings(r.serv)}
        ${fixedTags(r.tags)}${yourTags(r.yours, st.addTag)}${ingredients(r)}${method(r.method)}
      </main>
      ${foot}
      ${st.overlay && st.overlay !== 'menu' ? overlay(st.overlay, r) : ''}`;
  }

  function index() {
    const items = STATES.map((s, i) => `<li><a href="${s.id}.html"><b>${i + 1}. ${esc(s.name)}</b><span>${esc(s.desc)}</span></a></li>`).join('');
    return `<main class="index"><h1>Recipe view</h1>
      <p>Prototype for issue #82: styled states of the recipe view at 390 px, fake data, no working logic. The theme follows your device’s light or dark setting. Values come from docs/design-reference/tokens.css unchanged.</p>
      <ol>${items}</ol></main>`;
  }

  const body = document.body;
  if (/[?&]bare\b/.test(location.search)) body.classList.add('bare');
  const id = body.dataset.state;
  if (id === 'index') {
    body.innerHTML = index();
  } else {
    const i = STATES.findIndex((s) => s.id === id);
    const st = STATES[i];
    document.title = `${st.name} - Recipe view prototype`;
    if (st.overlay === 'delete' || st.overlay === 'servings') { body.classList.add('locked'); document.documentElement.classList.add('locked'); }
    body.innerHTML = page(st, i);
  }
})();
