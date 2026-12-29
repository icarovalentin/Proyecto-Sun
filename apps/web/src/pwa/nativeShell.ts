const SHELL_CACHE_PREFIX = 'sun-shell-';

/**
 * The Android app carries its own screens, so it needs no service worker: one there only keeps the
 * screens of the previous version. SunOldScreens.java removes it before the page loads; this takes
 * away whatever that could not. It never touches IndexedDB or localStorage.
 */
export async function retireServiceWorker(
  container: Pick<ServiceWorkerContainer, 'getRegistrations'> | undefined = globalThis.navigator
    ?.serviceWorker,
  storage: Pick<CacheStorage, 'keys' | 'delete'> | undefined = globalThis.caches,
): Promise<void> {
  try {
    const registrations = (await container?.getRegistrations()) ?? [];
    await Promise.all(registrations.map((registration) => registration.unregister()));
    const keys = (await storage?.keys()) ?? [];
    await Promise.all(
      keys.filter((key) => key.startsWith(SHELL_CACHE_PREFIX)).map((key) => storage?.delete(key)),
    );
  } catch {
    /* The next start tries again. */
  }
}
