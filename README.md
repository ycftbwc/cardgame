# OpDeck

A realistic felt-table HTML math-operation card duel where both players start at `0` and race to a target score (`75`, `100`, or `150`).

## Features
- **Realistic Card Table UI**: Wood-rimmed baize felt tabletop with opponent face-down card fan, 3D draw deck, center played-card slot, energy chips, and ivory playing cards.
- **Built-in Card Targets (1-Click Play)**: Every card has a fixed target (`You`, `Foe`, or `Both`). Hover to preview the resulting score on the table placards, then click to play directly onto the felt.
- **Accessible Everyday Math**: Arithmetic (`+4`, `+7`, `+11`, `+16`, `−5`, `−9`, `−15`), percentages (`+25%`, `−25%`), scaling/halving (`×1.5`, `×2`, `÷2`), square roots (`+√x`, `−√y`), rounding (`Round Up`), parity (`Even Bonus`), and shared board swings (`Steal 6`, `Average`, `Catch-Up ⅓`, `Shared +8`).
- **Hidden Match Director**: Dynamically weights draws with stochastic jitter, anti-repeat cooldowns, dead-hand prevention, soft rubber-banding, and anti-stall escalation so matches feel genuinely random while staying close and exciting.
- **Two Modes**: Single-player vs **Axiom AI** (2-card lookahead) and **2P Local** pass-and-play with a hand-privacy gate.

## Verification
```bash
deno run tests/sim.mjs
```
