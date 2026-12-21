# /book design notes

**Idea.** Smartphone-sized books. The hero is an isometric row of the first Pockit Books standing on a plane, fronts to the viewer, with a phone of almost the same size standing upright behind them (the figure is built at build time from `src/_data/books.js` by `src/_lib/iso/stack.mjs`), then one poster stage per book. The titles are the first Pockit Books, not a set.
**Metaphor.** The kiosk. Posters pasted over posters, each in its own idiom.
**Signature.** The books slide out of the row in turn along their spine axis; resting the pointer on the book that is out holds the cycle, and a click (tap on touch) or Enter on any book goes to its stage. There is no hover selection: the pointer never chooses a book. One driver, `sel`, eases each book's pull.
**Motion verb.** Turn and slide: things rotate on an axis or move in hard steps, with the site's `--ease`.
**Idle.** The row offers its books in turn (each slides out sideways, spine first, to show its front) on the GSAP ticker (about 2.8 s each) while the hero is on screen; pointing at the book that is out, or keyboard focus, holds it. Off under reduced motion.
**Reduced motion / no JS.** The row stands still; keyboard focus still pulls a book out without easing.

## Influences
Jan Tschichold, Piet Zwart, El Lissitzky, Georg Trump, Fritz Schleifer, Joost Schmidt: the New Typography, Bauhaus and Dutch poster work of the 1920s and 30s. Not Art Deco. So: asymmetry, hard diagonals, sans type as a shape, rules and bars, overprint, flat colour, few shapes. No sunbursts, arches, gold, symmetry or hairline frames.

## Hero (poster)
Near-black ground `#13110d`, one big Pockit-red disc, a cream bar cutting across it on a diagonal, a huge flat cream plane at the same isometric angle that runs off the right and bottom of the hero (a structural shape of the page, drawn in the figure's svg but far bigger than the figure, so the camera fits only the books and phone), with the books and phone standing on it. Type is asymmetric: a heavy cream rule and tiny caps header, "Smartphone-" / "sized" (reversed out of a red block) / "books", and a ruled caption strip along the foot (80 x 160 mm, perfect bound, the first six titles). Disc and bar live inside `.bk-colwrap`, so they stay centred on the plane. No ornament and nothing animated except the shelf.

## Palette
Site tokens (paper, ink, red, blue, green) for the frame. Each stage brings its own, from `src/_data/books.js` (`bg`, `ink`, `a1`, `a2`). Text on each stage is checked for contrast against that stage's `bg`.

## Where things live
- `src/_data/books.js`: every title, cover text, quote, fact and colour. Edit here.
- `src/images/book/*.svg`: the six cover arts (81 x 161 mm ratio, flat shapes, no text). Replace any file, or change `art` in the data.
- `src/_includes/site/book-cover.njk`: the cover macro, built on the shared `.hero-cover-front` mockup so it stays accurate.
- `src/book/index.njk`, `src/css/site/book.css`, `src/_site-js/book.js`.

## Poster idioms (per book)
Each stage is flat colour and a few hard shapes. The posters are `src/images/book/<slug>.svg`, generated flat SVG (Arial Black / Helvetica Neue fallback stack) with real text, so edit them like any SVG.
1 Tschichold: cream, a black bar, a red square, heavy numerals I and II. 2 Zwart: navy, yellow block, red overprint disc, a grid of cells with one lit. 3 Lissitzky: black, a cream disc pierced by a red wedge, WE. 4 Schmidt: red, concentric rings, stepped bars, III IV. 5 Trump: yellow, heavy tilted 2 x 2 = 5. 6 Schleifer: navy, a red disc, a cream slash, a vertical BUSHIDO.

## To check before launch
- Quotes (`quote` in the data) must be checked against the edition you print.
- Facts were written from memory of standard references; verify dates and places.
- No prices, page counts or translators are claimed.

**Real books.** Covers come from /book-builder: Book Settings > Export > "Cover .jpg" downloads the whole wrap (back, spine, front) at trim size with no bleed. Save it as `src/images/book/<slug>.jpg` (the `slug` in `src/_data/books.js`; the download is named after the title, so rename it). The page crops the front, the back and the real spine out of it, and works each book's spine width out from the jpg's proportions (`src/_data/books.js`, `src/_lib/iso/jpg-size.mjs`), which also sets its thickness in the isometric stack. The six jpgs in the folder are placeholders made with the builder from the old art; overwrite them. Page edges are seeded hairlines; drop a photo at `src/images/book/edge.jpg` (or set `edge` per book) and the stack uses it instead.
