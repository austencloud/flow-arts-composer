/**
 * NUCLEAR CACHE CLEAR - Complete Firebase/Auth Storage Wipeout
 *
 * This utility COMPLETELY removes ALL Firebase-related storage.
 * Use this to fix auth issues caused by old cached data.
 */

/**
 * NUCLEAR OPTION: Delete EVERYTHING Firebase/Auth related
 * This is the most aggressive cache clearing possible
 */
export async function nuclearCacheClear(): Promise<void> {

  // 1. DELETE ALL INDEXEDDB DATABASES (not just Firebase ones)
  try {
    if (window.indexedDB.databases) {
      const databases = await window.indexedDB.databases();

      for (const db of databases) {
        const dbName = db.name;
        if (!dbName) continue;

        // Delete ALL databases (Firebase, Firestore, everything)
        try {
          await new Promise<void>((resolve, reject) => {
            const deleteRequest = window.indexedDB.deleteDatabase(dbName);

            deleteRequest.onsuccess = () => {
              resolve();
            };

            deleteRequest.onerror = () => {
              reject(new Error(`Failed to delete IndexedDB: ${dbName}`));
            };

            deleteRequest.onblocked = () => {
              // Resolve anyway - we'll retry on next load
              resolve();
            };
          });
        } catch {
          // Continue with other databases
        }
      }
    }
  } catch {
    // IndexedDB listing failed
  }

  // ============================================================================
  // 2. CLEAR ALL LOCALSTORAGE
  // ============================================================================
  try {
    localStorage.clear();
  } catch {
    // localStorage clear failed
  }

  // ============================================================================
  // 3. CLEAR ALL SESSIONSTORAGE
  // ============================================================================
  try {
    sessionStorage.clear();
  } catch {
    // sessionStorage clear failed
  }

  // ============================================================================
  // 4. DELETE ALL COOKIES
  // ============================================================================
  try {
    const cookies = document.cookie.split(";");

    for (const cookie of cookies) {
      const cookieName = cookie.split("=")[0]?.trim();
      if (!cookieName) continue;
      // Delete for all possible domains and paths
      document.cookie = `${cookieName}=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;`;
      document.cookie = `${cookieName}=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/; domain=${window.location.hostname};`;
      document.cookie = `${cookieName}=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/; domain=.${window.location.hostname};`;
    }
  } catch {
    // cookie deletion failed
  }

  // ============================================================================
  // 5. CLEAR CACHE STORAGE (Service Worker caches)
  // ============================================================================
  try {
    if ("caches" in window) {
      const cacheNames = await caches.keys();

      for (const cacheName of cacheNames) {
        await caches.delete(cacheName);
      }
    }
  } catch {
    // cache storage clear failed
  }
}

