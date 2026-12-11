// The package ships plain ES modules, so there is nothing to compile.
// "build" verifies the publishable files instead: every module loads,
// the bin has a shebang and the CLI answers --version offline.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { main, VERSION } from '../src/cli.js';

const root = resolve(import.meta.dirname ?? new URL('.', import.meta.url).pathname, '..');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const modules = ['src/fee.js', 'src/dates.js', 'src/razorpay.js', 'src/cli.js'];

for (const file of modules) await import(pathToFileURL(resolve(root, file)).href);

const binPath = resolve(root, pkg.bin.rzp);
if (!readFileSync(binPath, 'utf8').startsWith('#!/usr/bin/env node')) {
  throw new Error(`${pkg.bin.rzp} is missing its shebang`);
}

if (VERSION !== pkg.version) throw new Error(`VERSION ${VERSION} does not match package.json ${pkg.version}`);
/** @type {string[]} */
const out = [];
const code = await main(['--version'], { env: {}, out: (line) => out.push(line), err: (line) => out.push(line) });
if (code !== 0 || out[0] !== pkg.version) throw new Error('rzp --version failed');

console.log(`build check ok: ${modules.length} modules, bin ${pkg.bin.rzp}, v${pkg.version}`);
