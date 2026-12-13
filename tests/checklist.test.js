const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const app = require("../lib/js/checklist.js");
const build = require("../scripts/build.js");

const travelLike = {
  questions: [
    { id: 8, text: "Is the house going to be empty?", default: false },
    { id: 1, text: "Are you taking a plane?" },
  ],
  tasks: [
    {
      questionsRequiredYes: [],
      questionsAnyYes: [],
      role: "Me",
      type: "Safety",
      task: "Leave every smoke alarm and carbon monoxide alarm turned on and plugged in.",
    },
    {
      questionsRequiredYes: [],
      questionsAnyYes: [],
      role: "Me",
      type: "Night Before",
      task: "Set a phone alarm to wake up",
    },
    {
      questionsRequiredYes: [8],
      questionsAnyYes: [],
      role: "Me",
      type: "Day Of",
      task: "Turn off air conditioners and heaters",
      note: "Leave smoke alarms and carbon monoxide alarms on and plugged in.",
    },
    {
      questionsRequiredYes: [8],
      questionsAnyYes: [],
      role: "Me",
      type: "Day Of",
      task: "Unplug nonessential electronics",
      note: "Do not unplug smoke alarms, carbon monoxide alarms, or the refrigerator.",
    },
  ],
};

test("default answers omit empty-house tasks and keep the safety line", () => {
  const answers = app.defaultAnswers(travelLike.questions);
  const text = app.formatApplicableText(
    "Travel checklist",
    travelLike.questions,
    travelLike.tasks,
    answers
  );
  const html = app.renderTasks(travelLike.tasks, answers, {});
  assert.match(text, /Leave every smoke alarm and carbon monoxide alarm turned on/);
  assert.match(text, /Set a phone alarm to wake up/);
  assert.equal(text.includes("Turn off air conditioners"), false);
  assert.equal(html.includes("Turn off air conditioners"), false);
  assert.equal(html.includes("visibility:hidden"), false);
  assert.match(html, /<span class="task-text">Leave every smoke alarm/);
  assert.match(html, /id="task-0"/);
});

test("answering the house question shows the heater item with the alarm warning", () => {
  const answers = app.resolveAnswers(travelLike.questions, { 8: true });
  const text = app.formatApplicableText(
    "Travel checklist",
    travelLike.questions,
    travelLike.tasks,
    answers
  );
  const html = app.renderTasks(travelLike.tasks, answers, {});
  assert.match(
    text,
    /Turn off air conditioners and heaters\. Leave smoke alarms and carbon monoxide alarms on and plugged in\./
  );
  assert.match(html, /<span class="task-text">Turn off air conditioners and heaters<\/span>/);
  assert.match(html, /class="visually-hidden"> Leave smoke alarms and carbon monoxide alarms on and plugged in\./);
  assert.match(html, /class="visually-hidden"> Do not unplug smoke alarms, carbon monoxide alarms, or the refrigerator\./);
});

test("question ids are not array positions", () => {
  const questions = [
    { id: 6, text: "Are there dirty dishes?" },
    { id: 1, text: "Are the dishes in the dishwasher clean?" },
  ];
  const tasks = [
    { questionsRequiredYes: [6], questionsAnyYes: [], task: "Brush off everything" },
    { questionsRequiredYes: [1], questionsAnyYes: [], task: "Put away the clean dishes" },
  ];
  const answers = { 6: true, 1: false };
  const names = app.applicableTasks(tasks, answers).map((item) => item.task.task);
  assert.deepEqual(names, ["Brush off everything"]);
  const html = app.renderQuestions(questions, answers);
  assert.match(html, /data-testid="answer-6-yes"/);
  assert.match(html, /id="question-6-yes"[^>]*checked/);
  assert.match(html, /<label for="question-6-yes">Yes<\/label>/);
});

test("any-yes, all-required, always, and missing fields", () => {
  assert.equal(
    app.taskApplies(
      { questionsRequiredYes: [], questionsAnyYes: [1, 2], task: "Check in" },
      { 1: false, 2: true }
    ),
    true
  );
  assert.equal(
    app.taskApplies(
      { questionsRequiredYes: [], questionsAnyYes: [1, 2], task: "Check in" },
      { 1: false, 2: false }
    ),
    false
  );
  assert.equal(
    app.taskApplies(
      { questionsRequiredYes: [1, 2], questionsAnyYes: [], task: "Both" },
      { 1: true, 2: true }
    ),
    true
  );
  assert.equal(
    app.taskApplies(
      { questionsRequiredYes: [1, 2], questionsAnyYes: [], task: "Both" },
      { 1: true, 2: false }
    ),
    false
  );
  assert.equal(app.taskApplies({ task: "Always" }, {}), true);
  assert.equal(
    app.taskApplies(
      { questionsRequiredYes: [1], questionsAnyYes: [2], task: "Either group" },
      { 1: false, 2: true }
    ),
    true
  );
});

test("URL answers override defaults and reject bad payloads", () => {
  const questions = [{ id: 1, text: "First?", default: true }];
  assert.equal(app.defaultAnswers(questions)[1], true);
  assert.equal(app.resolveAnswers(questions, null)[1], true);
  assert.equal(app.resolveAnswers(questions, { 1: false })[1], false);
  assert.deepEqual(app.parseAnswersParam(null), null);
  assert.deepEqual(app.parseAnswersParam(""), null);
  assert.deepEqual(app.parseAnswersParam('{"8":true}').value, { 8: true });
  assert.equal(app.parseAnswersParam("%7B%228%22%3Atrue%7D").value["8"], true);
  assert.ok(app.parseAnswersParam("[]").error);
  assert.ok(app.parseAnswersParam("null").error);
  assert.ok(app.parseAnswersParam("{bad").error);
  assert.deepEqual(app.parseDoneParam("[0,2]").value, { 0: true, 2: true });
  assert.ok(app.parseDoneParam('{"0":true}').error);
});

test("question and task text cannot inject HTML", () => {
  const questions = [{ id: 1, text: '<img src=x onerror="alert(1)">' }];
  const tasks = [
    {
      questionsRequiredYes: [],
      questionsAnyYes: [],
      task: '</script><script>alert(1)</script>',
      role: "<b>Me</b>",
      type: "Day",
    },
    {
      questionsRequiredYes: [],
      questionsAnyYes: [],
      task: "Second",
      role: "<i>You</i>",
      type: "Day",
    },
  ];
  const questionsHtml = app.renderQuestions(questions, { 1: false });
  const tasksHtml = app.renderTasks(tasks, { 1: false }, {});
  assert.equal(questionsHtml.includes("<img"), false);
  assert.match(questionsHtml, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.equal(tasksHtml.includes("<script>"), false);
  assert.match(tasksHtml, /&lt;\/script&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(tasksHtml, /class="task-role">&lt;b&gt;Me&lt;\/b&gt;<\/span>/);
  assert.match(tasksHtml, /class="task-role">&lt;i&gt;You&lt;\/i&gt;<\/span>/);
});

test("summary counts hidden tasks", () => {
  const answers = app.defaultAnswers(travelLike.questions);
  assert.equal(
    app.summaryText(travelLike.tasks, answers),
    "2 of 4 tasks apply. 2 tasks are hidden because their conditions are not met."
  );
});

function taskOrder(html) {
  return [...html.matchAll(/<li data-task-index="(\d+)"/g)].map(function (match) {
    return match[1];
  });
}

test("done count and checked items move to the bottom of their group", () => {
  const tasks = [
    { task: "Alpha", type: "Room", role: "Nick" },
    { task: "Beta", type: "Room", role: "Nick" },
    { task: "Gamma", type: "Room", role: "Nick" },
    { task: "Other", type: "Hall", role: "Nick" },
  ];
  assert.equal(app.doneCountText(tasks, {}, {}), "0 of 4 done");
  assert.equal(app.doneCountText(tasks, {}, { 0: true, 2: true }), "2 of 4 done");
  const html = app.renderTasks(tasks, {}, { 0: true });
  assert.deepEqual(taskOrder(html), ["1", "2", "0", "3"]);
  assert.equal(html.includes("task-role"), false);
  assert.equal(html.includes("Nick"), false);
  const unchecked = app.renderTasks(tasks, {}, {});
  assert.deepEqual(taskOrder(unchecked), ["0", "1", "2", "3"]);
  assert.equal(app.applicableRoleNames(tasks, {}).length, 1);
  const shared = [
    { task: "Dishes", type: "Kitchen", role: "Dad" },
    { task: "Bags", type: "Kitchen", role: "Mom" },
  ];
  assert.equal(app.applicableRoleNames(shared, {}).length, 2);
  assert.match(app.renderTasks(shared, {}, { 0: true }), /class="task-role">Dad<\/span>/);
  assert.deepEqual(taskOrder(app.renderTasks(shared, {}, { 0: true })), ["1", "0"]);
});

test("plain URL restores stored answers and checked tasks", () => {
  const questions = [{ id: 10, text: "Does the litterbox need cleaning?", default: false }];
  const raw = app.serializeProgress(questions, { 10: true }, { 4: true, 1: false });
  const stored = app.parseStoredProgress(raw);
  assert.deepEqual(stored.done, { 4: true });
  assert.notEqual(
    app.progressStorageKey("/examples/cleaning-checklist/checklist.html"),
    app.progressStorageKey("/examples/travel-checklist/checklist.html")
  );
  const selected = app.selectProgress(questions, new URLSearchParams(), stored);
  assert.equal(selected.answers[10], true);
  assert.equal(selected.done[4], true);
  assert.equal(selected.done[1], undefined);
  assert.deepEqual(selected.errors, []);
  assert.equal(app.parseStoredProgress("not json"), null);
});

test("URL params take precedence over stored progress", () => {
  const questions = [{ id: 10, text: "Does the litterbox need cleaning?", default: false }];
  const stored = { answers: { 10: true }, done: { 4: true } };
  const shared = new URLSearchParams();
  shared.set("answers", JSON.stringify({ 10: false }));
  const selected = app.selectProgress(questions, shared, stored);
  assert.equal(selected.answers[10], false);
  assert.deepEqual(selected.done, {});

  const withDone = new URLSearchParams();
  withDone.set("answers", JSON.stringify({ 10: true }));
  withDone.set("done", "[2]");
  const overridden = app.selectProgress(questions, withDone, stored);
  assert.equal(overridden.answers[10], true);
  assert.deepEqual(overridden.done, { 2: true });

  const broken = new URLSearchParams();
  broken.set("answers", "{nope");
  const rejected = app.selectProgress(questions, broken, stored);
  assert.equal(rejected.answers[10], false);
  assert.deepEqual(rejected.done, {});
  assert.equal(rejected.errors.length > 0, true);
});

test("cleaning litterbox task is added only when it needs cleaning", () => {
  const root = path.resolve(__dirname, "..");
  const questions = JSON.parse(
    build.stripRelaxedJson(
      fs.readFileSync(path.join(root, "examples/cleaning-checklist/questions.json"), "utf8")
    )
  );
  const tasks = JSON.parse(
    build.stripRelaxedJson(
      fs.readFileSync(path.join(root, "examples/cleaning-checklist/tasks.json"), "utf8")
    )
  );
  const question = questions.find(function (item) {
    return item.id === 10;
  });
  assert.equal(question.text, "Does the litterbox need cleaning?");
  const hidden = app.applicableTasks(tasks, app.defaultAnswers(questions)).map(function (item) {
    return item.task.task;
  });
  assert.equal(hidden.includes("Clean litterbox"), false);
  const shown = app
    .applicableTasks(tasks, app.resolveAnswers(questions, { 10: true }))
    .map(function (item) {
      return item.task.task;
    });
  assert.equal(shown.includes("Clean litterbox"), true);
});

test("show my checklist button follows the questions", () => {
  const template = fs.readFileSync(
    path.join(__dirname, "../src/checklist.template.html"),
    "utf8"
  );
  const buttonAt = template.indexOf('id="show-checklist"');
  const questionsAt = template.indexOf('id="questions-root"');
  const formEnd = template.indexOf("</form>");
  assert.equal(buttonAt > questionsAt && buttonAt < formEnd, true);
  assert.equal(template.includes(">Show my checklist<"), true);
  assert.equal(template.includes('id="done-count"'), true);
});
