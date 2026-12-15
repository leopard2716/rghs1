const pdfFolder = (() => {
  // Directory handles are structured-cloneable in IndexedDB, not chrome.storage.
  function access(write, folder) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open("resume-folders", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("settings");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction("settings", write ? "readwrite" : "readonly");
        const store = tx.objectStore("settings");
        const request = write
          ? folder
            ? store.put(folder, "root")
            : store.delete("root")
          : store.get("root");
        tx.oncomplete = () => resolve(write ? folder : request.result);
        tx.onabort = () => reject(tx.error);
        db.close();
      };
    });
  }

  async function save(root, parts, blob) {
    if (!Array.isArray(parts) || parts.length !== 4)
      throw Error("Update and restart the backend to enable custom PDF folders.");
    if (
      parts.some(
        (part) =>
          typeof part !== "string" ||
          !/^[\p{L}\p{N} _.()-]{1,110}$/u.test(part) ||
          /[. ]$/.test(part)
      ) ||
      !/^\d{2}-\d{2}-\d{4}$/.test(parts[1]) ||
      !parts[3].endsWith(".pdf") ||
      (await blob.slice(0, 5).text()) !== "%PDF-"
    )
      throw Error("Invalid PDF or filename.");
    if ((await root.queryPermission({ mode: "readwrite" })) !== "granted")
      throw Error("Choose the PDF folder again in Settings to restore write access.");
    return navigator.locks.request("resume-pdf-save", async () => {
      let dir = root;
      const folders = parts.slice(0, 3);
      for (const name of folders) dir = await dir.getDirectoryHandle(name, { create: true });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      for (let n = 1; ; n++) {
        const name = n === 1 ? parts[3] : parts[3].slice(0, -4) + " (" + n + ").pdf";
        const path = [root.name, ...folders, name].join("\\");
        let existing;
        try {
          existing = await dir.getFileHandle(name);
        } catch (error) {
          if (error.name !== "NotFoundError") throw error;
        }
        if (existing) {
          const file = await existing.getFile();
          if (file.size === bytes.length) {
            const old = new Uint8Array(await file.arrayBuffer());
            if (bytes.every((b, i) => b === old[i])) return path;
          }
          continue;
        }
        const handle = await dir.getFileHandle(name, { create: true });
        const writer = await handle.createWritable();
        try {
          await writer.write(blob);
          await writer.close();
        } catch (error) {
          await writer.abort().catch(() => {});
          throw error;
        }
        return path;
      }
    });
  }
  return { read: () => access(false), set: (folder) => access(true, folder), save };
})();
