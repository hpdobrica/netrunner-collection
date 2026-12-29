import { eq, test } from '../harness.js';
import { parseDeckText as parse, splitDeckInputs as split } from './functions.js';

test('decklist: a list as NetrunnerDB writes it', () => {
  eq(parse(`Smugglers' Run\n\nZahya Sadeghi: Versatile Smuggler\n\nEvent (6)\n3x Sure Gamble\n3x Blueberry! Diesel ●●\n\n15 influence spent (max 15)\n45 cards (min 45)\nCards up to Gateway\n\nDeck built on https://netrunnerdb.com.`),
    { name: 'Smugglers\' Run', cards: { 30001: 1, 30030: 3, 30002: 3 }, unknown: [] });
});
test('decklist: a count before or after the name', () => {
  for (const line of ['3x Ice Wall', '3 Ice Wall', '3 x Ice Wall', '3× ice wall', 'Ice Wall x3', 'Ice Wall × 3', '  3X  ICE WALL  ']) eq(parse(line).cards, { 26001: 3 }, line);
});
test('decklist: a name that begins with a number', () => {
  eq([parse('15 Minutes').cards, parse('2x 15 Minutes').cards, parse('15 Minutes x2').cards], [{ 26002: 1 }, { 26002: 2 }, { 26002: 2 }]);
});
test('decklist: a name without its accents and signs, or with a set after it', () => {
  eq(parse('1x Pale Ayla\n1x O2 Shortage\n1x Blueberry Diesel\n1x Ice Wall (Downfall)\n1x Hedge Fund [Core Set] (2)').cards, { 30003: 1, 30004: 1, 30002: 1, 26001: 1, 30075: 1 });
});
test('decklist: the same card twice is added up, to 99999 at most', () => {
  eq([parse('2x Ice Wall\n1x Ice Wall').cards, parse('99999x Ice Wall\n5x Ice Wall').cards], [{ 26001: 3 }, { 26001: 99999 }]);
});
test('decklist: a misspelled card is reported, and only the first line can be the name', () => {
  eq(parse('My deck\n3x Hedge Fnud\n1x Ice Wall\nSomething'), { name: 'My deck', cards: { 26001: 1 }, unknown: ['3x Hedge Fnud', 'Something'] });
});
test('decklist: headings and totals are neither cards nor reported', () => {
  for (const line of ['Event (16)', '15 influence', '20 agenda points', 'Cards up to Elevation', 'Sets: Gateway', 'Included packs: Core', 'Total: 45', 'https://jinteki.net']) {
    eq(parse(`1x Ice Wall\n${line}`).unknown, [], line);
  }
});
test('decklist: a very long line is reported at once', () => {
  const from = performance.now(), { unknown } = parse(`1${' '.repeat(50000)}x`.concat('y'.repeat(400)));
  eq([unknown.length, unknown[0].length <= 61, performance.now() - from < 500], [1, true, true]);
});
test('decklist: empty text is an empty list', () => eq(parse(' \r\n\n'), { name: '', cards: {}, unknown: [] }));
test('several lists: each link is one, and a name after an empty line starts another', () => {
  eq(split('https://netrunnerdb.com/en/decklist/1\nFirst\n3x Ice Wall\n\nEvent (3)\n3x Sure Gamble\n\nSecond\n1x Hedge Fund\n  https://netrunnerdb.com/en/deck/view/2 '),
    ['https://netrunnerdb.com/en/decklist/1', 'First\n3x Ice Wall\n\nEvent (3)\n3x Sure Gamble\n', 'https://netrunnerdb.com/en/deck/view/2', 'Second\n1x Hedge Fund']);
});
test('several lists: no text is no list', () => eq(split('\n \n'), []));
