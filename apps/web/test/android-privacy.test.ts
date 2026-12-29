import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const main = resolve(import.meta.dirname, '..', 'android', 'app', 'src', 'main');
const manifest = readFileSync(resolve(main, 'AndroidManifest.xml'), 'utf8');

describe('Android keeps the account on the phone', () => {
  it('leaves the session and the shifts out of Google backups and phone-to-phone copies', () => {
    expect(manifest).toContain('android:allowBackup="false"');
    expect(manifest).toContain('android:fullBackupContent="false"');
    expect(manifest).toContain('android:dataExtractionRules="@xml/data_extraction_rules"');

    const rules = readFileSync(resolve(main, 'res/xml/data_extraction_rules.xml'), 'utf8');
    for (const section of ['cloud-backup', 'device-transfer']) {
      const body = rules.match(new RegExp(`<${section}>([\\s\\S]*?)</${section}>`))?.[1] ?? '';
      for (const domain of ['root', 'file', 'database', 'sharedpref', 'external']) {
        expect(body, `${section} ${domain}`).toContain(`<exclude domain="${domain}" path="." />`);
      }
      expect(body).not.toContain('<include');
    }
  });

  it('does not ask for the fingerprint, which only the sign-in library wants', () => {
    for (const name of ['USE_BIOMETRIC', 'USE_FINGERPRINT']) {
      expect(manifest).toContain(`android.permission.${name}" tools:node="remove"`);
    }
  });

  it('asks for storage only on Android 8 and 9, where saving to Downloads needs it', () => {
    expect(manifest).toMatch(
      /android\.permission\.WRITE_EXTERNAL_STORAGE"\s+android:maxSdkVersion="28"/,
    );
    const plugin = readFileSync(
      resolve(main, 'java/com/kodaapps/sun/SunDownloadPlugin.java'),
      'utf8',
    );
    expect(plugin).toContain('requestPermissionForAlias("storage", call, "afterStorageRequest")');
  });
});
