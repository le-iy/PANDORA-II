import { themeAsset } from "../../services/theme-packs.js";
import { createTaskIcon } from "./course-icon.js";
import { normalizeCourseCode } from "../../services/course-catalog.js";
import { loadQuizzes, loadQuizHistory, quizRewardKey } from "../../services/quiz-catalog.js";
import {
  loadResourceCatalog,
  resolveResourceUrl,
  resourceTypeLabel,
} from "../../services/resource-catalog.js";
import { taskStatusLabel } from "../tasks/task-details.js";
import { createResourceIcon } from "../repositories/resource-icon.js";

function readTasks() {
  const tasks = JSON.parse(localStorage.getItem("pandora-ii.tasks") ?? "[]");

  if (!Array.isArray(tasks)) throw new Error("Invalid saved tasks.");

  return tasks;
}

function describeTask(task) {
  return {
    icon: createTaskIcon(task),
    title: task.title,
    detail: taskStatusLabel(task),
    href: task.id == null ? "#/tasks" : `#/tasks/${encodeURIComponent(task.id)}`,
  };
}

function describeQuiz(quiz) {
  const count = quiz.questions.length; const icon = document.createElement("span"); icon.className = "resource-file-icon"; const image = document.createElement("img"); image.src = themeAsset("icons/navigation/quizzes-tab.svg"); image.width = image.height = 24; image.alt = ""; icon.append(image);

  return {
    icon, title: quiz.title,
    detail: `${count} ${count === 1 ? "question" : "questions"}`,
    href: quiz.id == null ? null : `#/quizzes/${encodeURIComponent(quiz.id)}`,
  };
}

function describeResource(resource) {
  return {
    title: resource.title,
    detail: resourceTypeLabel(resource),
    href: resource.type === "pdf" || resource.type === "link" ? resolveResourceUrl(resource.url)?.href : `#/repositories/${encodeURIComponent(resource.source+":"+resource.id)}`,
    newTab: resource.type === "pdf" || resource.type === "link",
    icon: createResourceIcon(resource),
  };
}

export const workspaceSections = [
  {
    id: "tasks",
    label: "Tasks",
    route: "#/tasks",
    load: readTasks,
    describe: describeTask,
    empty: "No tasks linked to this course.",
  },
  {
    id: "quizzes",
    label: "Quizzes",
    route: "#/quizzes",
    load: loadQuizzes,
    describe: describeQuiz,
    empty: "No quizzes linked to this course.",
  },
  {
    id: "resources",
    label: "Resources",
    route: "#/repositories",
    load: loadResourceCatalog,
    describe: describeResource,
    empty: "No resources linked to this course.",
  },
];

export async function loadWorkspaceRows(section, code) {
  const items = await section.load();

  return items
    .filter((item) =>
      typeof item?.title === "string" &&
      normalizeCourseCode(item.courseCode) === code,
    )
    .map((item) => ({
      ...section.describe(item), completed: section.id === "tasks" ? Boolean(item.completed) : section.id === "quizzes" ? loadQuizHistory().some(attempt => attempt.quizId != null && item.id != null ? attempt.quizId === item.id : (attempt.rewardKey ?? quizRewardKey(attempt)) === quizRewardKey(item)) : false,
      folderKey: JSON.stringify([section.id, item.source ?? "", item.id ?? [item.title, item.url ?? ""]]),
    }));
}

