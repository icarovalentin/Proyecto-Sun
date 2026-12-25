import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

it('the Android app can tell when the phone is offline', () => {
  // Without this permission the WebView never reports going offline, so a phone in airplane mode
  // showed "No se pudo sincronizar" instead of "Sin internet" (Questão, S21, 24/12).
  const manifest = readFileSync(
    resolve(import.meta.dirname, '../android/app/src/main/AndroidManifest.xml'),
    'utf8',
  );
  expect(manifest).toContain('android.permission.ACCESS_NETWORK_STATE');
});
