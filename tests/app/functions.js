// Functions of app.js, to test them one by one. app.js is a plain script, so its functions belong to the window of the started app, and they still
// work after it's closed. What it declares with const or let can't be reached like this.
import { openApp } from './open-app.js';

const app = await openApp();
export const { migrate, readBackup, parseDeckText, splitDeckInputs, Object: AppObject } = app.win;
await app.close();
