import { Capacitor, registerPlugin } from '@capacitor/core';

const SunDownload = registerPlugin<{
  writeFile(options: { filename: string; mimeType: string; data: string }): Promise<void>;
}>('SunDownload');

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export async function downloadFile(
  content: BlobPart | Blob,
  filename: string,
  mimeType: string,
): Promise<void> {
  if (Capacitor.getPlatform() === 'android') {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
    await SunDownload.writeFile({
      filename,
      mimeType,
      data: base64(new Uint8Array(await blob.arrayBuffer())),
    });
    return;
  }
  const url = URL.createObjectURL(
    content instanceof Blob ? content : new Blob([content], { type: mimeType }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
