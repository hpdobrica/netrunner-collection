// Makes draft sets in the background, so the page doesn't freeze. To cancel, the page terminates the worker.
//   in:  { id, job: 'draftSet', input }   input: as in generate.js, without randomFrom
//   out: { id, result } or { id, error }
import { makeDraftSet } from './generate.js';
import { randomFrom } from './random.js';

const JOBS = { draftSet: makeDraftSet };

self.onmessage = ({ data: { id, job, input } }) => {
  try {
    self.postMessage({ id, result: JOBS[job]({ ...input, randomFrom }) });
  } catch (e) {
    self.postMessage({ id, error: e.message });
  }
};
