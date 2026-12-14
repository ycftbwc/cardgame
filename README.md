# OpDeck

A tactical HTML math-operation card duel where both players start at `0` and race to a target score (`75`, `100`, or `150`).

## Features
- **24 Math Operation Cards** across Boost, Disrupt, Tactic, and Guard roles (`+5`, `×1.5`, `×2`, `+√x`, `Log₂`, `Prime +15`, `Even 4!−6`, `Flip Last 2`, `Swap Ones`, `Mean (A+B)/2`, `Gap Steal ⅓`, `Mod 10 Strip`, `|x| Barrier`, and more).
- **Hidden Match Director**: Dynamically weights draws with stochastic jitter, anti-repeat cooldowns, dead-hand prevention, soft rubber-banding, and anti-stall escalation so matches feel genuinely random while favoring long, dramatic back-and-forth duels.
- **Zero-Friction Math Previews**: Hovering or selecting a card previews the exact equation and resulting score on valid targets before committing.
- **Two Modes**: Single-player vs **Axiom AI** (2-card lookahead) and **2P Local** pass-and-play with a hand-privacy gate.
- **Zero Build / Zero Dependencies**: Open `index.html` directly in any browser (`file://` or HTTP).

## Verification
```bash
deno run tests/sim.mjs
```
