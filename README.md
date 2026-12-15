# OpDeck

A realistic felt-table HTML math-operation card duel where both players start at `0` and race to a target score (`75`, `100`, or `150`).

## Features
- **Realistic Card Table UI**: Wood-rimmed baize felt tabletop with opponent face-down card fan, 3D draw deck, center played-card slot, energy chips, and ivory playing cards.
- **Photoreal Materials & Animation**: Procedural wood grain, felt fiber/noise, leather-and-brass placards, poker-chip energy pips, spotlight pool with drifting dust, pointer-tracked card tilt and gloss, staggered dealing, fly-to-center card plays with landing rings, counting scores with floating deltas, and reduced-motion support throughout.
- **Built-in Card Targets (1-Click Play)**: Every card has a fixed target (`You`, `Foe`, or `Both`). Hover to preview the resulting score on the table placards, then click to play directly onto the felt.
- **Accessible Everyday Math**: Arithmetic (`+4`, `+7`, `+11`, `+16`, `−5`, `−9`, `−15`), percentages (`+25%`, `−25%`), scaling/halving (`×1.5`, `×2`, `÷2`), square roots (`+√x`, `−√y`), rounding (`Round Up`), parity (`Even Bonus`), and shared board swings (`Steal 6`, `Average`, `Catch-Up ⅓`, `Shared +8`).
- **Card Types**: Boost, Attack (Disrupt), Tactic, Guard (`Shield`), **Trap** (`Mirror Trap` reflects 50% of the next attack), and **Aura** (3-turn ongoing effects: `Momentum Aura` boosts Boosts, `Income Aura` pays +3 per turn).
- **Features from Popular Card Games**: Enemy intent preview (*Slay the Spire*), free once-per-turn redraw and 2-card chain bonus (*Balatro*), shields and reflective traps (*Hearthstone* / *MTG*), ongoing auras, and per-match **Table Rules** (Classic, Fast Chain, Round-Number, Bastion).
- **Turkish & English**: Instant language toggle in the top bar (auto-detects Turkish browsers) translating the whole UI, rules, card names, formulas, and play details.
- **Hidden Match Director**: Dynamically weights draws with stochastic jitter, anti-repeat cooldowns, dead-hand prevention, soft rubber-banding, and anti-stall escalation so matches feel genuinely random while staying close and exciting.
- **Two Modes**: Single-player vs **Axiom AI** (2-card lookahead) and **2P Local** pass-and-play with a hand-privacy gate.

## Verification
```bash
deno run tests/sim.mjs
```
