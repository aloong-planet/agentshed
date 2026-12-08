# Reviewer notes: candidates-agents.html

## Question

How the energy orb that shows a usage window's share left on an Agents side card — a ball of liquid in the side's
colour whose level stands at the share left — looks and moves, between three candidates:

- A, the wave orb: two waves drifting at different speeds over the surface; on appearing, the level falls from full
  to the share left.
- B, the still orb: a flat surface rising and falling a little, bubbles rising from the bottom to the surface; the same
  fall from full on appearing.
- C, the glowing orb: A's waves, the liquid lighter near the surface, a glow of the side's colour behind the ball that
  breathes when under 20 % is left.

Each cell draws the Claude Code and Codex side cards as the prototype page does, with between them an orb full
(a window not started since its reset), at 60 %, at 12 % and empty. The page serves prototype-agents.html, where A is
drawn as the recommendation.

## Structure basis

- The side cards: copied from prototype-agents.html — the badge row with the plan name, the figure, the counts line,
  the orbs with their window names, and the reset under the orbs.
- One row of cells per candidate, light and dark side by side, each fixed (the prototype skill's candidates page
  rules); the dark cell takes the shared theme's dark tokens through .demo-fixed-dark.

## Uncovered dimensions

- The colour scheme: the cells are drawn in the default purple scheme only; the liquid takes the side colours, which do
  not change with the scheme.
- Reduced motion: under the system's reduce-motion setting every orb stands still at its level and B draws no bubbles;
  the page shows this only when that setting is on.
- The fall from full plays once when the page loads; reloading the page plays it again.
