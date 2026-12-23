let database;

function openHistory() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("architectural-cad-exports", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("exports", { keyPath: "id", autoIncrement: true });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => {
    database = undefined;
    throw error;
  });
  return database;
}

async function archive(file) {
  const db = await openHistory();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("exports", "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.objectStore("exports").add(file);
  });
}

export async function previousExports() {
  const db = await openHistory();
  return new Promise((resolve, reject) => {
    const request = db.transaction("exports").objectStore("exports").getAll();
    request.onsuccess = () => resolve(request.result.reverse());
    request.onerror = () => reject(request.error);
  });
}

export function downloadFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function saveExport(blob, filename, { drawing, revision, type }) {
  let saved = true;
  try {
    await archive({ blob, filename, drawing, revision, type, time: Date.now() });
  } catch {
    saved = false;
  }
  downloadFile(blob, filename);
  return saved;
}
