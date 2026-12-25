import { Book, START, applyUci } from '../book.js'

// Builds a book from lines of [uci, cp, games] trees; a node without `next` is outside the book.
export function makeBook(root) {
  const positions = {}
  const add = (key, moves) => {
    positions[key] = { moves: {} }
    for (const [uci, { cp, games = 0, next }] of Object.entries(moves)) {
      positions[key].moves[uci] = [cp, next ? games : 0]
      if (next) add(applyUci(key, uci).key, next)
    }
  }
  add(START, root)
  return new Book({ source: 'fixture', positions })
}
