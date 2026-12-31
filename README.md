# OpDeck

A math card duel on a felt table. Both players start at `0` and race to the goal (`75`, `100` or `150`). Open `index.html` in a browser; there is nothing to build or install.

## Playing
- Every card has a fixed effect. Point at one to see its exact result on both scores, then click it or press `1`–`7`.
- Cards cost energy (EP). The turn ends by itself when nothing is left to play.
- `R` Redraw (once per turn), `S` Snap (once per match: +1 EP, goal +15), `E` End Turn.
- **44 cards**: Boost, Attack, Both, Guard, Trap and Aura. Combos, conditions, a half-way bounty, and a table rule that changes every 4 turns (each with its own cloth colour). The Rules button explains all of it.
- **vs Axiom**, which adapts to your level and shows the card it will open its next turn with, or **2P Local** on one device.
- English and Turkish.

## Code
| File | Role |
| --- | --- |
| `src/cards.js` | Card data and each card's raw arithmetic |
| `src/engine.js` | Rules. `resolvePlay` is the only place a card takes effect; real plays, hover previews and the AI all use it |
| `src/director.js` | Weighted card draws that keep matches close |
| `src/ai.js` | Axiom: two-card lookahead, announced intent, adaptive skill |
| `src/i18n.js` | English and Turkish text |
| `src/ui.js`, `styles.css` | The table |

### Keeping it fast
The game targets low-end laptops (developed on a Pentium N5000). The rules, which `tests/e2e.mjs` partly enforces:
- Only `transform` and `opacity` animate, and nothing animates forever.
- Card elements are created once and reused. A played card leaves a gap, so the other cards never move or repaint.
- DOM writes are skipped when the value has not changed.
- Card text uses common glyphs only. Rare symbols (skulls, card emoji) trigger a slow font search; use the SVG icons in `index.html`.

## Tests
```bash
deno run --allow-read tests/sim.mjs   # rules, translations, 500 simulated matches
```
`tests/e2e.mjs` runs in Playwright on GitHub Actions.
