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
  assert.equal(template.includes('id="hide-done"'), true);
  assert.equal(template.includes('id="start-fresh"'), true);
  assert.equal(template.includes('id="presets-root"'), true);
});

function loadCleaning() {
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
  const presets = JSON.parse(
    build.stripRelaxedJson(
      fs.readFileSync(path.join(root, "examples/cleaning-checklist/presets.json"), "utf8")
    )
  );
  return { questions: questions, tasks: tasks, presets: presets };
}

test("sections group questions and tasks and unsectioned checklists stay flat", () => {
  const questions = [
    { id: 1, text: "Dishes?", section: "Kitchen" },
    { id: 2, text: "Dryer?", section: "Laundry" },
    { id: 3, text: 'Plates? <img src=x onerror="alert(1)">', section: "<b>Kitchen</b>" },
  ];
  const html = app.renderQuestions(questions, { 1: false, 2: false, 3: false });
  assert.ok(html.indexOf(">Kitchen<") < html.indexOf(">Laundry<"));
  assert.ok(html.indexOf("Dishes?") < html.indexOf(">Laundry<"));
  assert.ok(html.indexOf("Dryer?") < html.indexOf("&lt;b&gt;Kitchen&lt;/b&gt;"));
  assert.equal(html.includes("<img"), false);
  assert.equal(html.includes("<b>Kitchen</b>"), false);
  const plain = app.renderQuestions([{ id: 1, text: "First?" }], { 1: false });
  assert.equal(plain.includes("question-group"), false);
  const tasks = [
    { task: "Sweep", type: "Clean", section: "Floor" },
    { task: "Wipe", type: "Clean", section: "Kitchen" },
    { task: "Mop", type: "Clean", section: "Floor" },
  ];
  const tasksHtml = app.renderTasks(tasks, {}, {});
  assert.ok(tasksHtml.indexOf(">Floor<") < tasksHtml.indexOf(">Kitchen<"));
  assert.ok(tasksHtml.indexOf("Sweep") < tasksHtml.indexOf("Mop"));
  assert.ok(tasksHtml.indexOf("Mop") < tasksHtml.indexOf(">Kitchen<"));
  assert.equal(tasksHtml.includes(">Clean<"), false);
  const typed = app.renderTasks(travelLike.tasks, app.defaultAnswers(travelLike.questions), {});
  assert.match(typed, /<h3>Safety<\/h3>/);
  assert.match(typed, /<h3>Night Before<\/h3>/);
  assert.equal(typed.includes("question-group"), false);
});

test("hide done removes completed tasks and still counts them", () => {
  const tasks = [
    { task: "Alpha", type: "Room" },
    { task: "Beta", type: "Room" },
    { task: "Gamma", type: "Hall" },
  ];
  const hidden = app.renderTasks(tasks, {}, { 0: true }, { hideDone: true });
  assert.equal(hidden.includes("Alpha"), false);
  assert.equal(hidden.includes("Beta"), true);
  assert.match(hidden, /<h3>Room<\/h3>/);
  assert.match(hidden, /<h3>Hall<\/h3>/);
  assert.equal(app.doneCountText(tasks, {}, { 0: true }), "1 of 3 done");
  const roomOnly = app.renderTasks(tasks, {}, { 0: true, 1: true }, { hideDone: true });
  assert.equal(roomOnly.includes(">Room<"), false);
  assert.equal(roomOnly.includes("Gamma"), true);
  const all = app.renderTasks(tasks, {}, { 0: true, 1: true, 2: true }, { hideDone: true });
  assert.match(all, /data-testid="all-done"/);
  assert.match(all, /All done\./);
  assert.equal(all.includes("Alpha"), false);
  assert.equal(app.doneCountText(tasks, {}, { 0: true, 1: true, 2: true }), "3 of 3 done");
  const noneApply = app.renderTasks(
    [{ task: "Only", questionsRequiredYes: [1] }],
    { 1: false },
    {},
    { hideDone: true }
  );
  assert.match(noneApply, /data-testid="no-tasks"/);
  assert.equal(noneApply.includes("all-done"), false);
  const shown = app.renderTasks(tasks, {}, { 0: true }, { hideDone: false });
  assert.equal(shown.includes("Alpha"), true);
});

test("presets fill answers and ignore incomplete entries", () => {
  const questions = [
    { id: 1, text: "A", default: false },
    { id: 2, text: "B", default: true },
  ];
  const presets = app.normalizePresets([
    { name: "Quick tidy", answers: { 1: true } },
    { id: "full-clean", name: "Full clean", answers: { 1: true, 2: false } },
    { answers: { 1: true } },
    { name: "Missing answers" },
  ]);
  assert.equal(presets.length, 2);
  assert.equal(presets[0].id, "quick-tidy");
  assert.equal(presets[1].id, "full-clean");
  const applied = app.resolveAnswers(questions, presets[0].answers);
  assert.equal(applied[1], true);
  assert.equal(applied[2], true);
  const full = app.resolveAnswers(questions, presets[1].answers);
  assert.equal(full[1], true);
  assert.equal(full[2], false);
  const html = app.renderPresets(presets);
  assert.match(html, /data-testid="preset-quick-tidy"/);
  assert.match(html, />Quick tidy</);
  assert.equal(app.renderPresets([]), "");
  assert.equal(app.renderPresets(null), "");
  assert.equal(app.hideDoneStorageKey("/examples/cleaning-checklist/checklist.html").includes("hide-done"), true);
});

test("roles tab is hidden unless more than one role applies", () => {
  assert.deepEqual(app.distinctRoleNames([{ role: "Nick" }, { role: "Nick" }]), ["Nick"]);
  assert.equal(
    app.shouldShowRoleTab(
      [
        { role: "Nick", task: "A" },
        { role: "Nick", task: "B" },
      ],
      {}
    ),
    false
  );
  assert.equal(
    app.shouldShowRoleTab(
      [
        { role: "Mom", task: "A" },
        { role: "Dad", task: "B" },
      ],
      {}
    ),
    true
  );
  assert.equal(
    app.shouldShowRoleTab(
      [
        { role: "Mom", task: "A", questionsRequiredYes: [1] },
        { role: "Dad", task: "B" },
      ],
      { 1: false }
    ),
    false
  );
  const hotelTasks = JSON.parse(
    build.stripRelaxedJson(
      fs.readFileSync(
        path.join(__dirname, "../examples/hotel-checkout-checklist/tasks.json"),
        "utf8"
      )
    )
  );
  assert.equal(app.shouldShowRoleTab(hotelTasks, {}), true);
  const cleaning = loadCleaning();
  assert.equal(app.distinctRoleNames(cleaning.tasks).length, 1);
  assert.equal(app.shouldShowRoleTab(cleaning.tasks, app.defaultAnswers(cleaning.questions)), false);
});

test("cleaning checklist rooms, presets, and task wording", () => {
  const cleaning = loadCleaning();
  const questions = cleaning.questions;
  const tasks = cleaning.tasks;
  const kitchenIds = questions
    .filter(function (question) {
      return question.section === "Kitchen";
    })
    .map(function (question) {
      return question.id;
    });
  assert.deepEqual(kitchenIds, [1, 2, 6, 13]);
  const shave = questions.find(function (question) {
    return question.id === 12;
  });
  assert.equal(shave.section, "Downstairs Bathroom");
  const questionHtml = app.renderQuestions(questions, app.defaultAnswers(questions));
  assert.ok(questionHtml.indexOf(">Kitchen<") < questionHtml.indexOf(">Laundry<"));
  assert.ok(questionHtml.indexOf(">Laundry<") < questionHtml.indexOf(">Living Room<"));
  assert.ok(questionHtml.indexOf(">Living Room<") < questionHtml.indexOf(">Downstairs Bathroom<"));
  assert.ok(questionHtml.indexOf('id="question-12-text"') > questionHtml.indexOf(">Downstairs Bathroom<"));
  assert.ok(questionHtml.indexOf(">Mail<") < questionHtml.indexOf(">Upstairs<"));

  const gather = tasks.findIndex(function (task) {
    return task.task === "Put any trash from living room and kitchen into trash can";
  });
  const take = tasks.findIndex(function (task) {
    return task.task === "Take trash";
  });
  assert.equal(gather !== -1 && take !== -1 && gather < take, true);
  const wash = tasks.find(function (task) {
    return task.task === "Wash Face";
  });
  assert.deepEqual(wash.questionsRequiredYes, [12]);
  const bathroomOnly = app.applicableTasks(tasks, app.resolveAnswers(questions, { 7: true, 12: false }));
  assert.equal(
    bathroomOnly.some(function (item) {
      return item.task.task === "Wash Face";
    }),
    false
  );
  assert.equal(
    bathroomOnly.some(function (item) {
      return item.task.task === "Plug in eucalyptus air freshener";
    }),
    true
  );
  const shaveOnly = app.applicableTasks(tasks, app.resolveAnswers(questions, { 7: false, 12: true }));
  assert.equal(
    shaveOnly.some(function (item) {
      return item.task.task === "Wash Face";
    }),
    true
  );
  assert.equal(
    shaveOnly.some(function (item) {
      return item.task.task === "Spray mirror cleaner and wipe off";
    }),
    false
  );
  assert.equal(
    tasks.some(function (task) {
      return String(task.task).includes("eucalpyous") || String(task.task).includes("Plugin in");
    }),
    false
  );
  assert.equal(
    tasks.some(function (task) {
      return task.task === "Brush off everything. Load small plates sideways in the bottom rack, facing you.";
    }),
    true
  );

  const taskHtml = app.renderTasks(tasks, app.defaultAnswers(questions), {});
  assert.ok(taskHtml.indexOf(">Kitchen<") < taskHtml.indexOf(">Laundry<"));
  assert.ok(taskHtml.indexOf("Put any trash from living room and kitchen into trash can") < taskHtml.indexOf(">Laundry<"));
  assert.equal(taskHtml.includes(">Clean<"), false);

  const presets = app.normalizePresets(cleaning.presets);
  assert.deepEqual(
    presets.map(function (preset) {
      return preset.id;
    }),
    ["quick-tidy", "full-clean"]
  );
  const quick = app.resolveAnswers(questions, presets[0].answers);
  assert.equal(quick[6], true);
  assert.equal(quick[12], false);
  assert.equal(quick[7], false);
  const quickTasks = app.applicableTasks(tasks, quick).map(function (item) {
    return item.task.task;
  });
  assert.equal(quickTasks.includes("Start dishwasher"), true);
  assert.equal(quickTasks.includes("Wash Face"), false);
  assert.equal(quickTasks.includes("Take trash"), true);
  assert.ok(quickTasks.indexOf("Put any trash from living room and kitchen into trash can") < quickTasks.indexOf("Take trash"));
  const full = app.resolveAnswers(questions, presets[1].answers);
  questions.forEach(function (question) {
    assert.equal(full[question.id], true);
  });
  const fullTasks = app.applicableTasks(tasks, full).map(function (item) {
    return item.task.task;
  });
  assert.equal(fullTasks.includes("Wash Face"), true);
  assert.equal(fullTasks.includes("Plug in eucalyptus air freshener"), true);
});
