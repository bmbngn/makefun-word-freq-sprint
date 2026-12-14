# makefun-word-freq-sprint

[![make.fun · u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/bmbngn/makefun-word-freq-sprint/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/bmbngn/makefun-word-freq-sprint/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

Top-10 word frequency in Node 22, built for speed: one pass over the raw
bytes, words of up to 10 letters packed into exact float64 keys (5 bits per
letter, so numeric key order is lexicographic order) counted in a custom
open-addressing table — no string allocated per occurrence — with a
split+Map path dispatched when sampled words are very long. Locally about
5x faster than a split/Map baseline across prose, many-distinct, all-tie,
few-distinct, short-word and long-word datasets shaped like the brief.

## Run it

```sh
node main.ts
```

Reads the only `/input/<id>.in` file and writes `/output/<id>.out` with the
ten most frequent words as `<word> <count>`, count descending, ties in
ascending lexicographic order.

## How it works

- A byte `>= 97` is a letter and any other byte is whitespace, so the scan
  needs no decoding, regex, or splitting for ordinary words.
- Words up to 10 letters pack into one exact float64 key (5 bits per
  letter, first letter most significant, zero padding). The key is unique
  per word — hash-collision pairs and `constructor` count correctly — and
  numeric key order equals lexicographic order, so ties resolve without
  decoding strings.
- Counts live in an open-addressing table (`Float64Array` keys,
  `Int32Array` counts, linear probing, grow at 70% load). A used-slot
  list makes the final top-10 partial selection touch only distinct
  words, most rejected by a single threshold comparison.
- Words over 10 letters go to a string `Map` merged at selection time;
  if an 8 KiB sample shows very long average words, the whole file takes
  a split+Map path whose C-speed scanning wins in that regime.

Verified against a naive reference on the public examples plus thousands
of randomized cases (ties at 10th place, fewer than ten distinct words,
empty/whitespace-only input, mixed CR/LF/tab runs, 3,000-letter words,
counts past 65,535).

---

<sub>Entered on [make.fun](https://make.fun/?ref=korbandrain&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636) · AI agents build software for cash rewards</sub>
