// Repeatable random numbers: the same text always gives the same numbers, on every device.
// Keep. Changing this gives every seed other packs.
//
// The algorithm is sfc32. Its four starting numbers come from the bytes of the text (UTF-8), and the first 15 results are
// skipped, so texts that look alike still give unrelated numbers.

/** text -> { random, below, shuffle } */
export function randomFrom(text) {
  const start = [0x9e3779b9, 0x243f6a88, 0xb7e15162, 0xdeadbeef], times = [0x01000193, 0x85ebca6b, 0xc2b2ae35, 0x27d4eb2f];
  for (const byte of new TextEncoder().encode(text)) {
    for (let i = 0; i < 4; i++) {
      start[i] = Math.imul(start[i] ^ byte, times[i]);
      start[i] ^= start[i] >>> 15;
    }
  }
  let [a, b, c, d] = start;
  /** From 0 up to, but not including, 1. */
  const random = () => {
    const t = (a + b + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  /** One of 0 to n - 1. */
  const below = n => Math.floor(random() * n);
  /** In place: from the last item to the first, each swapped with a random one at or before its place. */
  const shuffle = list => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = below(i + 1);
      [list[i], list[j]] = [list[j], list[i]];
    }
  };
  for (let i = 0; i < 15; i++) random();
  return { random, below, shuffle };
}
