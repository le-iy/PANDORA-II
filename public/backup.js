import { planReplacementRestore, restoreReplacementBackup } from "./services/study-backup.js";
import { buildBackupParts, readLargeBackup } from "./services/large-backup.js";
import { applySavedSettings } from "./features/settings/settings.js";
import { saveExportFile, wireStudyReport } from "./components/study-report-export.js";
import {
  createStudyBackup,
  parseStudyBackup,
  planStudyRestore,
  restoreStudyBackup,
} from "./services/study-backup.js";

applySavedSettings();
wireStudyReport(document.querySelector("[data-study-report]"));

const exportButton = document.querySelector("#export-backup");
const includePdfs = document.querySelector("#include-pdfs");
const restoreForm = document.querySelector("#restore-form");
const backupFile = document.querySelector("#backup-file");
const reviewButton = document.querySelector("#review-backup");
const dialog = document.querySelector("#restore-dialog");
const cancel = document.querySelector("#cancel-restore");
const confirm = document.querySelector("#confirm-restore");
const summary = document.querySelector("#restore-summary");
const status = document.querySelector("#backup-status");
const restoreStatus = document.querySelector("#restore-status");

let pendingPlan = null;
let restoring = false;

function amount(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

exportButton.addEventListener("click", async () => {
  exportButton.disabled = true;
  includePdfs.disabled = true;
  status.textContent = "Preparing backup…";

  try {
    const backup = await createStudyBackup(includePdfs.checked);
    const entryCount = Object.keys(backup.entries).length;

    if (!entryCount && !backup.pdfs.length && !backup.wallpapers.length) {
      status.textContent = "No saved data to export yet.";
      return;
    }

    const timestamp = backup.exportedAt.replaceAll(":", "-");

    saveExportFile(
      buildBackupParts(backup),
      `pandora-ii-backup-${timestamp}.jsonl`,
      "application/x-ndjson",
    );

    status.textContent =
      `Backup prepared with ${amount(entryCount, "entry", "entries")} ` +
      `${amount(backup.pdfs.length, "PDF")}, and ${amount(backup.wallpapers.length, "wallpaper")}.`;
  } catch (error) {
    console.error("Could not export backup.", error);
    status.textContent = includePdfs.checked
      ? "Couldn’t export the backup. Clear Include uploaded PDFs to export browser data only."
      : "Couldn’t export the backup. Try again.";
  } finally {
    exportButton.disabled = false;
    includePdfs.disabled = false;
  }
});

restoreForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const file = backupFile.files[0];
  if (!file) return;

  pendingPlan = null;
  backupFile.disabled = true;
  reviewButton.disabled = true;
  status.textContent = "Reading backup…";

  try {
    const backup = parseStudyBackup(file.name.toLowerCase().endsWith(".jsonl") ? await readLargeBackup(file) : await file.text());
    const replacing = document.querySelector("#restore-mode").value === "replace"; pendingPlan = replacing ? await planReplacementRestore(backup, document.querySelector("#replace-files").checked) : await planStudyRestore(backup);

    summary.textContent =
      `Restore ${amount(pendingPlan.entries.length, "entry", "entries")} ` +
      `${amount(pendingPlan.pdfs.length, "PDF")}, and ${amount(pendingPlan.wallpapers.length, "wallpaper")}. ` +
      `${amount(pendingPlan.mergedEntries, "saved list")} will receive missing items. ` +
      `${amount(pendingPlan.skippedEntries, "entry", "entries")} and ` +
      `${amount(pendingPlan.skippedPdfs, "PDF")} already exist in this browser. ` +
      `${amount(pendingPlan.skippedWallpapers, "existing wallpaper")} will be skipped. ` +
      "Restore needs enough available browser storage.";

    if (replacing) summary.textContent = "Replace saved study data with " + pendingPlan.entries.length + " backup entries. Existing settings and study records not present in this backup will be removed. " + (pendingPlan.replaceFiles ? "Uploaded files and wallpapers not present in the backup will also be deleted." : "Existing uploaded files and wallpapers will be retained; missing files will be added."); confirm.textContent = replacing ? "Replace with backup" : "Restore missing items"; confirm.hidden = !replacing && pendingPlan.entries.length + pendingPlan.pdfs.length + pendingPlan.wallpapers.length === 0;
    cancel.textContent = confirm.hidden ? "Close" : "Cancel";
    restoreStatus.textContent = "";
    status.textContent = "";
    dialog.showModal();
  } catch (error) {
    console.error("Could not review backup.", error);
    status.textContent = "Couldn’t review this PANDORA II backup.";
  } finally {
    backupFile.disabled = false;
    reviewButton.disabled = false;
  }
});

confirm.addEventListener("click", async () => {
  if (!pendingPlan || restoring) return;

  restoring = true;
  cancel.disabled = true;
  confirm.disabled = true;
  restoreStatus.textContent = "Restoring backup…";

  const progress = {
    restoredEntries: 0,
    restoredPdfs: 0,
    restoredWallpapers: 0,
    skippedWallpapers: pendingPlan.skippedWallpapers,
    skippedEntries: pendingPlan.skippedEntries,
    skippedPdfs: pendingPlan.skippedPdfs,
  };

  try {
    if (pendingPlan.replaceEntries) { await restoreReplacementBackup(pendingPlan, progress); } else { await restoreStudyBackup(pendingPlan, progress); }
    applySavedSettings();
    restoreForm.reset();
    dialog.close();

    status.textContent =
      `Restored ${amount(progress.restoredEntries, "entry", "entries")} and ` +
      `${amount(progress.restoredPdfs, "PDF")}, and ${amount(progress.restoredWallpapers, "wallpaper")}. ` +
      `Skipped ${amount(progress.skippedEntries, "existing entry", "existing entries")} ` +
      `${amount(progress.skippedPdfs, "existing PDF")}, and ${amount(progress.skippedWallpapers, "existing wallpaper")}.`;
  } catch (error) {
    console.error("Could not finish restore.", error);
    applySavedSettings();

    restoreStatus.textContent =
      `Restore stopped after ${amount(progress.restoredEntries, "entry", "entries")} ` +
      `${amount(progress.restoredPdfs, "PDF")}, and ${amount(progress.restoredWallpapers, "wallpaper")}. ` +
      (error.name === "QuotaExceededError" ? "Browser storage is full. Free up space and retry. " : "") +
      "Review the same backup again before retrying. Already restored items will be skipped.";
  } finally {
    restoring = false;
    cancel.disabled = false;
    confirm.disabled = false;
  }
});

dialog.addEventListener("cancel", (event) => {
  if (restoring) event.preventDefault();
});

dialog.addEventListener("close", () => {
  pendingPlan = null;
  reviewButton.focus();
});

const restoreMode = document.querySelector("#restore-mode"); const replaceFiles = document.querySelector("#replace-files"); const syncRestoreMode = () => { document.querySelector("#replace-files-label").hidden = restoreMode.value !== "replace"; if (restoreMode.value !== "replace") replaceFiles.checked = false; }; restoreMode.addEventListener("change",syncRestoreMode); restoreForm.addEventListener("reset",()=>queueMicrotask(syncRestoreMode)); syncRestoreMode(); confirm.addEventListener("click",event=>{if(pendingPlan?.replaceEntries && !restoring && window.prompt("This overwrites existing study data. Keep a verified recovery backup. Type RESTORE to continue.")!=="RESTORE"){event.preventDefault();event.stopImmediatePropagation();}},true);

if (new URLSearchParams(location.search).get("embedded") === "1") document.documentElement.classList.add("backup-embedded");
if(new URLSearchParams(location.search).get("embedded")==="1"){const page=document.querySelector(".backup-page");if(page){const resize=()=>window.parent.postMessage({type:"pandora-backup-height",height:Math.ceil(page.getBoundingClientRect().height)+8},"*");new ResizeObserver(resize).observe(page);window.addEventListener("load",resize);resize();}}
