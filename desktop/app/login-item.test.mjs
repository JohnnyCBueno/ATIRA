import assert from 'node:assert/strict';
import test from 'node:test';
import { WINDOWS_BACKGROUND_ARGUMENT, windowsLoginItemOptions } from './login-item.mjs';

test('targets the stable Squirrel launcher rather than a versioned executable', () => {
  assert.deepEqual(
    windowsLoginItemOptions('C:\\Users\\Owner\\AppData\\Local\\ATIRA\\app-1.0.9\\ATIRA.exe', true),
    {
      openAtLogin: true,
      enabled: true,
      path: 'C:\\Users\\Owner\\AppData\\Local\\ATIRA\\ATIRA.exe',
      args: [WINDOWS_BACKGROUND_ARGUMENT],
    },
  );
});

test('uses the same stable target when startup is disabled', () => {
  const settings = windowsLoginItemOptions('C:\\ATIRA\\app-1.0.9\\ATIRA.exe', false);
  assert.equal(settings.openAtLogin, false);
  assert.equal(settings.enabled, false);
  assert.deepEqual(settings.args, ['--background']);
});

