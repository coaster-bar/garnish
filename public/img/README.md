# Dev placeholder art — NOT SHIPPABLE

Every image in `drinks/` and `venues/` is a **throwaway development
placeholder**, pulled from [loremflickr](https://loremflickr.com) by keyword —
with the exceptions recorded under Provenance below. They exist so the menu
and venue index have something to lay out against. None of them is cleared
for production use.

Two independent reasons they cannot ship:

1. **License.** loremflickr serves Flickr photos under assorted Creative
   Commons terms, and the ones here carry **NonCommercial** (`cc-nc`) marks.
   Coaster is a commercial product. NonCommercial forbids exactly this use.
2. **Watermarks.** The license tag and the photographer's name are *burned into
   the pixels* in the corners. Even where a licence permitted use, the images
   are visually unusable in a polished product.

The photos are also generic stock, not the actual venues — `the-alley.jpg` is
not The Alley.

## Provenance

`venues/rossis-lounge.jpg` — the actual storefront of Rossi's Lounge, 25
Broadway, Brooklyn. Supplied as a Google-hosted (`lh3.googleusercontent.com`)
URL for the seed fixture, downloaded and transcoded from WebP to JPEG; 680×314,
no watermark. It is neither generic stock nor of the wrong building, so it is
the one image here that is *visually* production-quality.

It still cannot ship as-is: a Google-hosted URL carries no licence with it, and
a Google Maps venue photo is typically a contributor's copyright, not the
bar's. Before any real deployment either get the photo from Rossi's Lounge
directly — the storefront is the bar's own asset, and a licensee handing over
their own photo is the clean path — or identify the photographer and clear it.
Record the outcome here.

`drinks/genesee.jpg`, `piels.jpg`, `labatt-blue.jpg`, `anchor-steam.jpg`,
`bells-oberon.jpg`, `founders-all-day-ipa.jpg`, `brooklyn-pulp-art-ipa.jpg`,
`boddingtons.jpg` — official brand/can-label logos for eight of Rossi's
Lounge's beers, sourced from `assets.untappd.com` and verified by eye against
the name after download. `bells-oberon.jpg` and `brooklyn-pulp-art-ipa.jpg`
are each that brewery's general logo rather than art specific to the named
beer — Untappd didn't have a separate mark for either. These are real brand
marks, not stock photography, so the licensing question is different from the
loremflickr set: using a brewery's own logo to sell that brewery's own product
is the ordinary trademark-nominative-use case, but nobody has cleared it with
Untappd or the breweries, so it's dev-only until someone does.

Eleven more beers on the same menu (Budweiser, Lone Star, 5 Boro' Pilsner,
Ballantine XXX Pale, Montauk Juicy IPA, Anchor Porter, Guinness, London Pride,
Newcastle Brown, Sloop Sour, Jack's Cider) were given candidate Untappd URLs
that came back 404 (Wikimedia) or S3 `AccessDenied` (Untappd) — ids that don't
resolve, not a fetch bug. Left `NULL` rather than guessed; a correct URL for
any of them can be added the same way.

These demo Unsplash/picsum placeholders have been removed on request. The seed SQL image_url values that pointed to `/img/drinks/*` have been reverted to NULL for those items so the menu will render without images. Keep the filenames and the schema; if you later want specific assets (official logos or stable stock), supply the files or I can fetch them and record provenance here.

Added assets (downloaded from the provided URLs):

- `drinks/budweiser.jpg` — source: https://i.ebayimg.com/images/g/V6EAAOSw~FFgLoxi/s-l1200.jpg (eBay listing image). No explicit licence provided by the source; treat as vendor-supplied bytes for dev only until cleared.
- `drinks/lone-star.jpg` — source: https://upload.wikimedia.org/wikipedia/en/8/8d/LoneStarLogo.jpg (Wikimedia). Wikimedia-hosted media may be under a specific licence — check the Wikimedia page for the original file and licence before any production use.
- `drinks/5-boro-pilsner.jpg` — source: https://fiveboroughs.com/wp-content/uploads/2024/11/FBB-Pilsner-557x1024.png (brand site). Assume brand-owned; verify with Five Boroughs before production.
- `drinks/ballantine-xxx-pale.jpg` — source: https://upload.wikimedia.org/wikipedia/en/a/a8/Ballantine_xxx_logo_for_use_in_info_box.jpg (Wikimedia). Check original Wikimedia file page for licence before production.

Additional assets added (downloaded from the provided URLs):

- `drinks/montauk-juicy-ipa.jpg` — source: https://www.montaukbrewingco.com/wp-content/uploads/2026/02/MTK23_12ozCan_Juicy-412x774.png (brand site). Verify with Montauk Brewing before production.
- `drinks/anchor-porter.jpg` — source: https://kansasfoodmarket.com/cdn/shop/products/ci-anchor-porter-9abf548664b4906b_580x.jpg?v=1594874276 (retailer image). Licence unclear; treat as dev-only until cleared.
- `drinks/guinness.jpg` — source: https://www.logodesignlove.com/wp-content/uploads/2023/07/guinness-identity-elements-01.jpg (designer blog). Check original source for licence before production.
- `drinks/london-pride.jpg` — source: https://maisonmaurice.co.uk/wp-content/uploads/London_Pride_Tap-Badge.webp (third-party site). Verify rights before production.
- `drinks/newcastle-brown.jpg` — source: https://la.crescentcrown.com/wp-content/uploads/2019/05/1762-600x520.png (distributor site). Verify rights before production.
- `drinks/sloop-sour.jpg` — source: https://stockertownbeverage.com/wp-content/uploads/2018/08/Sloop-Logo-full-color-with-background.png (third-party retailer). Verify rights before production.
- `drinks/jacks-cider.jpg` — source: https://thewinefeed.com/cdn/shop/products/Jacks-Hard-Cider-Can-Original.jpg?v=1625084955&width=1445 (retailer). Verify rights before production.
- `drinks/house-white.jpg` — source: https://www.totalwine.com/dynamic/x1000,sq/images/106828920/106828920-1-fr.png (retailer). Verify rights before production.
- `drinks/house-red.jpg` — source: https://media.istockphoto.com/id/515707206/photo/glass-of-red-wine-on-white.jpg (iStock). iStock images are licensed — do not use in production unless licensed.
- `drinks/sparkling.jpg` — source: https://www.allrecipes.com/.../102326039-sparkling-wine-photo-by-Meredith-Publishing-2000-1103f4bced974ccc8a5e205d98f993c2.jpg (Allrecipes). Verify rights before production.
- `drinks/cookies.jpg` — source: https://assets.bonappetit.com/photos/5ca534485e96521ff23b382b/1:1/w_2560%2Cc_limit/chocolate-chip-cookie.jpg (Bon Appétit). Verify rights before production.
- `drinks/chips.jpg` — source: https://i5.walmartimages.com/asr/a2b2467f-cfee-4785-8220-bd0dfa344aa9.95165b9fe53a529f7e8ceaa732323e27.jpeg (Walmart). Verify rights before production.
- `drinks/coffee.jpg` — source: https://media.istockphoto.com/id/1143290013/photo/coffee-cup-isolated.jpg (iStock). iStock images are licensed — do not use in production unless licensed.
- `drinks/tea.jpg` — source: https://cdn.freebiesupply.com/logos/large/2x/twinings-of-london-1-logo-png-transparent.png (brand logo). Verify rights before production.
- `drinks/soda.jpg` — source: https://s.yimg.com/... (aggregated media proxy). Verify rights before production.

These files were downloaded and converted to JPEG where necessary and placed under frontend/public/img/drinks/. They are intended for development/demo only until licensing is confirmed.

Cocktail assets added (sources):

- `drinks/gin-and-tonic.jpg` — source: https://cdn.diffordsguide.com/cocktail/gO3QKA/square/0/512x512.webp?v=1737701574 (Difford's Guide). Verify rights before production.
- `drinks/vodka-cranberry.jpg` — source: https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQTieqnJizFTK7GnLmb5rDpbYI1LrZZ7x3O7byHNLzVPA&s=10 (thumbnail). Verify rights before production.
- `drinks/rum-and-coke.jpg` — source: https://www.cruzanrum.com/sites/default/files/styles/original/public/2021-12/CocktailCard_1000x1000_Transparent_RumCola-low-res.png.webp?itok=ANwK4WZI (Cruzan Rum / product card). Verify rights before production.
- `drinks/tequila-soda.jpg` — source: https://tequilaoclock.com/wp-content/uploads/2024/11/Tequila-soda_RC-SQ-500x500.jpg (tequila site). Verify rights before production.
- `drinks/well-drink.jpg` — source: https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRjxTGoitFxVrqvf4fcCjpk3yjSBl39MaZ4LsHA4z4iHI17x7XtFxBXVhk&s=10 (thumbnail). Verify rights before production.

NOTE: the following requested images could not be downloaded and were left NULL in the seed (no image was set):

- Vodka Soda (requested URL: https://www.abc.virginia.gov/library/recipe-images/vodka-soda.jpg?rev=962ffe6b0e814bbea5c52219408674a3)
- Whiskey Ginger (requested URL: https://feastandwest.com/wp-content/uploads/2024/01/jack_and_ginger-picture.jpg)

If you want placeholders instead of NULL for the failed items, or prefer I try alternate sources, tell me and I can update them.
## Replacing them for real

Keep the filenames and the schema; swap only the bytes and the credits.

- **Real venue photos** are the right answer for `venues/` — a bar's storefront
  is the bar's own asset, and the venue index is where a patron recognises a
  place they have physically walked past.
- **Licensed stock** for `drinks/`: Unsplash or Pexels (free tier, commercial
  use, no attribution required) both need a free API key. Openverse
  (`api.openverse.org`, no key) filters to commercially-usable CC licences, but
  those are CC-BY/BY-SA and require a visible credit line in the app.

Whatever the source, record per-file provenance and licence here before the
first real deployment.

## Schema

`menu_items.image_url` and `venues.image_url` are nullable `text` holding a
root-relative path. Nothing requires an image: `Non-Alc Spritz` is seeded with
`NULL` on purpose so the imageless path stays exercised, and most of Rossi's
Lounge's menu is NULL too (wine, well drinks, snacks, and the eleven beers
listed above) — a mostly art-less menu is the ordinary case for a bar that has
never photographed its list. To give the spritz art, point that row at
`/img/drinks/non-alc-spritz.jpg` — the file is already here.
