// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

// Exercise the packaged worker in a fresh Node process with a simulated Chrome API.
// There is no browser profile. Any network access fails the test.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const dir = resolve('dist/chrome/' + pkg.name + '-chrome-v' + pkg.version);
const manifest = JSON.parse(await readFile(resolve(dir, 'manifest.json'), 'utf8'));
const runtimeId = 'a'.repeat(32);
const origin = 'chrome-extension://' + runtimeId + '/';
let network = 0;
globalThis.fetch = async () => { network++; throw new Error('Unexpected request'); };

function event() {
  const listeners = [];
  return { addListener(fn) { listeners.push(fn); }, listeners };
}

function area() {
  const records = {};
  return {
    records,
    async get(keys) {
      if (keys == null) return { ...records };
      return Object.fromEntries([keys].flat().filter(k => k in records).map(k => [k, records[k]]));
    },
    async set(entries) { Object.assign(records, entries); },
    async remove(keys) { for (const k of [keys].flat()) delete records[k]; },
    async clear() { await this.remove(Object.keys(records)); },
  };
}

const local = area();
const session = area();
const scripts = [];
let granted = false;
const runtime = {
  id: runtimeId, getURL: path => origin + path, getManifest: () => manifest,
  onInstalled: event(), onStartup: event(), onMessage: event(),
};
globalThis.chrome = {
  runtime,
  permissions: {
    contains: async () => granted, onRemoved: event(), remove: async () => { granted = false; return true; },
  },
  storage: { session, local, onChanged: event() },
  scripting: {
    getRegisteredContentScripts: async () => scripts.slice(),
    registerContentScripts: async items => scripts.push(...items),
    unregisterContentScripts: async () => { scripts.length = 0; },
  },
  tabs: { onRemoved: event() },
};

await import(pathToFileURL(resolve(dir, manifest.background.service_worker)).href);
const [handle] = runtime.onMessage.listeners;
assert.equal(typeof handle, 'function');
const options = { id: runtimeId, url: origin + 'options.html', tab: { id: 1 } };
const site = { id: runtimeId, url: 'https://chatgpt.com/', origin: 'https://chatgpt.com', tab: { id: 2, url: 'https://chatgpt.com/' } };
const send = (type, sender = options, payload) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('No reply to ' + type)), 2000);
  handle({ type, payload }, sender, reply => { clearTimeout(timer); resolve(reply); });
});

await local.set({ usageSnapshotV1: { old: true }, geminiExecuteQueryUrlV1: 'old' });
assert.equal((await send('ACCESS_STATUS')).enabled, false);
assert.equal((await send('ACCESS_ACCEPT', site)).ok, false);
assert.equal((await send('GEMINI_ASYNC_SYNC_REQUEST')).ok, false);
assert.deepEqual(local.records, {});
assert.deepEqual(scripts, []);
granted = true;
assert.equal((await send('ACCESS_STATUS')).enabled, false);
assert.equal((await send('ACCESS_ACCEPT')).enabled, true);
assert.equal(scripts.length, 4);
for (const registration of scripts) {
  assert.equal(registration.persistAcrossSessions, false);
  for (const filename of registration.js) assert.ok((await readFile(resolve(dir, filename))).length > 0);
}
const guide = await readFile('docs/en/data.md', 'utf8');
const example = JSON.parse(guide.match(/```json\s+([\s\S]*?)```/)[1]);
const result = await send(example.type, site, example.payload);
assert.equal(result.ok, true);
assert.equal(session.records.usageSnapshotV1?.metrics[0]?.remaining, '72');
assert.equal(local.records.usageSnapshotV1, undefined);
assert.equal((await send('ACCESS_REVOKE')).enabled, false);
assert.equal(granted, false);
assert.deepEqual(scripts, []);
assert.deepEqual(session.records, {});
assert.equal((await send(example.type, site, example.payload)).ok, false);
assert.deepEqual(session.records, {});
assert.equal(network, 0);
console.log('Packaged worker verified with synthetic input and no network access.');
