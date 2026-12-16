const databaseName = "dirrtrades-reading-library";
const storeName = "books";
let databasePromise: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("Local file storage is unavailable in this browser."));
  }
  if (databasePromise) return databasePromise;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Could not open the reading library."));
  });
  const pending = opening.catch((error: unknown) => {
    databasePromise = undefined;
    throw error;
  });
  databasePromise = pending;
  return pending;
}

export async function saveReadingFile(bookId: string, file: File) {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).put(file, bookId);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("Could not save the reading file."));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("Saving the reading file was cancelled."));
  });
}

export async function loadReadingFile(bookId: string) {
  const database = await openDatabase();
  return new Promise<Blob | null>((resolve, reject) => {
    const request = database.transaction(storeName).objectStore(storeName).get(bookId);
    request.onsuccess = () =>
      resolve(request.result instanceof Blob ? request.result : null);
    request.onerror = () =>
      reject(request.error ?? new Error("Could not load the reading file."));
  });
}

export async function deleteReadingFile(bookId: string) {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).delete(bookId);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("Could not remove the reading file."));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("Removing the reading file was cancelled."));
  });
}
