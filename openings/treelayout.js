import { applyUci } from './book.js'

// Places every position reachable from `root` once: `depth` is its distance along
// the first route that reaches it, and `row` orders branches without crossings.
// Returns { nodes: Map(key -> { depth, row }), links: [{ from, to, n }], depth, rows }.
export function layoutTree(edges, root) {
  const nodes = new Map()
  const links = []
  let rows = 0
  let deepest = 0
  const place = (key, depth) => {
    const node = { depth, row: 0 }
    nodes.set(key, node)
    deepest = Math.max(deepest, depth)
    const children = []
    for (const [uci, n] of Object.entries(edges[key] ?? {}).sort((a, b) => a[0].localeCompare(b[0]))) {
      const to = applyUci(key, uci).key
      links.push({ from: key, to, n })
      if (!nodes.has(to)) children.push(place(to, depth + 1))
    }
    node.row = children.length ? (children[0].row + children.at(-1).row) / 2 : rows++
    return node
  }
  place(root, 0)
  return { nodes, links, depth: deepest, rows }
}
