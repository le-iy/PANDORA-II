import { loadCourseCatalog } from "../../services/course-catalog.js";
import { readTasks, writeTasks } from "../../services/task-store.js";

export async function openBulkTaskDialog(trigger, options = {}) {
  const courses = await loadCourseCatalog().catch(() => []);
  const dialog = document.createElement("dialog");

  dialog.className = "task-editor bulk-task-dialog";
  dialog.setAttribute("aria-label", "Bulk add tasks");

  dialog.innerHTML = `
    <header class="bulk-task-header">
      <div>
        <h2>Bulk add tasks</h2>
        <p>Create multiple study quests at once.</p>
      </div>
      <button type="button" data-close aria-label="Close">×</button>
    </header>

    <form class="tasks-form">
      <section class="bulk-task-defaults">
        <strong>Default assignment</strong>
        <div class="bulk-task-grid">
          <label>Course
            <select data-course></select>
          </label>
          <label>Destination folder
            <select data-folder></select>
          </label>
        </div>
        <label>Default EXP reward
          <input type="number" data-exp min="0" step="1" value="20">
        </label>
        <small>Defaults apply to newly added rows.</small>
      </section>

      <details class="bulk-task-paste">
        <summary>Paste multiple tasks</summary>
        <textarea data-paste rows="4"
          placeholder="Enter one task title per line"></textarea>
        <button type="button" data-import>Import titles</button>
      </details>

      <div class="bulk-task-list-heading">
        <strong>Tasks</strong>
        <span data-count></span>
      </div>

      <div data-rows class="bulk-task-rows"></div>

      <button type="button" data-add-row>
        + Add another task
      </button>

      <section class="bulk-task-total">
        <small>Total potential reward</small>
        <strong data-total>0 EXP</strong>
      </section>

      <section data-preview class="bulk-task-preview" hidden></section>
      <p data-feedback role="status"></p>

      <footer class="bulk-task-actions">
        <button type="button" data-cancel>Cancel</button>
        <button type="button" data-review>Preview</button>
        <button type="submit" data-save disabled>Save all</button>
      </footer>
    </form>
  `;

  const find = selector => dialog.querySelector(selector);
  const form = find("form");
  const rows = find("[data-rows]");
  const course = find("[data-course]");
  const folder = find("[data-folder]");
  const defaultExp = find("[data-exp]");
  const feedback = find("[data-feedback]");
  const preview = find("[data-preview]");
  const save = find("[data-save]");

  let reviewed = null;

  function courseOptions(select, value = "") {
    select.replaceChildren(new Option("No course", ""));

    for (const item of courses) {
      select.add(new Option(
        `${item.code} - ${item.name}`,
        item.code
      ));
    }

    if (value && ![...select.options].some(o => o.value === value)) {
      select.add(new Option(value, value));
    }

    select.value = value;
  }

  function folderState(code) {
    const key = "pandora-ii.course-folders." + encodeURIComponent(code);
    const state = JSON.parse(localStorage.getItem(key) ?? "{}");

    return {
      key,
      state,
      folders: state.folders ?? []
    };
  }

  function folderOptions(select, code, value = "") {
    select.replaceChildren(new Option("Unfiled items", ""));
    select.disabled = !code;

    if (!code) return;

    const { folders } = folderState(code);

    function path(id, seen = new Set()) {
      if (!id || seen.has(id)) return "";
      seen.add(id);

      const item = folders.find(f => f.id === id);
      if (!item) return "";

      return [
        path(item.parentId, seen),
        item.name
      ].filter(Boolean).join(" / ");
    }

    for (const item of folders) {
      select.add(new Option(path(item.id), item.id));
    }

    select.value = value;

    if (select.selectedIndex < 0) {
      select.value = "";
    }
  }

  courseOptions(course, options.courseCode ?? "");
  folderOptions(folder, course.value, options.destination ?? "");
  course.disabled = Boolean(options.courseCode);

  course.addEventListener("change", () => {
    folderOptions(folder, course.value);
  });

  function invalidate() {
    reviewed = null;
    preview.hidden = true;
    save.disabled = true;
    feedback.textContent = "";

    const cards = [...rows.children];

    find("[data-count]").textContent =
      `${cards.length} ${cards.length === 1 ? "task" : "tasks"}`;

    let total = 0;

    cards.forEach((card, index) => {
      card.querySelector("[data-number]").textContent =
        `Task ${String(index + 1).padStart(2, "0")}`;

      if (card.querySelector("[data-title]").value.trim()) {
        total += Number(card.querySelector("[data-reward]").value) || 0;
      }
    });

    find("[data-total]").textContent =
      total.toLocaleString() + " EXP";
  }

  function addRow(title = "") {
    const row = document.createElement("section");
    row.className = "bulk-task-row";

    row.innerHTML = `
      <header>
        <strong data-number></strong>
        <button type="button" data-remove aria-label="Remove task">×</button>
      </header>

      <label>Task title
        <input data-title maxlength="120" required>
      </label>

      <div class="bulk-task-grid bulk-task-three">
        <label>Deadline
          <input type="date" data-date>
        </label>
        <label>Time
          <input type="time" data-time disabled>
        </label>
        <label>EXP
          <input type="number" data-reward
            min="0" step="1" required>
        </label>
      </div>

      <details>
        <summary>Additional options</summary>
        <label>Description
          <textarea data-description rows="2" maxlength="1000"></textarea>
        </label>
        <div class="bulk-task-grid">
          <label>Course
            <select data-row-course></select>
          </label>
          <label>Folder
            <select data-row-folder></select>
          </label>
        </div>
      </details>
    `;

    const get = selector => row.querySelector(selector);

    get("[data-title]").value = title;
    get("[data-reward]").value = defaultExp.value || "20";

    const rowCourse = get("[data-row-course]");
    const rowFolder = get("[data-row-folder]");

    courseOptions(rowCourse, course.value);
    folderOptions(rowFolder, course.value, folder.value);

    rowCourse.disabled = Boolean(options.courseCode);

    rowCourse.addEventListener("change", () => {
      folderOptions(rowFolder, rowCourse.value);
      invalidate();
    });

    get("[data-date]").addEventListener("input", () => {
      const time = get("[data-time]");
      time.disabled = !get("[data-date]").value;

      if (time.disabled) time.value = "";
    });

    get("[data-remove]").addEventListener("click", () => {
      row.remove();

      if (!rows.children.length) addRow();

      invalidate();
    });

    rows.append(row);
    invalidate();
  }

  function collect() {
    if (!form.reportValidity()) {
      throw new Error("Check the required task fields.");
    }

    return [...rows.children].map((row, index) => {
      const get = selector => row.querySelector(selector);

      const title = get("[data-title]").value.trim();
      const expReward = get("[data-reward]").valueAsNumber;

      if (!title) {
        throw new Error(`Task ${index + 1} needs a title.`);
      }

      if (!Number.isSafeInteger(expReward) || expReward < 0) {
        throw new Error(`Invalid EXP reward in Task ${index + 1}.`);
      }

      return {
        title,
        description: get("[data-description]").value.trim(),
        deadline: get("[data-date]").value,
        deadlineTime: get("[data-date]").value
          ? get("[data-time]").value : "",
        courseCode: get("[data-row-course]").value,
        expReward,
        folderId: get("[data-row-folder]").value
      };
    });
  }

  function duplicateKey(task) {
    return JSON.stringify([
      task.title.trim().toLowerCase(),
      task.courseCode || "",
      task.deadline || "",
      task.deadlineTime || ""
    ]);
  }

  find("[data-add-row]").addEventListener("click", () => {
    addRow();
    rows.lastElementChild.querySelector("[data-title]").focus();
  });

  find("[data-import]").addEventListener("click", () => {
    const paste = find("[data-paste]");

    const titles = paste.value
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean);

    if (!titles.length) return;

    if (titles.some(title => title.length > 120)) {
      feedback.textContent = "Task titles must be 120 characters or fewer.";
      return;
    }

    for (const row of [...rows.children]) {
      if (!row.querySelector("[data-title]").value.trim()) {
        row.remove();
      }
    }

    titles.forEach(title => addRow(title));
    paste.value = "";
  });

  form.addEventListener("input", invalidate);
  form.addEventListener("change", invalidate);

  find("[data-review]").addEventListener("click", () => {
    try {
      reviewed = collect();

      const existing = new Set(
        readTasks()
          .filter(t => typeof t.title === "string")
          .map(duplicateKey)
      );

      preview.replaceChildren();

      const heading = document.createElement("h3");
      heading.textContent = `Preview - ${reviewed.length} tasks`;
      preview.append(heading);

      let duplicates = 0;

      for (const task of reviewed) {
        const item = document.createElement("div");
        const title = document.createElement("strong");
        const detail = document.createElement("small");

        title.textContent = task.title;
        detail.textContent = [
          task.courseCode || "No course",
          task.deadline || "No deadline",
          task.deadlineTime,
          `${task.expReward} EXP`
        ].filter(Boolean).join(" | ");

        const key = duplicateKey(task);

        if (existing.has(key)) {
          duplicates++;
          const warning = document.createElement("small");
          warning.className = "bulk-task-warning";
          warning.textContent = "Possible duplicate";
          item.append(title, detail, warning);
        } else {
          item.append(title, detail);
        }

        existing.add(key);
        preview.append(item);
      }

      preview.hidden = false;

      feedback.textContent = duplicates
        ? `${duplicates} possible duplicate(s). Review before saving.`
        : "Ready to save. All tasks will start as Open.";

      save.disabled = false;
      save.textContent = `Save all (${reviewed.length})`;
      preview.scrollIntoView({ block: "nearest" });

    } catch (error) {
      feedback.textContent = error.message;
      save.disabled = true;
    }
  });

  form.addEventListener("submit", event => {
    event.preventDefault();

    if (!reviewed || save.disabled) return;

    save.disabled = true;

    const folderUpdates = new Map();
    const previousValues = new Map();

    try {
      const entries = reviewed.map(({ folderId, ...details }) => {
        const task = {
          id: crypto.randomUUID(),
          ...details,
          status: "open",
          completed: false
        };

        if (folderId && task.courseCode) {
          const { key, state, folders } = folderState(task.courseCode);

          if (!folders.some(f => f.id === folderId)) {
            throw new Error("A selected folder no longer exists.");
          }

          if (!folderUpdates.has(key)) {
            folderUpdates.set(key, {
              ...state,
              assignments: { ...state.assignments }
            });
          }

          folderUpdates.get(key).assignments[
            JSON.stringify(["tasks", "", task.id])
          ] = folderId;
        }

        return task;
      });

      const latest = readTasks();

      for (const [key, state] of folderUpdates) {
        previousValues.set(key, localStorage.getItem(key));
        localStorage.setItem(key, JSON.stringify(state));
      }

      writeTasks([...latest, ...entries]);

    } catch (error) {
      for (const [key, value] of previousValues) {
        try {
          if (value === null) localStorage.removeItem(key);
          else localStorage.setItem(key, value);
        } catch (rollbackError) {
          console.error(rollbackError);
        }
      }

      feedback.textContent = error.message || "Could not save tasks.";
      save.disabled = false;
      return;
    }

    const count = reviewed.length;
    dialog.close();

    try {
      options.onSaved?.(count);
    } catch (error) {
      console.error("Tasks saved, but refresh failed.", error);
      location.reload();
    }
  });

  find("[data-close]").addEventListener("click", () => dialog.close());
  find("[data-cancel]").addEventListener("click", () => dialog.close());

  dialog.addEventListener("close", () => {
    dialog.remove();
    if (trigger?.isConnected) trigger.focus();
  }, { once: true });

  addRow();

  const bulkFooter = document.createElement("div"); bulkFooter.className = "bulk-task-footer"; bulkFooter.append(find(".bulk-task-total"),find(".bulk-task-actions")); dialog.append(bulkFooter); find("[data-save]").setAttribute("form","bulk-task-form"); form.id="bulk-task-form"; document.body.append(dialog);
  dialog.showModal();
}
