import { loadCourseCatalog } from "../../services/course-catalog.js";
import { createTaskIcon } from "../courses/course-icon.js";
import { parseScheduleDate } from "../../services/schedule-events.js";

const dateFormat = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium" });

export function taskStatus(task) {
  if (task.completed) return "completed";
  return task.status === "in-progress" ? "in-progress" : "open";
}

export function taskStatusLabel(task) {
  const labels = {
    open: "Open",
    "in-progress": "In progress",
    completed: "Completed",
  };

  return labels[taskStatus(task)];
}

export function openTaskDetails(screen, task, { onEdit, onComplete, onClose }) {
  const dialog = document.createElement("dialog");
  dialog.className = "task-editor task-details-dialog";
  dialog.setAttribute("aria-labelledby", "task-details-title");

  dialog.innerHTML = `
    <div class="task-detail-header"><span>Task details</span><button type="button" data-close autofocus aria-label="Close">&#215;</button></div><div class="task-detail-identity"><span data-task-icon></span><div><h2 id="task-details-title"></h2><p data-course></p></div><span data-status></span></div>

    <div class="task-detail-fields"><div class="task-detail-deadline"><small>Deadline</small><strong data-deadline></strong><span data-deadline-time></span></div><div class="task-detail-reward"><small>Quest reward</small><strong data-reward></strong><span>Upon completion</span></div></div>

    <div class="task-editor-actions">
      
      <button type="button" data-edit aria-haspopup="dialog">Edit task</button>
      <button type="button" class="task-primary" data-complete
        aria-haspopup="dialog">Mark complete</button>
    </div>
  `;

  dialog.querySelector("h2").textContent = task.title; dialog.querySelector("[data-task-icon]").append(createTaskIcon(task)); dialog.querySelector("[data-status]").dataset.state = taskStatus(task); dialog.querySelector("[data-reward]").textContent = "+" + (task.expReward ?? 20) + " EXP"; dialog.querySelector("[data-deadline-time]").textContent = task.deadlineTime ? new Date("2000-01-01T"+task.deadlineTime).toLocaleTimeString("en-PH",{hour:"numeric",minute:"2-digit"}) : "";
  dialog.querySelector("[data-status]").textContent = taskStatusLabel(task);
  dialog.querySelector("[data-course]").textContent = task.courseCode || "No course"; if(task.courseCode)loadCourseCatalog().then(courses=>{const course=courses.find(c=>c.code===task.courseCode);if(course&&dialog.isConnected)dialog.querySelector("[data-course]").textContent=task.courseCode+" - "+course.name;}).catch(()=>{});

  const deadline = parseScheduleDate(task.deadline);
  dialog.querySelector("[data-deadline]").textContent = deadline
    ? dateFormat.format(deadline)
    : "No deadline";

  if (typeof task.description === "string" && task.description.trim()) {
    const description = document.createElement("section");
    const heading = document.createElement("h3");
    heading.textContent = "Description";
    const copy = document.createElement("p");
    copy.textContent = task.description;
    Object.assign(copy.style, { whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: "4px 0 12px" });
    description.append(heading, copy);
    dialog.querySelector(".task-detail-fields").after(description);
  }

  let nextAction = onClose;

  function closeWith(action) {
    nextAction = action;
    dialog.close();
  }

  dialog.querySelector("[data-close]").addEventListener("click", () => {
    dialog.close();
  });

  dialog.querySelector("[data-edit]").addEventListener("click", () => {
    closeWith(onEdit);
  });

  const complete = dialog.querySelector("[data-complete]");
  complete.hidden = taskStatus(task) === "completed";
  complete.addEventListener("click", () => closeWith(onComplete));

  dialog.addEventListener("close", () => {
    dialog.remove();
    if (screen.isConnected) nextAction();
  }, { once: true });

  screen.append(dialog);
  dialog.showModal();
}



