import { Book, START, applyUci } from '../book.js'

// Builds a book from nested { uci: { cp, games, next } }. A move without `next` leaves the book.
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

export const at = (...line) => line.reduce((key, uci) => applyUci(key, uci).key, START)

// A reproducible source of randomness.
export function seeded(state) {
  return () => (state = (state * 48271) % 2147483647) / 2147483647
}

export function memoryStorage(initial = {}) {
  const items = new Map(Object.entries(initial))
  return { getItem: k => items.get(k) ?? null, setItem: (k, v) => items.set(k, v) }
}
