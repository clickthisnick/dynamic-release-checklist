/*
 * Checklist behavior shared by the browser page and the Node tests.
 * Task text is rendered as text, never interpreted as HTML.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (typeof document !== "undefined") {
    const start = function () {
      api.boot(document);
    };
    if (document.getElementById("checklist-data")) {
      start();
    } else if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", start);
    } else {
      start();
    }
  }
  root.ChecklistApp = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function asArray(value) {
    return Array.isArray(value) ? value : [];
  }

  function answerIsYes(answers, questionId) {
    if (!answers || typeof answers !== "object") {
      return false;
    }
    if (Object.prototype.hasOwnProperty.call(answers, questionId)) {
      return answers[questionId] === true;
    }
    const key = String(questionId);
    if (Object.prototype.hasOwnProperty.call(answers, key)) {
      return answers[key] === true;
    }
    return false;
  }

  function taskApplies(task, answers) {
    if (!task || typeof task !== "object") {
      return false;
    }
    const required = asArray(task.questionsRequiredYes);
    const anyYes = asArray(task.questionsAnyYes);
    if (required.length === 0 && anyYes.length === 0) {
      return true;
    }
    for (let i = 0; i < anyYes.length; i += 1) {
      if (answerIsYes(answers, anyYes[i])) {
        return true;
      }
    }
    if (required.length === 0) {
      return false;
    }
    for (let i = 0; i < required.length; i += 1) {
      if (!answerIsYes(answers, required[i])) {
        return false;
      }
    }
    return true;
  }

  function applicableTasks(tasks, answers) {
    const items = [];
    asArray(tasks).forEach(function (task, index) {
      if (taskApplies(task, answers)) {
        items.push({ task: task, index: index });
      }
    });
    return items;
  }

  function defaultAnswers(questions) {
    const answers = {};
    asArray(questions).forEach(function (question) {
      if (!question || question.id === undefined || question.id === null) {
        return;
      }
      answers[question.id] = question.default === true;
    });
    return answers;
  }

  function maybeDecode(raw) {
    if (typeof raw !== "string") {
      return raw;
    }
    if (raw.indexOf("%") === -1 && raw.indexOf("+") === -1) {
      return raw;
    }
    try {
      return decodeURIComponent(raw.replace(/\+/g, " "));
    } catch (err) {
      return raw;
    }
  }

  function parseAnswersParam(raw) {
    if (raw === null || raw === undefined || raw === "") {
      return null;
    }
    let parsed;
    try {
      parsed = JSON.parse(maybeDecode(String(raw)));
    } catch (err) {
      return { error: "Could not read saved answers. Showing default answers." };
    }
    if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") {
      return { error: "Saved answers were not a JSON object. Showing default answers." };
    }
    return { value: parsed };
  }

  function parseDoneParam(raw) {
    if (raw === null || raw === undefined || raw === "") {
      return {};
    }
    let parsed;
    try {
      parsed = JSON.parse(maybeDecode(String(raw)));
    } catch (err) {
      return { error: "Could not read saved completed items." };
    }
    if (!Array.isArray(parsed)) {
      return { error: "Saved completed items were not a list." };
    }
    const done = {};
    parsed.forEach(function (value) {
      if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
        done[value] = true;
      }
    });
    return { value: done };
  }

  function resolveAnswers(questions, parsed) {
    const answers = defaultAnswers(questions);
    if (!parsed) {
      return answers;
    }
    asArray(questions).forEach(function (question) {
      if (!question || question.id === undefined || question.id === null) {
        return;
      }
      if (Object.prototype.hasOwnProperty.call(parsed, question.id)) {
        answers[question.id] = parsed[question.id] === true;
      } else if (Object.prototype.hasOwnProperty.call(parsed, String(question.id))) {
        answers[question.id] = parsed[String(question.id)] === true;
      }
    });
    return answers;
  }

  function finishSentence(value) {
    const text = String(value || "");
    if (!text || /[.!?]$/.test(text)) {
      return text;
    }
    return text + ".";
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function summaryText(tasks, answers) {
    const items = applicableTasks(tasks, answers);
    const total = asArray(tasks).length;
    const hidden = total - items.length;
    return (
      items.length +
      " of " +
      total +
      " tasks apply. " +
      hidden +
      " tasks are hidden because their conditions are not met."
    );
  }

  function formatApplicableText(title, questions, tasks, answers) {
    const items = applicableTasks(tasks, answers);
    const lines = [
      String(title || "Checklist"),
      "Follow only the applicable items below. Items that do not apply are omitted from this list.",
      "Do not turn off, unplug, or disable smoke alarms or carbon monoxide alarms.",
      "A phone alarm is a reminder on a phone, not a smoke or carbon monoxide alarm.",
      "",
      "Answers:",
    ];
    asArray(questions).forEach(function (question) {
      if (!question) {
        return;
      }
      const yes = answerIsYes(answers, question.id);
      lines.push("- " + (yes ? "Yes" : "No") + ". " + (question.text || ""));
    });
    lines.push("");
    lines.push(
      "Applicable items (" + items.length + " of " + asArray(tasks).length + "):"
    );
    if (!items.length) {
      lines.push("(none)");
    } else {
      items.forEach(function (item, position) {
        const section = taskGroupLabel(item.task);
        const role = item.task.role ? " Role: " + item.task.role + "." : "";
        lines.push(
          position + 1 + ". " + section + ". " + agentTaskLine(item.task) + role
        );
      });
    }
    return lines.join("\n") + "\n";
  }

  function agentTaskLine(task) {
    const sentence = finishSentence(task.task);
    if (!task.note) {
      return sentence;
    }
    return sentence + " " + finishSentence(task.note);
  }

  function roleNameOf(task) {
    if (task && task.role) {
      return String(task.role);
    }
    return "Unassigned";
  }

  function uniqueRoleNames(items) {
    const names = [];
    asArray(items).forEach(function (item) {
      const name = roleNameOf(item && item.task);
      if (names.indexOf(name) === -1) {
        names.push(name);
      }
    });
    return names;
  }

  function applicableRoleNames(tasks, answers) {
    return uniqueRoleNames(applicableTasks(tasks, answers));
  }

  function distinctRoleNames(tasks) {
    return uniqueRoleNames(
      asArray(tasks).map(function (task) {
        return { task: task };
      })
    );
  }

  function shouldShowRoleTab(tasks, answers) {
    return applicableRoleNames(tasks, answers).length > 1;
  }

  function textField(value) {
    if (value === undefined || value === null) {
      return "";
    }
    return String(value).trim();
  }

  function sectionOf(item) {
    if (!item || typeof item !== "object") {
      return "";
    }
    return textField(item.section);
  }

  function typeOf(task) {
    if (!task || typeof task !== "object") {
      return "";
    }
    return textField(task.type);
  }

  function taskGroupLabel(task) {
    const section = sectionOf(task);
    if (section) {
      return section;
    }
    const type = typeOf(task);
    if (type) {
      return type;
    }
    return "Tasks";
  }

  function groupByLabel(items, labelOf) {
    const groups = new Map();
    asArray(items).forEach(function (item) {
      const label = labelOf(item) || "";
      if (!groups.has(label)) {
        groups.set(label, []);
      }
      groups.get(label).push(item);
    });
    return groups;
  }

  function doneIdList(done) {
    return Object.keys(done || {})
      .filter(function (key) {
        return done[key];
      })
      .map(function (key) {
        return Number(key);
      })
      .filter(function (value) {
        return Number.isInteger(value) && value >= 0;
      })
      .sort(function (a, b) {
        return a - b;
      });
  }

  function doneCountText(tasks, answers, done) {
    const items = applicableTasks(tasks, answers);
    let complete = 0;
    items.forEach(function (item) {
      if (done && done[item.index]) {
        complete += 1;
      }
    });
    return complete + " of " + items.length + " done";
  }

  function renderQuestion(question, answers) {
    const id = String(question.id);
    const yes = answerIsYes(answers, question.id);
    const yesId = "question-" + id + "-yes";
    const noId = "question-" + id + "-no";
    const description = question.description
      ? '<p class="question-description">' + escapeHtml(question.description) + "</p>"
      : "";
    return (
      '<div class="question" role="group" aria-labelledby="question-' +
      escapeHtml(id) +
      '-text" data-testid="question-' +
      escapeHtml(id) +
      '"><p class="question-text" id="question-' +
      escapeHtml(id) +
      '-text">' +
      escapeHtml(question.text || "") +
      "</p>" +
      description +
      '<div class="answer-choices">' +
      '<input type="radio" autocomplete="off" name="question-' +
      escapeHtml(id) +
      '" id="' +
      escapeHtml(yesId) +
      '" data-testid="answer-' +
      escapeHtml(id) +
      '-yes" data-question-id="' +
      escapeHtml(id) +
      '" value="yes"' +
      (yes ? " checked" : "") +
      ">" +
      '<label for="' +
      escapeHtml(yesId) +
      '">Yes</label>' +
      '<input type="radio" autocomplete="off" name="question-' +
      escapeHtml(id) +
      '" id="' +
      escapeHtml(noId) +
      '" data-testid="answer-' +
      escapeHtml(id) +
      '-no" data-question-id="' +
      escapeHtml(id) +
      '" value="no"' +
      (yes ? "" : " checked") +
      ">" +
      '<label for="' +
      escapeHtml(noId) +
      '">No</label></div></div>'
    );
  }

  function renderQuestions(questions, answers) {
    const list = asArray(questions).filter(function (question) {
      return question && question.id !== undefined && question.id !== null;
    });
    if (!list.length) {
      return "<p>There are no questions. Every task applies.</p>";
    }
    const grouped = list.some(function (question) {
      return sectionOf(question);
    });
    if (!grouped) {
      return list
        .map(function (question) {
          return renderQuestion(question, answers);
        })
        .join("");
    }
    let html = "";
    groupByLabel(list, sectionOf).forEach(function (group, section) {
      html += '<section class="question-group">';
      if (section) {
        html += "<h3>" + escapeHtml(section) + "</h3>";
      }
      group.forEach(function (question) {
        html += renderQuestion(question, answers);
      });
      html += "</section>";
    });
    return html;
  }

  function renderTasks(tasks, answers, done, options) {
    const hideDone = !!(options && options.hideDone);
    const items = applicableTasks(tasks, answers);
    if (!items.length) {
      return '<p data-testid="no-tasks">No tasks apply to these answers.</p>';
    }
    const visible = hideDone
      ? items.filter(function (item) {
          return !(done && done[item.index]);
        })
      : items;
    if (!visible.length) {
      return '<p class="all-done" data-testid="all-done">All done.</p>';
    }
    const showRole = uniqueRoleNames(items).length > 1;
    const groups = groupByLabel(visible, function (item) {
      return taskGroupLabel(item.task);
    });
    function compareTaskOrder(a, b) {
      const aDone = done && done[a.index] ? 1 : 0;
      const bDone = done && done[b.index] ? 1 : 0;
      if (aDone !== bDone) {
        return aDone - bDone;
      }
      return a.index - b.index;
    }
    let html = "";
    groups.forEach(function (group, section) {
      html +=
        '<section class="task-group"><h3>' +
        escapeHtml(section) +
        '</h3><ul class="task-list">';
      group.slice().sort(compareTaskOrder).forEach(function (item) {
        const id = "task-" + item.index;
        const checked = done && done[item.index] ? " checked" : "";
        const role =
          showRole && item.task.role
            ? '<span class="task-role">' + escapeHtml(item.task.role) + "</span>"
            : "";
        const note = item.task.note
          ? '<span class="visually-hidden"> ' + escapeHtml(item.task.note) + "</span>"
          : "";
        const stateText = done && done[item.index] ? "Completed." : "";
        const title = item.task.note ? ' title="' + escapeHtml(item.task.note) + '"' : "";
        html +=
          '<li data-task-index="' +
          escapeHtml(item.index) +
          '"><input type="checkbox" id="' +
          id +
          '" data-testid="' +
          id +
          '" data-task-index="' +
          escapeHtml(item.index) +
          '" data-task-text="' +
          escapeHtml(item.task.task) +
          '"' +
          checked +
          '><label for="' +
          id +
          '"' +
          title +
          '><span class="task-text">' +
          escapeHtml(item.task.task) +
          "</span>" +
          note +
          role +
          '<span class="visually-hidden task-state">' +
          stateText +
          "</span></label></li>";
      });
      html += "</ul></section>";
    });
    return html;
  }

  function renderRoles(tasks, answers) {
    const items = applicableTasks(tasks, answers);
    if (!items.length) {
      return "<p>No applicable tasks to group by role.</p>";
    }
    const groups = new Map();
    items.forEach(function (item) {
      const role = item.task.role ? String(item.task.role) : "Unassigned";
      if (!groups.has(role)) {
        groups.set(role, []);
      }
      groups.get(role).push(item);
    });
    let html = "";
    groups.forEach(function (group, role) {
      const headingId = "role-" + slug(role);
      html +=
        '<section aria-labelledby="' +
        headingId +
        '"><h3 id="' +
        headingId +
        '">' +
        escapeHtml(role) +
        "</h3><ul>";
      group.forEach(function (item) {
        const label = sectionOf(item.task) || typeOf(item.task);
        const section = label ? escapeHtml(label) + ". " : "";
        html += "<li>" + section + escapeHtml(item.task.task) + "</li>";
      });
      html += "</ul></section>";
    });
    return html;
  }

  function slug(value) {
    const text = String(value)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    return text || "item";
  }

  function normalizePresets(presets) {
    const out = [];
    asArray(presets).forEach(function (preset) {
      if (!preset || typeof preset !== "object" || Array.isArray(preset)) {
        return;
      }
      const name = textField(preset.name);
      if (!name || !preset.answers || typeof preset.answers !== "object" || Array.isArray(preset.answers)) {
        return;
      }
      const idSource = textField(preset.id) || name;
      out.push({
        id: slug(idSource),
        name: name,
        answers: preset.answers,
      });
    });
    return out;
  }

  function renderPresets(presets) {
    return normalizePresets(presets)
      .map(function (preset) {
        return (
          '<button type="button" class="preset" data-preset-id="' +
          escapeHtml(preset.id) +
          '" data-testid="preset-' +
          escapeHtml(preset.id) +
          '">' +
          escapeHtml(preset.name) +
          "</button>"
        );
      })
      .join("");
  }

  function hideDoneStorageKey(pathname) {
    return "checklist-hide-done:" + String(pathname || "/");
  }

  function readHideDone(storage, key) {
    if (!storage) {
      return false;
    }
    try {
      return storage.getItem(key) === "1";
    } catch (err) {
      return false;
    }
  }

  function writeHideDone(storage, key, value) {
    if (!storage) {
      return;
    }
    try {
      storage.setItem(key, value ? "1" : "0");
    } catch (err) {
      // Private browsing can reject storage writes.
    }
  }

  function answersForUrl(questions, answers) {
    const out = {};
    asArray(questions).forEach(function (question) {
      if (!question || question.id === undefined || question.id === null) {
        return;
      }
      out[question.id] = answerIsYes(answers, question.id);
    });
    return out;
  }

  function progressStorageKey(pathname) {
    return "checklist-progress:" + String(pathname || "/");
  }

  function serializeProgress(questions, answers, done) {
    return JSON.stringify({
      answers: answersForUrl(questions, answers),
      done: doneIdList(done),
    });
  }

  function parseStoredProgress(raw) {
    if (raw === null || raw === undefined || raw === "") {
      return null;
    }
    let parsed;
    try {
      parsed = JSON.parse(String(raw));
    } catch (err) {
      return null;
    }
    if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") {
      return null;
    }
    const answersParsed = parseAnswersParam(JSON.stringify(parsed.answers || {}));
    const doneParsed = parseDoneParam(JSON.stringify(parsed.done || []));
    if (!answersParsed || answersParsed.error || !doneParsed || doneParsed.error) {
      return null;
    }
    return {
      answers: answersParsed.value,
      done: doneParsed.value,
    };
  }

  function paramPresent(params, name) {
    if (!params || typeof params.get !== "function") {
      return false;
    }
    const raw = params.get(name);
    return raw !== null && raw !== "";
  }

  function selectProgress(questions, params, stored) {
    const useUrl = paramPresent(params, "answers") || paramPresent(params, "done");
    const errors = [];
    let answerSource = null;
    let done = {};

    if (useUrl) {
      if (paramPresent(params, "answers")) {
        const parsedAnswers = parseAnswersParam(params.get("answers"));
        if (parsedAnswers && parsedAnswers.value) {
          answerSource = parsedAnswers.value;
        } else if (parsedAnswers && parsedAnswers.error) {
          errors.push(parsedAnswers.error);
        }
      }
      if (paramPresent(params, "done")) {
        const parsedDone = parseDoneParam(params.get("done"));
        if (parsedDone && parsedDone.value) {
          done = parsedDone.value;
        } else if (parsedDone && parsedDone.error) {
          errors.push(parsedDone.error);
        }
      }
    } else if (stored) {
      if (stored.answers && typeof stored.answers === "object") {
        answerSource = stored.answers;
      }
      if (stored.done && typeof stored.done === "object") {
        done = stored.done;
      }
    }

    return {
      answers: resolveAnswers(questions, answerSource),
      done: done,
      errors: errors,
    };
  }

  function boot(doc) {
    if (!doc || doc.body.dataset.checklistReady === "true") {
      return;
    }
    const dataEl = doc.getElementById("checklist-data");
    if (!dataEl) {
      return;
    }
    doc.body.dataset.checklistReady = "true";

    let data;
    try {
      data = JSON.parse(dataEl.textContent);
    } catch (err) {
      setStatus(doc, "Could not read the checklist data on this page.");
      return;
    }

    const questions = asArray(data.questions);
    const tasks = asArray(data.tasks);
    const title =
      data.title ||
      (doc.querySelector("h1") ? doc.querySelector("h1").textContent : "Checklist");
    const pageUrl = new URL(doc.location.href);
    const params = pageUrl.searchParams;
    const storageKey = progressStorageKey(pageUrl.pathname);
    let storage = null;
    try {
      storage = doc.defaultView.localStorage;
    } catch (err) {
      storage = null;
    }
    let stored = null;
    if (storage) {
      try {
        stored = parseStoredProgress(storage.getItem(storageKey));
      } catch (err) {
        stored = null;
      }
    }
    const selected = selectProgress(questions, params, stored);
    const hideDoneKey = hideDoneStorageKey(pageUrl.pathname);
    const state = {
      questions: questions,
      tasks: tasks,
      title: title,
      answers: selected.answers,
      done: selected.done,
      view: initialView(params),
      hideDone: readHideDone(storage, hideDoneKey),
      presets: normalizePresets(data.presets),
    };
    let saveEnabled = selected.errors.length === 0;

    const questionsRoot = doc.getElementById("questions-root");
    const tasksRoot = doc.getElementById("tasks-root");
    const rolesRoot = doc.getElementById("roles-root");
    const questionForm = doc.getElementById("question-form");

    function paintLists() {
      if (tasksRoot) {
        tasksRoot.innerHTML = renderTasks(state.tasks, state.answers, state.done, {
          hideDone: state.hideDone,
        });
      }
      if (rolesRoot) {
        rolesRoot.innerHTML = renderRoles(state.tasks, state.answers);
      }
      const summary = doc.getElementById("applicable-summary");
      if (summary) {
        summary.textContent = summaryText(state.tasks, state.answers);
      }
      const pre = doc.getElementById("applicable-checklist-text");
      if (pre) {
        pre.textContent = formatApplicableText(
          state.title,
          state.questions,
          state.tasks,
          state.answers
        );
      }
      const count = doc.getElementById("done-count");
      if (count) {
        count.textContent = doneCountText(state.tasks, state.answers, state.done);
      }
      syncRoleTab();
    }

    function paint() {
      if (questionsRoot) {
        questionsRoot.innerHTML = renderQuestions(state.questions, state.answers);
      }
      paintLists();
    }

    function persist() {
      if (!saveEnabled || !storage) {
        return;
      }
      try {
        storage.setItem(
          storageKey,
          serializeProgress(state.questions, state.answers, state.done)
        );
      } catch (err) {
        // Private browsing can reject storage writes.
      }
    }

    function writeUrl() {
      const url = new URL(doc.location.href);
      url.searchParams.set(
        "answers",
        JSON.stringify(answersForUrl(state.questions, state.answers))
      );
      url.searchParams.set("view", state.view);
      if (state.view === "checklist") {
        url.searchParams.set("redirectToTasks", "true");
      } else {
        url.searchParams.delete("redirectToTasks");
      }
      const doneIds = doneIdList(state.done);
      if (doneIds.length) {
        url.searchParams.set("done", JSON.stringify(doneIds));
      } else {
        url.searchParams.delete("done");
      }
      doc.defaultView.history.replaceState(null, "", url);
    }

    function visibleTabs() {
      return ["questions", "roles", "checklist"].filter(function (name) {
        const tab = doc.getElementById("tab-" + name);
        return tab && !tab.hidden;
      });
    }

    function syncRoleTab() {
      const show = shouldShowRoleTab(state.tasks, state.answers);
      const tab = doc.getElementById("tab-roles");
      if (tab) {
        tab.hidden = !show;
      }
      if (!show && state.view === "roles") {
        state.view = "questions";
      }
    }

    function showView(view, announce) {
      state.view = view;
      ["questions", "roles", "checklist"].forEach(function (name) {
        const panel = doc.getElementById("panel-" + name);
        const tab = doc.getElementById("tab-" + name);
        const selected = name === view;
        if (panel) {
          panel.hidden = !selected;
        }
        if (tab) {
          tab.setAttribute("aria-selected", selected ? "true" : "false");
          tab.tabIndex = selected ? 0 : -1;
        }
      });
      if (announce) {
        const message =
          view === "checklist"
            ? "Showing the checklist."
            : view === "roles"
              ? "Showing tasks grouped by role."
              : "Showing questions.";
        setStatus(doc, message);
      }
    }

    const hideDoneInput = doc.getElementById("hide-done");
    if (hideDoneInput) {
      hideDoneInput.checked = state.hideDone;
    }

    paint();
    showView(state.view, false);
    if (selected.errors.length) {
      setStatus(doc, selected.errors.join(" "));
    }
    writeUrl();
    persist();

    if (questionForm) {
      questionForm.addEventListener("submit", function (event) {
        event.preventDefault();
      });
      questionForm.addEventListener("change", function (event) {
        const input = event.target;
        if (!input.matches || !input.matches("input[data-question-id]")) {
          return;
        }
        const id = input.getAttribute("data-question-id");
        const question = state.questions.find(function (item) {
          return String(item.id) === id;
        });
        if (!question) {
          return;
        }
        state.answers[question.id] = input.value === "yes";
        const previousView = state.view;
        paintLists();
        if (state.view !== previousView) {
          showView(state.view, false);
        }
        const answerWord = state.answers[question.id] ? "Yes" : "No";
        setStatus(
          doc,
          "Saved answer. " +
            answerWord +
            ". " +
            question.text +
            " " +
            summaryText(state.tasks, state.answers)
        );
        saveEnabled = true;
        writeUrl();
        persist();
      });
    }

    if (tasksRoot) {
      tasksRoot.addEventListener("change", function (event) {
        const input = event.target;
        if (!input.matches || !input.matches("input[type=checkbox][data-task-index]")) {
          return;
        }
        const index = Number(input.getAttribute("data-task-index"));
        const taskText = input.getAttribute("data-task-text") || "item";
        state.done[index] = input.checked;
        paintLists();
        setStatus(
          doc,
          (input.checked ? "Marked complete: " : "Marked not complete: ") + taskText
        );
        saveEnabled = true;
        writeUrl();
        persist();
      });
    }

    const showChecklist = doc.getElementById("show-checklist");
    if (showChecklist) {
      showChecklist.addEventListener("click", function () {
        showView("checklist", true);
        writeUrl();
        const tab = doc.getElementById("tab-checklist");
        if (tab && tab.focus) {
          tab.focus({ preventScroll: true });
        }
        if (doc.defaultView && doc.defaultView.scrollTo) {
          doc.defaultView.scrollTo(0, 0);
        }
      });
    }

    ["questions", "roles", "checklist"].forEach(function (name) {
      const tab = doc.getElementById("tab-" + name);
      if (!tab) {
        return;
      }
      tab.addEventListener("click", function () {
        if (tab.hidden) {
          return;
        }
        showView(name, true);
        writeUrl();
      });
    });

    const tablist = doc.querySelector("[role=tablist]");
    if (tablist) {
      tablist.addEventListener("keydown", function (event) {
        const tabs = visibleTabs();
        const current = tabs.indexOf(state.view);
        if (!tabs.length || current === -1) {
          return;
        }
        let next = null;
        if (event.key === "ArrowRight") {
          next = tabs[(current + 1) % tabs.length];
        } else if (event.key === "ArrowLeft") {
          next = tabs[(current + tabs.length - 1) % tabs.length];
        }
        if (!next) {
          return;
        }
        event.preventDefault();
        showView(next, true);
        writeUrl();
        const tab = doc.getElementById("tab-" + next);
        if (tab) {
          tab.focus();
        }
      });
    }

    function applyRun(nextAnswers, done, message) {
      state.answers = nextAnswers;
      state.done = done;
      const previousView = state.view;
      paint();
      if (state.view !== previousView) {
        showView(state.view, false);
      }
      setStatus(doc, message);
      saveEnabled = true;
      writeUrl();
      persist();
    }

    function startFresh() {
      applyRun(
        defaultAnswers(state.questions),
        {},
        "Started fresh. Cleared saved answers and completed items."
      );
    }

    ["start-fresh", "start-fresh-checklist"].forEach(function (id) {
      const button = doc.getElementById(id);
      if (!button) {
        return;
      }
      button.addEventListener("click", startFresh);
    });

    const presetsRoot = doc.getElementById("presets-root");
    if (presetsRoot) {
      presetsRoot.addEventListener("click", function (event) {
        let node = event.target;
        let button = null;
        while (node && node !== presetsRoot) {
          if (node.getAttribute && node.getAttribute("data-preset-id")) {
            button = node;
            break;
          }
          node = node.parentNode;
        }
        if (!button) {
          return;
        }
        const id = button.getAttribute("data-preset-id");
        const preset = state.presets.find(function (item) {
          return item.id === id;
        });
        if (!preset) {
          return;
        }
        applyRun(
          resolveAnswers(state.questions, preset.answers),
          {},
          preset.name + ". Cleared completed items."
        );
      });
    }

    if (hideDoneInput) {
      hideDoneInput.addEventListener("change", function () {
        state.hideDone = hideDoneInput.checked;
        paintLists();
        writeHideDone(storage, hideDoneKey, state.hideDone);
        setStatus(
          doc,
          state.hideDone ? "Hiding completed items." : "Showing completed items."
        );
      });
    }

    const copyButton = doc.getElementById("copy-applicable");
    if (copyButton) {
      copyButton.addEventListener("click", function () {
        const pre = doc.getElementById("applicable-checklist-text");
        const text = pre ? pre.textContent : "";
        const clipboard =
          doc.defaultView.navigator && doc.defaultView.navigator.clipboard;
        if (!clipboard || !clipboard.writeText) {
          setStatus(
            doc,
            "Could not copy automatically. The applicable items are in the text box on this page."
          );
          return;
        }
        clipboard.writeText(text).then(
          function () {
            setStatus(doc, "Copied the applicable items.");
          },
          function () {
            setStatus(
              doc,
              "Could not copy automatically. The applicable items are in the text box on this page."
            );
          }
        );
      });
    }
  }

  function initialView(params) {
    const redirect = params.get("redirectToTasks");
    if (redirect && redirect !== "false" && redirect !== "0") {
      return "checklist";
    }
    const view = params.get("view");
    if (view === "roles" || view === "checklist" || view === "questions") {
      return view;
    }
    return "questions";
  }

  function setStatus(doc, message) {
    const status = doc.getElementById("status");
    if (status) {
      status.textContent = message;
    }
  }

  return {
    answerIsYes: answerIsYes,
    taskApplies: taskApplies,
    applicableTasks: applicableTasks,
    defaultAnswers: defaultAnswers,
    parseAnswersParam: parseAnswersParam,
    parseDoneParam: parseDoneParam,
    resolveAnswers: resolveAnswers,
    escapeHtml: escapeHtml,
    summaryText: summaryText,
    formatApplicableText: formatApplicableText,
    renderQuestions: renderQuestions,
    renderTasks: renderTasks,
    renderRoles: renderRoles,
    answersForUrl: answersForUrl,
    progressStorageKey: progressStorageKey,
    serializeProgress: serializeProgress,
    parseStoredProgress: parseStoredProgress,
    selectProgress: selectProgress,
    doneCountText: doneCountText,
    doneIdList: doneIdList,
    applicableRoleNames: applicableRoleNames,
    distinctRoleNames: distinctRoleNames,
    shouldShowRoleTab: shouldShowRoleTab,
    taskGroupLabel: taskGroupLabel,
    normalizePresets: normalizePresets,
    renderPresets: renderPresets,
    hideDoneStorageKey: hideDoneStorageKey,
    readHideDone: readHideDone,
    writeHideDone: writeHideDone,
    boot: boot,
  };
});
