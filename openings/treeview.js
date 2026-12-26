import { START } from './book.js'
import { layoutTree } from './treelayout.js'

const MARGIN = 6
const STUB_GAP = 14
// Depth at which half the width is used, so that long games do not squash the opening.
const HALF_DEPTH = 8

const mark = (cls, { x, y }, r) => `<circle class="${cls}" cx="${x}" cy="${y}" r="${r}"/>`
const curve = (a, b) => `M${a.x} ${a.y}C${(a.x + b.x) / 2} ${a.y} ${(a.x + b.x) / 2} ${b.y} ${b.x} ${b.y}`
const weightClass = n => (n >= 8 ? 'n3' : n >= 3 ? 'n2' : 'n1')

// Draws the explored tree. `path` is the list of positions of the current game,
// and `unfound` is the number of good moves still to discover at its end.
export function drawTree(svg, { edges, ends, path, unfound }) {
  const { width, height } = svg.getBoundingClientRect()
  const { nodes, links, depth, rows } = layoutTree(edges, START)
  const reach = d => d / (d + HALF_DEPTH)
  const widest = reach(Math.max(depth, path.length, 6))
  const round = v => Math.round(v * 10) / 10
  const place = ({ depth, row }) => ({
    x: round(MARGIN + (width - 2 * MARGIN) * reach(depth) / widest),
    y: round(rows > 1 ? MARGIN + (height - 2 * MARGIN) * row / (rows - 1) : height / 2),
  })
  const at = key => place(nodes.get(key))

  const strokes = { n1: '', n2: '', n3: '' }
  for (const { from, to, n } of links) strokes[weightClass(n)] += curve(at(from), at(to))
  const tips = Object.entries(ends).filter(([key]) => nodes.has(key)).map(([key, result]) => mark(result, at(key), 2))

  // Lines visited once thin out as they crowd together.
  const hairline = round(Math.max(0.2, Math.min(1, height / rows / 2)))

  // Positions new to the tree run straight on from where the path left it.
  let row = nodes.get(START).row
  const steps = path.map((key, i) => {
    const node = nodes.get(key)
    row = node?.row ?? row
    return place(node ?? { depth: i, row })
  })
  const here = steps.at(-1)
  const nextX = Math.min(width - MARGIN, here.x + 26)
  const gap = Math.min(STUB_GAP, (height - 2 * MARGIN) / Math.max(1, unfound - 1))
  const fan = gap * (unfound - 1)
  const top = Math.min(Math.max(MARGIN, here.y - fan / 2), height - MARGIN - fan)
  const stubs = Array.from({ length: unfound }, (_, i) => ({ x: nextX, y: round(top + i * gap) }))

  svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
  svg.innerHTML = [
    ...Object.entries(strokes).map(([cls, d]) => `<path class="${cls}" stroke-width="${hairline}" d="${d}"/>`),
    ...tips,
    `<path class="unfound" d="${stubs.map(s => curve(here, s)).join('')}"/>`,
    ...stubs.map(s => mark('hollow', s, 2)),
    `<path class="current" d="${steps.slice(1).map((s, i) => curve(steps[i], s)).join('')}"/>`,
    mark('here', here, 3.5),
  ].join('')
}
