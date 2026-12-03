import { decodeBackupPdf, encodeBackupPdf, validateBackupPdf } from "./backup-pdfs.js";
import { listStoredPdfIds, listStoredPdfs, storePdf } from "./pdf-storage.js";
import { isUploadedWallpaper, listWallpapers, readWallpaper, restoreWallpaper } from "./wallpaper-storage.js";

const appName = "PANDORA II";
const storagePrefix = "pandora-ii.";
const mergeKeys = new Map([
  ["pandora-ii.tasks", "id"],
  ["pandora-ii.archived-task-rewards", "id"],
  ["pandora-ii.saved-resources", "id"],
  ["pandora-ii.custom-quizzes", "id"],
  ["pandora-ii.quiz-history", "attemptId"],
]);
const imageTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
const maxWallpaperBytes = 10 * 1024 * 1024;

export async function createStudyBackup(includePdfs) {
  const entries = {};
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key?.startsWith(storagePrefix)) continue;
    const value = localStorage.getItem(key);
    if (value !== null) entries[key] = value;
  }
  const pdfs = [];
  if (includePdfs) {
    for (const record of await listStoredPdfs()) pdfs.push(await encodeBackupPdf(record));
  }
  const wallpapers = [];
  for (const { id } of await listWallpapers()) {
    const record = await readWallpaper(id);
    if (!record) continue;
    const { base64 } = await encodeBackupPdf({ file: record.image });
    wallpapers.push({ id, name: record.name, type: record.image.type, base64 });
  }
  return { app: appName, version: 3, exportedAt: new Date().toISOString(), entries, pdfs, wallpapers };
}

function validateWallpaper(record) {
  const { id, name, type, base64 } = record ?? {};
  if (!isUploadedWallpaper(id) || typeof name !== "string" || !name.trim() ||
      !imageTypes.has(type) || typeof base64 !== "string" || base64.length < 16 ||
      base64.length > Math.ceil(maxWallpaperBytes / 3) * 4 ||
      base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new Error("Invalid wallpaper entry.");
  }
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const header = atob(base64.slice(0, 16));
  const validHeader = type === "image/png" ? header.startsWith("\x89PNG\r\n\x1a\n")
    : type === "image/jpeg" ? header.startsWith("\xff\xd8\xff")
    : header.startsWith("RIFF") && header.slice(8) === "WEBP";
  if (!validHeader || base64.length / 4 * 3 - padding > maxWallpaperBytes) {
    throw new Error("Invalid wallpaper content.");
  }
  return { id, name, type, base64 };
}

export function parseStudyBackup(text) {
  const backup = typeof text === "string" ? JSON.parse(text) : text;
  if (backup?.app !== appName || ![1, 2, 3].includes(backup.version) ||
      !backup.entries || typeof backup.entries !== "object" || Array.isArray(backup.entries)) {
    throw new Error("Invalid backup format.");
  }
  const entries = Object.entries(backup.entries);
  if (!entries.every(([key, value]) => key.startsWith(storagePrefix) &&
      key.length > storagePrefix.length && typeof value === "string")) {
    throw new Error("Invalid browser data entry.");
  }
  if (backup.version >= 2 && !Array.isArray(backup.pdfs)) throw new Error("Invalid backup PDF list.");
  if (backup.version === 3 && !Array.isArray(backup.wallpapers)) throw new Error("Invalid wallpaper list.");
  const pdfs = backup.version === 1 ? [] : backup.pdfs.map(validateBackupPdf);
  const wallpapers = backup.version === 3 ? backup.wallpapers.map(validateWallpaper) : [];
  for (const files of [pdfs, wallpapers]) {
    if (new Set(files.map(({ id }) => id)).size !== files.length) throw new Error("Duplicate file IDs in backup.");
  }
  return { entries, pdfs, wallpapers };
}

function planEntry([key, incoming]) {
  const current = localStorage.getItem(key);
  if (current === null) return { value: incoming, merged: false };
  if (key.startsWith("pandora-ii.schedule.")) { try { const existing = JSON.parse(current); const candidates = JSON.parse(incoming); if (!Array.isArray(existing) || !Array.isArray(candidates)) return null; const signature = event => JSON.stringify(Object.entries(event).sort(([a],[b]) => a.localeCompare(b))); const seen = new Set(existing.map(signature)); const missing = candidates.filter(event => { const sig = signature(event); if (seen.has(sig)) return false; seen.add(sig); return true; }); return missing.length ? { value: JSON.stringify([...existing,...missing]), merged: true } : null; } catch { return null; } } const identity = mergeKeys.get(key);
  if (!identity) return null;
  try {
    const existing = JSON.parse(current);
    const candidates = JSON.parse(incoming);
    if (!Array.isArray(existing) || !Array.isArray(candidates)) return null;
    const seen = new Set(existing.map(item => item?.[identity]));
    const missing = candidates.filter(item => {
      const id = item?.[identity];
      if (typeof id !== "string" || !id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    return missing.length ? { value: JSON.stringify([...existing, ...missing]), merged: true } : null;
  } catch {
    return null;
  }
}

export async function planStudyRestore(backup) {
  const selected = backup.entries.map(entry => ({ entry, action: planEntry(entry) })).filter(row => row.action);
  const pdfIds = new Set(backup.pdfs.length ? await listStoredPdfIds() : []);
  const wallpaperIds = new Set(backup.wallpapers.length ? (await listWallpapers()).map(({ id }) => id) : []);
  const pdfs = backup.pdfs.filter(({ id }) => !pdfIds.has(id));
  const wallpapers = backup.wallpapers.filter(({ id }) => !wallpaperIds.has(id));
  return {
    entries: selected.map(row => row.entry),
    mergedEntries: selected.filter(row => row.action.merged).length,
    pdfs, wallpapers,
    skippedEntries: backup.entries.length - selected.length,
    skippedPdfs: backup.pdfs.length - pdfs.length,
    skippedWallpapers: backup.wallpapers.length - wallpapers.length,
  };
}

export async function restoreStudyBackup(plan, progress) {
  for (const entry of plan.entries) {
    const action = planEntry(entry);
    if (!action) { progress.skippedEntries += 1; continue; }
    localStorage.setItem(entry[0], action.value);
    progress.restoredEntries += 1;
  }
  for (const pdf of plan.pdfs) {
    try {
      await storePdf(decodeBackupPdf(pdf));
      progress.restoredPdfs += 1;
    } catch (error) {
      if (error.name !== "ConstraintError") throw error;
      progress.skippedPdfs += 1;
    }
  }
  for (const wallpaper of plan.wallpapers) {
    try {
      const { file } = decodeBackupPdf(wallpaper);
      await restoreWallpaper({ id: wallpaper.id, name: wallpaper.name, image: file.slice(0, file.size, wallpaper.type) });
      progress.restoredWallpapers += 1;
    } catch (error) {
      if (error.name !== "ConstraintError") throw error;
      progress.skippedWallpapers += 1;
    }
  }
}

export async function planReplacementRestore(backup, replaceFiles = false) { const merged = await planStudyRestore(backup); return { ...merged, entries: backup.entries, mergedEntries: 0, skippedEntries: 0, replaceEntries: true, replaceFiles, pdfs: replaceFiles ? backup.pdfs : merged.pdfs, wallpapers: replaceFiles ? backup.wallpapers : merged.wallpapers, skippedPdfs: replaceFiles ? 0 : merged.skippedPdfs, skippedWallpapers: replaceFiles ? 0 : merged.skippedWallpapers }; }
export async function restoreReplacementBackup(plan, progress) { const { replaceStoredPdf, deleteStoredPdf } = await import("./pdf-storage.js"); const { saveWallpaper, deleteStoredWallpaper } = await import("./wallpaper-storage.js"); if (plan.replaceFiles) { const keepPdfs = new Set(plan.pdfs.map(p => p.id)); const keepWalls = new Set(plan.wallpapers.map(w => w.id)); for (const pdf of plan.pdfs) { await replaceStoredPdf(decodeBackupPdf(pdf)); progress.restoredPdfs++; } for (const wallpaper of plan.wallpapers) { const {file} = decodeBackupPdf(wallpaper); await saveWallpaper({id:wallpaper.id,name:wallpaper.name,image:file.slice(0,file.size,wallpaper.type)}); progress.restoredWallpapers++; } for (const id of await listStoredPdfIds()) if (!keepPdfs.has(id)) await deleteStoredPdf(id); for (const {id} of await listWallpapers()) if (!keepWalls.has(id)) await deleteStoredWallpaper(id); } else { await restoreStudyBackup({...plan,entries:[]},progress); } const previous = Object.entries(localStorage).filter(([key]) => key.startsWith(storagePrefix)); try { for (const [key] of previous) localStorage.removeItem(key); for (const [key,value] of plan.entries) { localStorage.setItem(key,value); progress.restoredEntries++; } } catch(error) { for (const key of Object.keys(localStorage)) if (key.startsWith(storagePrefix)) localStorage.removeItem(key); for (const [key,value] of previous) localStorage.setItem(key,value); progress.restoredEntries=0; throw error; } }


