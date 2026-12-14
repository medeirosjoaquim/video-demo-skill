// Open a VISIBLE Chrome on a persistent profile so a human can sign in to a site once.
// Later headless recordings reuse the session with webrec's { profile: '<name>' }.
//
//   node login.mjs <profile-name-or-path> <url> [done-url-regex]
//   node login.mjs github https://github.com/login '^https://github\.com/?$'
// Without a regex it waits until the window is closed.
import { chromium } from 'playwright-core';
import { findChrome } from './common.mjs';
import { profilePath } from './webrec.mjs';

const [name, url, done] = process.argv.slice(2);
if (!name || !url) { console.error('usage: node login.mjs <profile> <url> [done-url-regex]'); process.exit(2); }
const dir = profilePath(name);
const ctx = await chromium.launchPersistentContext(dir, { executablePath: findChrome(), headless: false, viewport: null });
const p = ctx.pages()[0] || await ctx.newPage();
await p.goto(url);
console.log(`LOGIN WINDOW OPEN (profile ${dir}). Sign in${done ? '' : ', then close the window'}.`);
if (done) { await p.waitForURL(new RegExp(done), { timeout: 30 * 60 * 1000 }); console.log('SIGNED IN: ' + p.url()); await new Promise((r) => setTimeout(r, 3000)); await ctx.close(); }
else await new Promise((r) => ctx.on('close', r));
console.log('PROFILE SAVED ' + dir);
