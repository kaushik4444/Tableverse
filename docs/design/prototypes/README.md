# Tableverse visual direction prototypes

Three static prototypes of the same home, join and game-index screens, each with a different visual idea. They are for review only. They are not part of the application: nothing here changes the app's CSS, assets, game logic or backend, and nothing here is the shared token system. Each page keeps its own local tokens.

Source of direction: `docs/design/TABLEVERSE_DESIGN_BRIEF.md` and the UX audit.

## How to view

No build step and no dependencies. From the repository root:

```sh
cd docs/design/prototypes
python3 -m http.server 8200
```

Then open:

- http://localhost:8200/index.html (overview, links to all three)
- http://localhost:8200/1-felt-and-ink/index.html
- http://localhost:8200/2-lamp-at-the-table/index.html
- http://localhost:8200/3-printed-rulebook/index.html

Opening the files directly with `file://` also works. Check both 390 px (phone, the priority) and 1280 px (desktop) widths.

Shared sample content lives in `shared/content.js`: the 24 game names, taglines and seat ranges from the registry, plus one sample table (code `K7QM2X`, host Priya, Go Fish, 3 of 5 seats).

## What each page covers

Each page has the same sections, in the same order:

1. Hero with one primary action and one secondary action.
2. Join by six-letter code, with a working input that enables Join at six letters and shows an invite.
3. Guest play terms.
4. Game discovery with a working search and a table-size filter.
5. A table glimpse showing seats, ready state, a bot seat and the "you" seat.

## 1. Felt and Ink

Paper and ink. Near-black text on warm off-white, one cobalt "you" colour, and felt green used only on the table surface. Game discovery is an index list with size dots, not cards.

- **Rationale.** Reads as a clear, honest tool. The table is the only coloured thing, so the game is the moment.
- **Trade-offs.** Cobalt "you" departs from the current gold in the brand guide, so the brand guide would need updating. Very quiet, which may feel plain next to the current app's personality.

## 2. Lamp at the Table

A dark, warm room lit like an evening table. Amber marks "you" and "your turn", sage marks ready. Rounded headings, a six-cell code display, and on mobile a horizontal snap-scroll deck of game cards.

- **Rationale.** Atmospheric and social, close to how friends gather. Amber keeps the brand's gold meaning close to the current app.
- **Trade-offs.** A dark surface needs careful contrast on small text. The snap deck hides half the games at first glance, so the filter matters more. Cards are the most "app-like" of the three.

## 3. Printed Rulebook

Cream paper and a serif voice. Game cards look like rulebook covers, with a player-count index corner, thick rules, square corners and printer's red for "you" only.

- **Rationale.** The most distinctive of the three and the most clearly not generic. It suits a game library: each game feels like a box you pick up.
- **Trade-offs.** Serif-led type is heavier on small screens and needs care for line length. Uses system serif stacks only, so the look varies by platform. Risks feeling like stationery rather than a live table.

## Verification

Checked with Playwright at 390 px and 1280 px for all three pages:

- No horizontal page overflow at either width (after fixes in this pass).
- Code input uppercases, strips non-alphanumerics and enables Join at six letters.
- Search and size filter update the count (24 of 24 narrows to 1 of 24 for "poker").
- No page errors in the console.

These are automated checks plus screenshot review. They are not a usability test and not a review on real devices.

## Recommendation

Explore **Felt and Ink** further. It is the clearest at 390 px, it keeps the seat states easiest to read, and it confines colour to the table, which is where a game needs it. Its main cost is the cobalt "you" colour, which would replace the gold in the brand guide, so that decision belongs to the owner. Printed Rulebook is worth keeping as a second test for the game index, because its cover-style cards are the strongest idea for game discovery across the three.

## Not done here

- No shared token system.
- No changes to the application, its CSS, assets, game logic or backend.
- No dependencies, no build change, no PR.
