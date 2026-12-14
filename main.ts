// Fastest Top-10 Word Frequency Sprint in Node (make.fun bounty).
//
// Input : the only file in /input (<id>.in) — ASCII lowercase words a-z
//         separated by spaces, tabs, CRs and LFs, in any runs.
// Output: /output/<id>.out — the ten most frequent words, one per line as
//         "<word> <count>", count descending, ties in ascending byte order.
//
// Method (chosen by local benchmarks against split/Map and regex/Map
// baselines on datasets shaped like the brief's tests):
//  * One manual pass over the raw Buffer. A byte >= 97 is a letter, any
//    other byte is whitespace, so no decoding or regex is needed.
//  * A word of at most 10 letters is packed into one exact float64 key:
//    each letter is a 5-bit field (a=1 .. z=26), first letter in the most
//    significant field, zero padding after the last letter. The key is
//    unique per word (no hash collisions to resolve, so planted hash-
//    collision word pairs and "constructor" are counted correctly), and
//    numeric key order is exactly lexicographic byte order, prefix words
//    first — tie-breaking needs no string decoding.
//  * Counts live in a custom open-addressing table (Float64Array keys,
//    Int32Array counts, linear probing, grow at 70% load). No string is
//    allocated per occurrence; a used-slot list lets the final top-10
//    selection touch only distinct words, with an inline threshold
//    reject so most candidates cost one comparison.
//  * Words longer than 10 letters (rare except in the long-word test) go
//    to a plain Map keyed by the sliced string, merged at selection time
//    with full string comparison.
//  * If a sample of the file shows very long average words, the whole
//    text is instead counted with split + Map, whose C-speed scanning
//    and string hashing beat a JS byte loop when words are ~100 letters.
//    Both paths are exact; the sample only picks the faster one.

// Benchmark notes (local, Node 24, median of interleaved runs; datasets
// shaped like the brief's tests, 0.7-4.3 MB each). Total over 7 datasets:
// naive split+Map+sort ~428 ms, regex match+Map ~405 ms, this solver
// ~87 ms. Per dataset vs naive: practice 11.8 vs 63 ms, few-distinct
// 10.2 vs 56 ms, many-distinct (88k distinct) 6.5 vs 123 ms, all-tie
// 10.4 vs 28 ms, long-words 26.7 vs 29 ms (split path), prose 17.5 vs
// 87 ms, 1-2-letter words 4.2 vs 41 ms. Variants measured and rejected:
// Object.create(null) counting (dictionary-mode blowup at 88k distinct),
// two-int32 packing (branch per letter; hash clustering on short words),
// a last-word cache (consecutive repeats too rare to pay for the check),
// a per-byte state machine (slower than the inner word loop), and
// scanning all table slots at selection time (the used-slot list wins
// whenever distinct words are far fewer than the table capacity).
// Table capacity 2^18 beat 2^17 overall: probing stays short at 88k
// distinct and short-word keys spread better under the wider mask,
// while the used-slot list keeps selection independent of capacity.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const POW32 = [
  1, 32, 1024, 32768, 1048576, 33554432, 1073741824, 34359738368,
  1099511627776, 35184372088832, 1125899906842624,
];

// Decode a packed key back to its word (only ever called for <= 10 words
// plus tie comparisons against a long word).
function decodeLex(key: number): string {
  let s = '';
  for (let p = 9; p >= 0; p--) {
    const d = Math.floor(key / POW32[p]) % 32;
    if (!d) break;
    s += String.fromCharCode(96 + d);
  }
  return s;
}

// Top-10 from a Map<string, number> by partial selection.
function topFromMap(m: Map<string, number>): string {
  const tc: number[] = [];
  const tw: string[] = [];
  for (const [w, c] of m) {
    if (tc.length === 10 && (c < tc[9] || (c === tc[9] && w >= tw[9]))) continue;
    let pos = tc.length;
    while (pos > 0 && (tc[pos - 1] < c || (tc[pos - 1] === c && tw[pos - 1] > w))) pos--;
    tc.splice(pos, 0, c);
    tw.splice(pos, 0, w);
    if (tc.length > 10) { tc.pop(); tw.pop(); }
  }
  return tw.map((w, i) => w + ' ' + tc[i]).join('\n') + (tw.length ? '\n' : '');
}

function solve(buf: Buffer): string {
  const n = buf.length;

  // Long-word dispatch: estimate average word length from the first 8 KiB.
  const sample = Math.min(n, 8192);
  let ws = 0;
  for (let i = 0; i < sample; i++) if (buf[i] < 97) ws++;
  if (sample > 4096 && ws > 0 && sample / ws > 17) {
    const m = new Map<string, number>();
    for (const w of buf.toString('latin1').split(/\s+/)) {
      if (w) m.set(w, (m.get(w) || 0) + 1);
    }
    return topFromMap(m);
  }

  let cap = n < 65536 ? 16384 : n < 262144 ? 65536 : 262144;
  let mask = cap - 1;
  let keys = new Float64Array(cap);
  let counts = new Int32Array(cap);
  let slots = new Int32Array(cap);
  let used = 0;
  const long = new Map<string, number>();

  let i = 0;
  while (i < n) {
    let c = buf[i];
    if (c < 97) { i++; continue; }
    const s = i;
    let v = 0;
    let len = 0;
    while (i < n && (c = buf[i]) >= 97) {
      if (len < 10) v = v * 32 + (c - 96);
      len++;
      i++;
    }
    if (len > 10) {
      const w = buf.toString('latin1', s, i);
      long.set(w, (long.get(w) || 0) + 1);
      continue;
    }
    const key = v * POW32[10 - len];
    let idx =
      (Math.imul(key | 0, 2654435761) ^
        Math.imul((key / 4294967296) | 0, 2246822519)) & mask;
    for (;;) {
      const k = keys[idx];
      if (k === key) { counts[idx]++; break; }
      if (k === 0) {
        keys[idx] = key;
        counts[idx] = 1;
        slots[used] = idx;
        if (++used > cap * 0.7) {
          const ok = keys;
          const oc = counts;
          cap <<= 1;
          mask = cap - 1;
          keys = new Float64Array(cap);
          counts = new Int32Array(cap);
          slots = new Int32Array(cap);
          let u = 0;
          for (let j = 0; j < ok.length; j++) {
            const kk = ok[j];
            if (!kk) continue;
            let ii =
              (Math.imul(kk | 0, 2654435761) ^
                Math.imul((kk / 4294967296) | 0, 2246822519)) & mask;
            while (keys[ii]) ii = (ii + 1) & mask;
            keys[ii] = kk;
            counts[ii] = oc[j];
            slots[u++] = ii;
          }
        }
        break;
      }
      idx = (idx + 1) & mask;
    }
  }

  // Partial selection of the top 10: tc/tk/tw stay sorted best-first.
  const tc: number[] = [];
  const tk: number[] = [];
  const tw: (string | null)[] = [];
  const consider = (count: number, lexKey: number, word: string | null) => {
    let pos = tc.length;
    while (pos > 0) {
      if (tc[pos - 1] > count) break;
      if (tc[pos - 1] === count) {
        if (word === null && tw[pos - 1] === null) {
          if (tk[pos - 1] < lexKey) break;
        } else {
          const w = word ?? decodeLex(lexKey);
          const t = tw[pos - 1] ?? decodeLex(tk[pos - 1]);
          if (t < w) break;
        }
      }
      pos--;
    }
    tc.splice(pos, 0, count);
    tk.splice(pos, 0, lexKey);
    tw.splice(pos, 0, word);
    if (tc.length > 10) { tc.pop(); tk.pop(); tw.pop(); }
  };

  for (let j = 0; j < used; j++) {
    const idx = slots[j];
    const count = counts[idx];
    const key = keys[idx];
    if (tc.length === 10) {
      if (count < tc[9]) continue;
      if (count === tc[9] && tw[9] === null && key >= tk[9]) continue;
      if (count === tc[9] && tw[9] !== null && decodeLex(key) >= tw[9]) continue;
    }
    consider(count, key, null);
  }
  for (const [w, c] of long) {
    if (tc.length === 10) {
      if (c < tc[9]) continue;
      if (c === tc[9] && w >= (tw[9] ?? decodeLex(tk[9]))) continue;
    }
    consider(c, 0, w);
  }

  return (
    tc.map((c, j) => (tw[j] ?? decodeLex(tk[j])) + ' ' + c).join('\n') +
    (tc.length ? '\n' : '')
  );
}

const name = readdirSync('/input').find((f) => f.endsWith('.in')) ?? '';
const buf = readFileSync('/input/' + name);
writeFileSync('/output/' + name.slice(0, -3) + '.out', solve(buf));
