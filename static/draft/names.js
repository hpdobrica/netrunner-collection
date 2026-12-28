// Players' names and draft codes in online drafts. The app and the draft service both use this, so they agree on what's valid.
// No page or storage access.

export const NAME_LENGTH = 20;

// Control characters, halves of characters, and what changes the direction of the text around the name.
const BAD = /[\p{Cc}\p{Cs}\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;

/** Something visible in it, and none of the characters above. */
export const isName = s => typeof s === 'string' && s === s.trim() && s !== '' && [...s].length <= NAME_LENGTH && /[\p{L}\p{N}\p{P}\p{S}]/u.test(s) && s.search(BAD) < 0;

/** A typed name as a valid one, or '' if nothing is left of it. */
export function nameFrom(text) {
  const name = [...text.replace(BAD, '').trim()].slice(0, NAME_LENGTH).join('').trim();
  return isName(name) ? name : '';
}

/** What draft codes are made of: 32 letters and digits, without lookalikes such as 0 and o. */
export const CODE_LETTERS = '23456789abcdefghijkmnpqrstuvwxyz';
const CODE_LENGTH = 8;

/** A typed or linked draft code as the service knows it, or '' if it can't be one. */
export function codeFrom(text) {
  const code = text.toLowerCase().replace(/[\s-]/g, '');
  return code.length === CODE_LENGTH && [...code].every(c => CODE_LETTERS.includes(c)) ? code : '';
}
/** A draft code to read: k7mf-2xqp. */
export const codeText = code => `${code.slice(0, 4)}-${code.slice(4)}`;
