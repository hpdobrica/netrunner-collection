// Tests for the app without the Draft page. The card data is made up (cards.js), so they need no internet.
import { runTests } from '../harness.js';
import './collection.js';
import './decklist.js';
import './pages.js';

await runTests();
