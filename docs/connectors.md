# Connectors — the shapes a deck may draw

`diagramRows()` (`lib/diagram.mjs`, and every figure template) already routes to these rules, so a figure built through the spec path needs none of this. Read it when you draw a `line` or `curve` by hand. Linked from [SKILL.md](../SKILL.md)'s GRAPHICS.


**The shape rules** are the table below, ruled on two connector probes. `validate` warns on the ones it can measure and fails
the termination rule. Declare a deliberate exception with `waive:1` on the row; never ignore the warning.

**A connector is a stroke with a head.** Every rule below is about a line that *points at* something. A headless stroke is
a rule, an underline, an annotation leader, a chart series or decoration — it has no target, so none of these apply to it
and `validate` says nothing about it. That boundary was ruled by hand (G1's 1.5px *with* a head rejected; H5's 1px hairline
leader accepted), and it is what keeps the warnings worth reading: a validator that flags a chart for being diagonal
teaches you to ignore it. A headed stroke under 40px is an icon, not a run between boxes, and is exempt too.

**A leader reaches its marker.** A row whose id (or slot) is `<name>-leader` pairs with the row `<name>-dot` on the same
slide, and one of its ends must sit within 1px of that dot's box: `validate` errors otherwise, and so `verify` fails. The
`annotated-shot` template and layout run each leader from the callout's edge to its dot's edge.

| rule | do | not |
|---|---|---|
| **Straight runs are orthogonal** | horizontal, vertical, right-to-left | a diagonal — draw an elbow of two orthogonal segments *(warned)* |
| **S-curves need room** | a channel, the free space between the two boxes, of **96px or more** (`validate` calls it the gutter on a connector row) | squeezing a curve into a tighter channel — re-cut the layout. A harder bend does not rescue it *(warned)* |
| **Control points** | 50% or 90% of the run, or straight out perpendicular (vertical-out / horizontal-in) | 25% of the run, past the endpoint, or a quarter turn *(first two warned)* |
| **Termination** | leave air: `to:`/`from:` applies `gap`, 10 by default, and a connector row uses `styles.gap`, else 6. `butt: 1` marks an end meant to touch | touching a border or landing inside a fill *(an error in `validate`, so `verify` fails too)* |
| **Even air** | the same gap at both ends | 4px at one end and 16px at the other *(warned)* |
| **Weight** | **2.5px or heavier** for a headed connector | 1.5px with a head. A *headless* annotation leader may be a 1px hairline *(warned)* |
| **Fan-out** | two S-curves from one edge, or straight diagonals / elbows when the geometry is orthogonal | a **shared stub** — a segment that feeds a point two connectors leave from, even with matched tangents *(warned)*. Two curves straight off one point, with nothing feeding it, is fine |
| **Entry** | enter the target on the face the connector comes from | top-edge entry, or a back-edge return to the side it left |

## Props

The props a hand-drawn stroke takes beside `line`, `to`, `from` and `gap`, which [SKILL.md](../SKILL.md)'s MODEL CONTRACT defines:

| prop | type | default | meaning |
|---|---|---|---|
| `curve` | `[c1x,c1y,c2x,c2y,x2,y2]` | none | a bent stroke from (x,y) to (x2,y2) with two control points; absolute coords like `line`; `h` = thickness, `bg` = colour. An S-curve to copy: `{x: 200, y: 120, curve: [248, 120, 248, 240, 296, 240], arrow: 'end'}` |
| `arrow` | `start`\|`end`\|`both` | none | which ends of a `line` or a `curve` carry a head; never hand-build one out of three lines. The tip of the head lands on the stated end point and the stroke is shortened to make room, so a connector draws exactly as long as it was authored |
| `head` | `triangle`\|`chevron`\|`dot`\|`bar` | `triangle` | the shape drawn at those ends, centred on the stroke |
| `dash` | `1` \| `[on,off]` | none | dashed stroke, **quantised to the run** so it always begins and ends on a whole dash (measured along arc length on a curve). Keeps its head. A connector row says `style: 'dashed'` instead; `dash`, `arrow` and `head` are errors there |
| `waive` | 1 | none | this stroke breaks a shape rule on purpose, so `validate` stays quiet about it: `{x: 100, y: 100, line: [300, 200], arrow: 'end', waive: 1}`. `waive` quiets the shape rules, `over: 1` the overlap checks |
| `butt` | 1 | none | this stroke touches a painted edge on purpose, so `validate` lets its end sit flush on the frame |

The engine draws `dash` and `head`: never fake a dash with a `repeating-linear-gradient` on `bg` (it cannot know the run
length, so the last dash is sliced, and it silently eats the head), and never mock a dot or bar head out of extra rows
(they land off centre).
