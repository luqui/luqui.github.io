import { Chess } from './vendor/chess.js/chess.js'
import { BORDER_TYPE, Chessboard, INPUT_EVENT_TYPE } from './vendor/cm-chessboard/src/Chessboard.js'
import { MARKER_TYPE, Markers } from './vendor/cm-chessboard/src/extensions/markers/Markers.js'
import { PromotionDialog } from './vendor/cm-chessboard/src/extensions/promotion-dialog/PromotionDialog.js'
import { Book, START } from './book.js'
import { Game, TOLERANCE } from './game.js'
import { Progress } from './progress.js'

const REPLY_DELAY_MS = 450
const SETTINGS_KEY = 'openings-settings'

const $ = id => document.getElementById(id)
const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`

const pawns = cp =>
  Math.abs(cp) >= 10000 ? (cp > 0 ? 'Mate' : '−Mate')
  : `${cp < 0 ? '−' : '+'}${(Math.abs(cp) / 100).toFixed(1)}`

const settings = $('settings')
Object.entries({ color: 'random', tolerance: 'normal', ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') })
  .forEach(([name, value]) => { settings.elements[name].value = value })

const progress = new Progress(localStorage)
const book = new Book(await (await fetch('book.json')).json())

const board = new Chessboard($('board'), {
  position: START,
  assetsUrl: 'vendor/cm-chessboard/assets/',
  style: { borderType: BORDER_TYPE.none, pieces: { file: 'pieces/staunty.svg' }, animationDuration: 200 },
  extensions: [{ class: Markers, props: { autoMarkers: MARKER_TYPE.frame } }, { class: PromotionDialog }],
})

let game, stats

function newGame() {
  const { color, tolerance } = Object.fromEntries(new FormData(settings))
  game = new Game(book, {
    color: color === 'random' ? 'wb'[Math.floor(Math.random() * 2)] : color,
    tolerance: TOLERANCE[tolerance],
  })
  stats = { discovered: 0, rejected: 0 }
  board.setOrientation(game.color)
  say(`You play ${game.color === 'w' ? 'White' : 'Black'}.`)
  render()
  if (!game.myTurn) opponentMoves()
}

function opponentMoves() {
  const current = game
  setTimeout(() => {
    if (game !== current) return
    game.reply()
    render()
  }, REPLY_DELAY_MS)
}

function attempt(uci, san) {
  const from = game.key
  const { accepted, cp, best } = game.play(uci)
  if (!accepted) {
    stats.rejected++
    say(cp === null ? `${san} is a mistake. Try again.`
      : `${san} takes you from ${pawns(best)} to ${pawns(cp)}. Try again.`, 'bad')
    $('board').classList.remove('rejected')
    void $('board').offsetWidth
    $('board').classList.add('rejected')
    return
  }
  const isNew = progress.record(from, uci)
  if (isNew) stats.discovered++
  say(isNew ? `${san} is good, and new to you.` : `${san} is good. Chosen ${plural(progress.count(from, uci), 'time')}.`, 'good')
  render()
  if (!game.outcome) opponentMoves()
}

function say(text, tone = '') {
  $('feedback').textContent = text
  $('feedback').className = tone
}

function render() {
  board.setPosition(game.key, true)
  board.removeMarkers(MARKER_TYPE.square)
  const last = game.history.at(-1)
  if (last) for (const square of [last.uci.slice(0, 2), last.uci.slice(2, 4)]) board.addMarker(MARKER_TYPE.square, square)

  const named = [...game.history.map(h => h.from), game.key].map(key => book.name(key)).filter(Boolean)
  $('opening').textContent = named.at(-1) ?? 'Openings'
  const line = document.createElement('span')
  line.textContent = game.history.map((h, i) => (i % 2 ? '' : `${i / 2 + 1}. `) + h.san).join(' ')
  $('moves').replaceChildren(line)
  $('moves').classList.toggle('long', line.offsetWidth > $('moves').clientWidth)

  if (game.myTurn) renderSlots()
  $('options').hidden = !!game.outcome
  $('feedback').hidden = !!game.outcome
  $('result').hidden = !game.outcome
  $('again').textContent = game.outcome ? 'Play again' : 'New game'
  $('again').classList.toggle('primary', !!game.outcome)
  if (game.outcome) renderOutcome()
}

function renderSlots() {
  const slots = progress.slots(game.key, game.options)
  const found = slots.filter(n => n > 0).length
  $('found').textContent = slots.length
    ? `${found} of ${plural(slots.length, 'good move')} found here`
    : 'Any good move here leaves theory'
  $('slots').replaceChildren(...slots.map(n => {
    const slot = document.createElement('span')
    slot.className = n ? 'slot found' : 'slot'
    slot.textContent = n ? `×${n}` : '?'
    return slot
  }))
}

function renderOutcome() {
  const { reason, cp } = game.outcome
  const slip = game.history.filter((_, i) => 'wb'[i % 2] !== game.color).sort((a, b) => b.loss - a.loss)[0]
  $('eval').textContent = pawns(cp)
  $('reason').textContent = reason === 'advantage'
    ? `You win. You punished ${slip.san}.`
    : 'You win. You made it out of theory.'
  $('summary').textContent = [
    plural(Math.ceil(game.history.length / 2), 'move'),
    `${stats.discovered} new to you`,
    plural(stats.rejected, 'retry').replace('retrys', 'retries'),
  ].join(' · ')
}

const legalMoves = (from, to) =>
  new Chess(`${game.key} 0 1`).moves({ verbose: true }).filter(m => m.from === from && (!to || m.to === to))

board.enableMoveInput(event => {
  switch (event.type) {
    case INPUT_EVENT_TYPE.moveInputStarted:
      return game.myTurn && legalMoves(event.squareFrom).length > 0
    case INPUT_EVENT_TYPE.validateMoveInput: {
      const [move, ...others] = legalMoves(event.squareFrom, event.squareTo)
      if (!move) return false
      if (!others.length) queueMicrotask(() => attempt(move.lan, move.san))
      else board.showPromotionDialog(event.squareTo, game.color, ({ piece }) => {
        const chosen = piece && [move, ...others].find(m => m.promotion === piece[1])
        if (chosen) attempt(chosen.lan, chosen.san)
      })
      return false
    }
  }
})

$('again').addEventListener('click', newGame)
settings.addEventListener('change', () => {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(Object.fromEntries(new FormData(settings))))
  newGame()
})
newGame()
