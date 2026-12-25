# `make` runs the checks. `make book` rebuilds book.json from a Lichess dump.
DUMP ?= https://database.lichess.org/standard/lichess_db_standard_rated_2026-11.pgn.zst
BYTES ?= 1048576000
SOURCE ?= Lichess, November 2026, players rated 1600+
MIN_SHARE ?= 0.01
MIN_GAMES ?= 100
NODES ?= 300000
WORK ?= build/work

test:
	npm test --silent
	cd build/tree && cargo test --release --quiet

book: $(WORK)/evals.done
	node build/assemble.mjs $(WORK)/tree.jsonl $(WORK)/evals.jsonl build/eco "$(SOURCE)" > $(WORK)/book.json
	mv $(WORK)/book.json book.json

$(WORK)/evals.done: $(WORK)/tree.jsonl
	node build/grade.mjs $< $(WORK)/evals.jsonl $(NODES)
	touch $@

$(WORK)/tree.jsonl: $(WORK)/games.pgn.zst
	cd build/tree && cargo build --release --quiet
	zstd -dcq $< 2>/dev/null | build/tree/target/release/opening-tree $(MIN_SHARE) $(MIN_GAMES) > $@

$(WORK)/games.pgn.zst:
	mkdir -p $(WORK)
	curl -f --speed-limit 20000 --speed-time 30 -r 0-$$(($(BYTES) - 1)) $(DUMP) -o $@

.PHONY: test book
