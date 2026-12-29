// What the test pages share: collecting the tests, comparing, and showing how they went. The page needs #sum and #out, see runner/browser.mjs.

// ?only=text in the address runs the tests with that in their name.
const only = new URLSearchParams(location.search).get('only') || '';
const tests = [];
export const test = (name, fn) => { if (name.includes(only)) tests.push([name, fn]); };
export const eq = (a, b, what = '') => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${what}\n  got      ${x}\n  expected ${y}`); };
export const throws = (fn, re) => { try { fn(); } catch (e) { if (re.test(e.message)) return; throw new Error(`wrong error: ${e.message}`); } throw new Error(`no error, expected ${re}`); };

/** All at once, so the slow ones don't wait for each other. The list keeps the order in which they were added. */
export async function runTests() {
  let failed = 0;
  await Promise.all(tests.map(async ([name, fn]) => {
    const li = document.createElement('li');
    li.textContent = `… ${name}`;
    document.getElementById('out').append(li);
    try { const note = await fn(); li.textContent = `✓ ${name}${note ? `: ${note}` : ''}`; } catch (e) { failed++; li.className = 'fail'; li.textContent = `✗ ${name}: ${e.message}`; }
  }));
  document.getElementById('sum').textContent = failed ? `${failed} of ${tests.length} failed` : `All ${tests.length} tests passed`;
}
