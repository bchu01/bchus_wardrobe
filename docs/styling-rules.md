# Smart stylist styling rules

The smart stylist runs fully offline. It doesn't "know" fashion by itself: it reads a rule file,
`src/core/stylist/rules/style-rules.json`, and scores combinations of **your real wardrobe items**
against those rules. The rules were assembled from public style guides (listed below) and are
summarised in our own words. You can edit them at any time.

## What the rules cover

| Section | What it does |
| --- | --- |
| `colors` | 35 colors (all 18 app colors plus common extras like charcoal, camel, tan, cognac, teal, rust, sage, lavender, gold, silver). Each has aliases ("gray" → grey, "ivory" → cream, "maroon" → burgundy), whether it acts as a neutral, its color-wheel hue, lightness and warm/cool temperature. |
| `harmony` | How many accent colors before a look is busy, what counts as analogous / complementary, and hand-picked pairs that work (navy + burgundy, olive + rust…) or clash. |
| `formality` | A 0–3 scale (0 lounge/athletic, 1 casual, 2 smart casual / business casual, 3 formal) inferred from item styles, garment words (blazer, hoodie, loafers…) and category. |
| `occasions` | 19 occasions (everyday, work, interview, dinner, date, brunch, party, cocktail, wedding guest, black tie, funeral, religious service, beach, hike, gym, travel, lounging, concert/festival, campus) with prompt keywords, formality range, preferred/avoided pieces, implied season, must-have categories and a tip. |
| `styleWords` | 15 aesthetics (minimalist, monochrome/tonal, all black, colorful, neutral, classic, preppy, streetwear, sporty, edgy, relaxed, smart, cozy, layered, summery). |
| `seasonKeywords`, `categoryKeywords` | Prompt words that imply a season ("snow" → winter) or a category ("pants" → bottoms). |
| `composition` | Max pieces, leather-matching groups for belts and shoes, and which seasons favor or discourage layers. |
| `weights` | How much each scoring factor counts. `profile` is the user's "My style" profile (survey answers + inspiration-photo palette); it only applies when they have one. |
| `sources` | Where the practices came from. |

## Main practices encoded

**Color**
- Neutrals (black, white, grey, navy, beige, camel, brown, denim, olive…) go with nearly anything and should make up most of an outfit.
- Keep to about two accent colors; a dominant / secondary / accent split (roughly 60/30/10) reads balanced.
- Neighboring hues (analogous) look calm; opposite hues (complementary) give stronger contrast and suit bolder looks.
- Some pairings are classics regardless of hue math (navy + burgundy, grey + pink, olive + rust, brown + light blue); a few accent pairs are avoided (red + orange, red + green, which reads festive).
- Monochrome/tonal looks stay in one color family and add interest through different shades and textures.

**Formality and dress codes**
- Ladder from casual → smart casual → business casual → cocktail/semi-formal → black tie.
- Smart casual mixes polished pieces (chinos, loafers, unstructured blazer) with relaxed ones; business casual is a notch more professional.
- Don't mix very formal and very casual pieces unless asked.

**Occasions**
- Interviews: one step smarter than the workplace norm, calm colors, no logos or athletic wear.
- Weddings: follow the invitation and leave white to the couple.
- Funerals: subdued, dark, simple pieces.
- Hiking: supportive shoes, quick-drying layers, avoid denim and cotton.
- Gym: stretchy, sweat-wicking pieces and proper athletic shoes.
- Beach: light, breathable fabrics and sun protection.

**Layering and composition**
- In autumn/winter build base → mid (insulation) → outer (wind/rain) layers; skip heavy layers in summer.
- A belt and leather shoes should come from the same leather family (browns with browns, black with black).
- Six pieces at most by default; minimalist looks cap at four.

## How to update the rules

1. Open `src/core/stylist/rules/style-rules.json` in any text editor.
2. Edit, add, or remove entries. All keywords and color names must be lowercase. Formality values are
   0–3. Seasons must be `spring`, `summer`, `autumn` or `winter`; categories must be one of
   `hats`, `tops`, `belts`, `bottoms`, `outerwear`, `shoes`, `accessories`, `other`.
3. Increase `version` by 1 and set `updated` to today's date (YYYY-MM-DD).
4. Run `npm test`. If something is wrong, the validator (`parseStyleRules` in
   `src/core/stylist/rules/index.ts`) stops with a message naming the exact field, for example
   `Invalid style rules at rules.occasions[3].formality: min (3) is greater than max (1)`.
5. Add any new source you relied on to `sources` (title + https URL), and summarise in your own words.

Tips: a color's aliases must not repeat another color's name or alias; occasion and style-word `id`s
must be unique; harmony pairs may only use known color names or aliases.

## Sources

- [MasterClass: How to Dress for Any Occasion (dress codes)](https://www.masterclass.com/articles/a-guide-to-dress-codes)
- [CBC: Demystifying dress codes](https://amp.cbc.ca/life/thegoods/demystifying-dress-codes-what-to-wear-for-every-occasion-1.4295137)
- [Primer: Dress Codes, Explained](https://www.primermagazine.com/2022/learn/dress-codes)
- [John Lewis: What common dress codes actually mean](https://johnlewis.com/content/fashion/men/common-mens-dress-codes)
- [MasterClass: How to Match Clothes Using the Color Wheel](https://www.masterclass.com/articles/how-to-match-clothes-using-the-color-wheel)
- [Gentleman's Gazette: How to Use the Color Wheel to Assemble Outfits](https://www.gentlemansgazette.com/how-to-use-the-color-wheel-to-assemble-superior-outfits/)
- [Real Men Real Style: Color wheel for menswear](https://www.realmenrealstyle.com/color-wheel-menswear/)
- [Stylist: The 60/30/10 outfit formula](https://www.stylist.co.uk/fashion/60-30-10-outfit-formula/1120653)
- [Woman & Home: The three colour rule](https://www.womanandhome.com/fashion/three-colour-rule/)
- [Who What Wear: How to master tonal dressing](https://www.whowhatwear.com/how-to-wear-tonal-colors)
- [FashionBeans: The complete guide to tonal dressing](https://www.fashionbeans.com/article/tonal-dressing-guide/)
- [Effortless Gent: How to match your belt and shoes](https://effortlessgent.com/match-belt-shoes-guide/)
- [Gentleman's Gazette: How to pair belts, shoes and metal accessories](https://www.gentlemansgazette.com/pair-belts-shoes-metal/)
- [REI: How to dress in cold weather](https://www.rei.com/learn/expert-advice/how-to-dress-in-cold-weather.html)
- [REI: What to wear hiking](https://www.rei.com/learn/expert-advice/how-to-choose-hiking-clothes.html)
- [Boston University: Professional attire](https://www.bu.edu/careers/how-to/professional-attire)
- [Monster: What to wear to a job interview](https://www.monster.com/career-advice/article/what-to-wear-job-interview)
- [Moss: How to dress for every occasion](https://moss.co.uk/inside-pocket/post/how-to-dress-for-every-occasion)

Style advice varies by culture, region and personal taste; treat these rules as sensible defaults,
not absolutes.

## Change log

- **v4 (2026-12-24):** new `styleAlbum` section for the last (one-time, opt-in) AI analysis of the style album, stored on the profile. All use is offline. Album colors count like favorite colors at `colorStrength` (0.7) of a survey favorite; album aesthetics join the survey's; album keywords (wide-leg, linen, loafers…) add a profile part that is full when `keywordFullShare` (50%) of a look's pieces match one, and make matching pieces `keywordPickFactor` (×1.6) likelier to be sampled; the album's usual formality applies only when the survey left it unset (and, as before, only when the prompt sets no formality or occasion). Avoided colors and prompt words still win. Still at most one profile reason, preferring "Matches your style album: wide-leg and loafers". "In my style" (Style me) rebuilds each album outfit formula from owned pieces (`src/core/stylist/styleFormulas.ts`); Insights shows the album's shopping list first and re-ranks staples towards the profile (`src/core/services/styleShopping.ts`).
- **v3 (2026-12-24):** new `weights.profile` (1.5) for "My style". Favorite colors and the inspiration-photo palette raise a look; a color the user avoids sets the profile score to 0 and scales the whole look down (×0.7) unless the prompt asks for that color; the user's aesthetics apply only when the prompt names none; the usual formality applies only when the prompt sets no formality or occasion. At most one profile reason ("Matches your style: navy and white").
- **v2 (2026-12-24):** hiking/trail/running/athletic gear is now avoided for dinner, dates, work, interviews, worship, cocktail, weddings, funerals and brunch (hiking boots were being picked for dinner); those words also infer formality 0.
- **v1 (2026-12-24):** first research-based rule set.

## Staples / pieces to buy next

The Insights tab's **Pieces to buy next** card suggests missing staples that would unlock the most
new outfits with what you already own. The list of staples lives in
`src/core/stylist/rules/staples.json` and is validated by `parseStaples`
(`src/core/stylist/rules/staples.ts`); the counting engine is `src/core/services/wardrobeGaps.ts`.

To edit the staples:

1. Add, remove or change entries in `staples.json`. Each staple has:
   - `id` – unique, lowercase words joined by hyphens (`white-sneakers`).
   - `label` – what the user sees (`White sneakers`).
   - `category` – one of `hats`, `tops`, `belts`, `bottoms`, `outerwear`, `shoes`, `accessories`, `other`.
   - `colors` – color names or aliases from `style-rules.json` (unknown colors are rejected). Any of
     them counts when deciding whether you already own the staple; the **first** is used when
     counting outfits.
   - `formality` – 0 relaxed, 1 casual, 2 smart casual, 3 formal.
   - `styles`, `seasons` (empty = all seasons).
   - `keywords` – lowercase words that mean an owned item already *is* this kind of piece (matched
     against the item's name, tags and notes, plural-insensitive). Avoid words that are part of
     other garment names (e.g. "shirt" also matches "t-shirt").
   - `why` – one short sentence in your own words.
2. `addOnWeight` (0–1) scales the ranking of outerwear, belts, hats, accessories and other pieces,
   which are counted against outfits you can already make rather than unlocking new ones.
3. Bump `version`, set `updated` to today's date, and run `npm test` (`tests/wardrobeGaps.test.ts`
   checks the bundled file loads).

How it decides: a staple is skipped when you own an item in its category that names it (a keyword)
in one of its colors, or a generic item (naming no staple of that category) in one of its colors
with formality within ±1. Outfits are top + bottoms (+ shoes), valid when colors don't clash under
the harmony rules, formality differs by at most 1 and the pieces share a season. Core categories
are sampled to 40 pieces (18 for add-ons) on very large wardrobes, with counts scaled up.
