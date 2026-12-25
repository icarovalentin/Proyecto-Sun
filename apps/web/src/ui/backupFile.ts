import type { IsoDate } from '@sun/core';
import { downloadFile } from '../data/fileDownload';
import type { SunStore } from '../data/store';

export const backupFileName = (today: IsoDate) => `sun-copia-${today}.json`;

/** Saves the backup file on this device and answers with its name. */
export async function downloadBackup(store: SunStore, today: IsoDate): Promise<string> {
  const name = backupFileName(today);
  await downloadFile(await store.exportBackupJson(), name, 'application/json');
  return name;
}
