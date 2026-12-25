import { Chess } from './vendor/chess.js/chess.js'

// A position's identity: placement, side to move, castling rights, en passant.
export const keyOf = chess => chess.fen().split(' ').slice(0, 4).join(' ')

export const START = keyOf(new Chess())

// Centipawns -> expected score in percent, for the side the eval favours when positive.
export const winPercent = cp => 100 / (1 + Math.exp(-0.00368208 * cp))

export function applyUci(key, uci) {
  const chess = new Chess(`${key} 0 1`)
  const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
  return { key: keyOf(chess), san: move.san }
}

// A Book means a finite graph of positions ("theory"), closed under `theory` moves,
// in which every move is graded by its eval for the player making it.
export class Book {
  constructor(data) {
    this.source = data.source
    this.positions = data.positions
  }

  has(key) { return Object.hasOwn(this.positions, key) }
  name(key) { return this.positions[key]?.name }

  // Every graded move. A legal move absent from the list is a bad one.
  moves(key) {
    return Object.entries(this.positions[key].moves)
      .map(([uci, [cp, games]]) => ({ uci, cp, games }))
  }

  // The moves that stay inside the book.
  theory(key) {
    return this.moves(key).filter(m => m.games > 0)
  }

  // `cp` is null for an unlisted move, which is worse than any acceptable one.
  grade(key, uci) {
    const moves = this.moves(key)
    const best = Math.max(...moves.map(m => m.cp))
    const cp = moves.find(m => m.uci === uci)?.cp ?? null
    return { cp, best, loss: cp === null ? Infinity : winPercent(best) - winPercent(cp) }
  }
}
