//! Reads PGN games on stdin and writes the opening tree they spend time in, as
//! JSON lines: {"key": EPD, "moves": {uci: games}}.
//!
//! The tree is the smallest set of positions that contains the start and every
//! position reached by a move with at least MIN_SHARE of the games from a tree
//! position, when at least MIN_GAMES games continue from there.
use std::{
    collections::{HashMap, HashSet, VecDeque},
    hash::{BuildHasherDefault, Hasher},
    io,
    ops::ControlFlow,
};

use pgn_reader::{RawTag, Reader, SanPlus, Skip, Visitor};
use shakmaty::{
    CastlingMode, Chess, EnPassantMode, Move, Position, fen::Epd, zobrist::Zobrist64,
};

const MIN_ELO: u32 = 1600;
const MIN_SECONDS: u32 = 180;
const MAX_PLIES: u32 = 30;

/// Zobrist hashes are already uniform.
#[derive(Default)]
struct Identity(u64);
impl Hasher for Identity {
    fn finish(&self) -> u64 {
        self.0
    }
    fn write(&mut self, _: &[u8]) {
        unreachable!()
    }
    fn write_u64(&mut self, x: u64) {
        self.0 = x
    }
}
type Counts = HashMap<u64, u32, BuildHasherDefault<Identity>>;

fn uci(m: Move) -> String {
    m.to_uci(CastlingMode::Standard).to_string()
}

fn edge(pos: &Chess, m: Move) -> u64 {
    let Zobrist64(hash) = pos.zobrist_hash(EnPassantMode::Legal);
    let code = [m.from().map_or(64, u64::from), u64::from(m.to()), m.promotion().map_or(0, |r| r as u64)]
        .into_iter()
        .fold(1, |acc, x| acc * 67 + x);
    (hash ^ code.wrapping_mul(0x9E37_79B9_7F4A_7C15)).wrapping_mul(0xD6E8_FEB8_6659_FD93)
}

#[derive(Default)]
struct Headers {
    ratings: Vec<u32>,
    seconds: u32,
    variant: bool,
}

#[derive(Default)]
struct Counter {
    edges: Counts,
    games: u64,
}

impl Visitor for Counter {
    type Tags = Headers;
    type Movetext = (Chess, u32);
    type Output = ();

    fn begin_tags(&mut self) -> ControlFlow<(), Headers> {
        ControlFlow::Continue(Headers::default())
    }

    fn tag(&mut self, h: &mut Headers, name: &[u8], value: RawTag<'_>) -> ControlFlow<()> {
        let value = value.decode_utf8_lossy();
        match name {
            b"WhiteElo" | b"BlackElo" => h.ratings.extend(value.parse::<u32>()),
            b"TimeControl" => h.seconds = value.split('+').next().and_then(|s| s.parse().ok()).unwrap_or(0),
            b"Variant" | b"FEN" => h.variant = true,
            _ => {}
        }
        ControlFlow::Continue(())
    }

    fn begin_movetext(&mut self, h: Headers) -> ControlFlow<(), (Chess, u32)> {
        let rated = h.ratings.len() == 2 && h.ratings.iter().all(|&r| r >= MIN_ELO);
        if !rated || h.seconds < MIN_SECONDS || h.variant {
            return ControlFlow::Break(());
        }
        self.games += 1;
        ControlFlow::Continue((Chess::default(), 0))
    }

    fn begin_variation(&mut self, _: &mut (Chess, u32)) -> ControlFlow<(), Skip> {
        ControlFlow::Continue(Skip(true))
    }

    fn san(&mut self, (pos, ply): &mut (Chess, u32), san: SanPlus) -> ControlFlow<()> {
        let Ok(m) = san.san.to_move(pos) else { return ControlFlow::Break(()) };
        *self.edges.entry(edge(pos, m)).or_default() += 1;
        pos.play_unchecked(m);
        *ply += 1;
        if *ply < MAX_PLIES { ControlFlow::Continue(()) } else { ControlFlow::Break(()) }
    }

    fn end_game(&mut self, _: (Chess, u32)) {}
}

impl Counter {
    fn moves(&self, pos: &Chess) -> Vec<(Move, u32)> {
        pos.legal_moves()
            .into_iter()
            .filter_map(|m| Some((m, *self.edges.get(&edge(pos, m))?)))
            .collect()
    }

    fn tree(&self, min_share: f64, min_games: u32) -> Vec<(String, Vec<(String, u32)>)> {
        let total = |moves: &[(Move, u32)]| moves.iter().map(|x| x.1).sum::<u32>();
        let key = |pos: &Chess| Epd::from_position(pos, EnPassantMode::Legal).to_string();
        let mut queue = VecDeque::from([Chess::default()]);
        let mut seen = HashSet::from([key(&Chess::default())]);
        let mut tree = Vec::new();
        while let Some(pos) = queue.pop_front() {
            let moves = self.moves(&pos);
            let floor = min_share * f64::from(total(&moves));
            for &(m, games) in &moves {
                let mut child = pos.clone();
                child.play_unchecked(m);
                if f64::from(games) >= floor
                    && total(&self.moves(&child)) >= min_games
                    && seen.insert(key(&child))
                {
                    queue.push_back(child);
                }
            }
            tree.push((key(&pos), moves.into_iter().map(|(m, n)| (uci(m), n)).collect()));
        }
        tree
    }
}

/// An unreadable tail ends the input, because a partial download stops mid-game.
fn count(pgn: impl io::Read) -> Counter {
    let mut counter = Counter::default();
    let mut reader = Reader::new(pgn);
    while let Ok(Some(_)) = reader.read_game(&mut counter) {}
    counter
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [min_share, min_games] = args.as_slice() else {
        panic!("usage: opening-tree MIN_SHARE MIN_GAMES < games.pgn")
    };
    let counter = count(io::stdin().lock());
    let tree = counter.tree(min_share.parse().unwrap(), min_games.parse().unwrap());
    for (key, moves) in &tree {
        let fields: Vec<_> = moves.iter().map(|(uci, n)| format!("\"{uci}\":{n}")).collect();
        println!("{{\"key\":\"{key}\",\"moves\":{{{}}}}}", fields.join(","));
    }
    eprintln!("{} games, {} positions", counter.games, tree.len());
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game(elo: u32, seconds: u32, moves: &str) -> String {
        format!("[WhiteElo \"{elo}\"]\n[BlackElo \"1900\"]\n[TimeControl \"{seconds}+0\"]\n\n{moves} *\n\n")
    }

    fn moves_at<'a>(tree: &'a [(String, Vec<(String, u32)>)], placement: &str) -> Option<&'a Vec<(String, u32)>> {
        tree.iter().find(|(key, _)| key.starts_with(placement)).map(|(_, moves)| moves)
    }

    #[test]
    fn transpositions_merge_and_ineligible_games_are_ignored() {
        let pgn = [
            game(1900, 300, "1. d4 { [%clk 0:05:00] } 1... Nf6 2. c4 e6"),
            game(1900, 300, "1. c4 Nf6 2. d4 g6"),
            game(1000, 300, "1. a4 a5"),
            game(1900, 60, "1. a4 a5"),
        ]
        .concat();
        let tree = count(pgn.as_bytes()).tree(0.0, 1);
        let merged = moves_at(&tree, "rnbqkb1r/pppppppp/5n2/8/2PP4/8/PP2PPPP/RNBQKBNR b").unwrap();
        let mut merged = merged.clone();
        merged.sort();
        assert_eq!(merged, [("e7e6".to_string(), 1), ("g7g6".to_string(), 1)]);
        assert_eq!(tree[0].1.iter().map(|m| m.1).sum::<u32>(), 2);
    }

    #[test]
    fn rare_moves_and_thin_positions_are_pruned() {
        let pgn = game(1900, 300, "1. e4 e5").repeat(9) + &game(1900, 300, "1. d4 d5");
        let size = |share, games| count(pgn.as_bytes()).tree(share, games).len();
        assert_eq!((size(0.0, 1), size(0.2, 1), size(0.0, 2), size(0.0, 10)), (3, 2, 2, 1));
    }
}
