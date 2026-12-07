import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { packagerConfig } = require('../../forge.config.cjs');

test('desktop builds never include development history, credentials or tests', () => {
  const ignored = packagerConfig.ignore;
  for (const file of ['/desktop/data', '/desktop/data/observations.ndjson', '/desktop/data/identity.json', '/desktop/connectors/.env.local', '/desktop/app/repository.atira', '/desktop/app/private.atira-sync', '/desktop/app/main.test.mjs', '/node_modules']) {
    assert.equal(ignored(file), true, file);
  }
  for (const file of ['/desktop/app/main.mjs', '/desktop/collector/windows-sampler.ps1', '/desktop/browser-extension/service-worker.js', '/dist/index.html', '/assets/icon.png', '/package.json']) {
    assert.equal(ignored(file), false, file);
  }
});
