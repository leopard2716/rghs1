const currentFolder = document.getElementById("current");
async function configure(action) {
  try {
    const folder = await action();
    currentFolder.textContent = folder
      ? "Selected folder: " + folder.name + ". You can close this tab."
      : "Using Chrome downloads.";
  } catch (error) {
    if (error.name !== "AbortError") currentFolder.textContent = error.message;
  }
}
document.getElementById("choose").onclick = () =>
  configure(async () => {
    const folder = await window.showDirectoryPicker({ mode: "readwrite", id: "resume-pdfs" });
    await pdfFolder.set(folder);
    return folder;
  });
document.getElementById("reset").onclick = () => configure(() => pdfFolder.set(null));
configure(pdfFolder.read);
