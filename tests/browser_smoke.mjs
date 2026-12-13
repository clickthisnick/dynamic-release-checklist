import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const port = 20000 + Math.floor(Math.random() * 10000);
const debugPort = port + 1;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(url, attempts = 40) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return;
      }
    } catch {
      // Server is still starting.
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function start(command, args, extra = {}) {
  const child = spawn(command, args, { stdio: "ignore", ...extra });
  return child;
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.next = 1;
    this.pending = new Map();
    this.waiters = [];
    ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) {
          reject(new Error(JSON.stringify(message.error)));
        } else {
          resolve(message.result);
        }
        return;
      }
      this.waiters = this.waiters.filter((waiter) => {
        if (waiter.method === message.method) {
          waiter.resolve(message.params || {});
          return false;
        }
        return true;
      });
    });
  }

  send(method, params = {}) {
    const id = this.next;
    this.next += 1;
    const promise = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    this.ws.send(JSON.stringify({ id, method, params }));
    return promise;
  }

  wait(method) {
    return new Promise((resolve) => {
      this.waiters.push({ method, resolve });
    });
  }
}

async function saveShot(cdp, file, fullPage = false) {
  const shot = await cdp.send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: fullPage,
  });
  const fs = await import("node:fs");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(shot.data, "base64"));
  if (file.startsWith("/tmp/cleaning-")) {
    try {
      const dir = "/opt/cursor/artifacts";
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(file, path.join(dir, path.basename(file)));
    } catch {
      // The artifact directory is only required for the agent run.
    }
  }
}

async function evaluate(cdp, expression) {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(JSON.stringify(result.exceptionDetails));
  }
  return result.result.value;
}

function assertCheck(name, value, details) {
  if (!value) {
    throw new Error(`${name} failed: ${details}`);
  }
}

async function main() {
  const profile = mkdtempSync(path.join(tmpdir(), "checklist-chrome-"));
  const server = start("node", ["scripts/serve.js", String(port)], { cwd: root });
  const chrome = start("google-chrome", [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--window-size=1280,900",
    "--remote-debugging-port=" + debugPort,
    "--user-data-dir=" + profile,
    "about:blank",
  ]);

  try {
    await waitFor(`http://127.0.0.1:${port}/examples/travel-checklist/checklist.html`);
    await waitFor(`http://127.0.0.1:${debugPort}/json/version`);
    const targets = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((response) =>
      response.json()
    );
    const page = targets.find((target) => target.type === "page");
    const cdp = new Cdp(new WebSocket(page.webSocketDebuggerUrl));
    await new Promise((resolve) => {
      cdp.ws.addEventListener("open", resolve, { once: true });
    });
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    const loaded = cdp.wait("Page.loadEventFired");
    await cdp.send("Page.navigate", {
      url: `http://127.0.0.1:${port}/examples/travel-checklist/checklist.html`,
    });
    await loaded;

    const initial = await evaluate(cdp, `(() => {
      const pre = document.getElementById("applicable-checklist-text").textContent;
      const task = document.getElementById("task-0");
      const label = document.querySelector("label[for='task-0']");
      return {
        title: document.title,
        h1: document.querySelector("h1").textContent,
        safety: document.getElementById("safety-notice").textContent,
        pre,
        oldAlarm: document.body.innerText.includes("Set Alarm To Wake Up"),
        oldTurnOff: document.body.innerText.includes("Turn Off Air Conditioners"),
        heaterInPre: pre.includes("Turn off air conditioners"),
        safetyInPre: pre.includes("Leave smoke and CO alarms on and plugged in."),
        detailsOpen: document.getElementById("applicable").open,
        phoneAlarm: pre.includes("Set a phone alarm to wake up"),
        labelFor: label ? label.getAttribute("for") : "",
        taskType: task ? task.type : "",
        yesLabel: document.querySelector("label[for='question-8-yes']")?.textContent || "",
        noChecked: document.getElementById("question-8-no")?.checked || false,
        checklistHidden: document.getElementById("panel-checklist").hidden,
        rolesHidden: document.getElementById("panel-roles").hidden,
        status: document.getElementById("status").textContent,
        corporate: pre.includes("Obtain Corporate Card")
      };
    })()`);
    assertCheck("title", initial.title === "Travel checklist", initial.title);
    assertCheck("heading", initial.h1 === "Travel checklist", initial.h1);
    assertCheck("safety banner", initial.safety.includes("Leave smoke and CO alarms"), initial.safety);
    assertCheck("phone alarm in applicable list", initial.phoneAlarm, initial.pre);
    assertCheck("safety item in applicable list", initial.safetyInPre, initial.pre);
    assertCheck("agent list collapsed", initial.detailsOpen === false, String(initial.detailsOpen));
    assertCheck("heater hidden by default", !initial.heaterInPre, initial.pre);
    assertCheck("old alarm wording gone", !initial.oldAlarm, "old text still visible");
    assertCheck("old turn-off wording gone", !initial.oldTurnOff, "old text still visible");
    assertCheck("checkbox label", initial.labelFor === "task-0" && initial.taskType === "checkbox", JSON.stringify(initial));
    assertCheck("question labels", initial.yesLabel === "Yes" && initial.noChecked, JSON.stringify(initial));
    assertCheck("checklist panel hidden", initial.checklistHidden && initial.rolesHidden, JSON.stringify(initial));
    assertCheck("summary loaded", initial.pre.includes("Applicable items ("), initial.pre.slice(0, 180));
    assertCheck("corporate card hidden", !initial.corporate, initial.pre);

    const desktopLayout = await evaluate(cdp, `(() => {
      const doc = document.documentElement;
      const label = document.querySelector(".answer-choices label");
      const labelBox = label.getBoundingClientRect();
      const bodyBox = document.body.getBoundingClientRect();
      return {
        htmlSize: parseFloat(getComputedStyle(document.documentElement).fontSize),
        bodySize: parseFloat(getComputedStyle(document.body).fontSize),
        questionSize: parseFloat(getComputedStyle(document.querySelector(".question-text")).fontSize),
        labelH: labelBox.height,
        labelW: labelBox.width,
        bodyWidth: bodyBox.width,
        innerWidth: window.innerWidth,
        overflow: doc.scrollWidth - doc.clientWidth
      };
    })()`);
    assertCheck(
      "desktop text is readable",
      desktopLayout.htmlSize >= 16 && desktopLayout.bodySize >= 17 && desktopLayout.questionSize >= 17,
      JSON.stringify(desktopLayout)
    );
    assertCheck(
      "desktop answer tap target",
      desktopLayout.labelH >= 44 && desktopLayout.labelW >= 44,
      JSON.stringify(desktopLayout)
    );
    assertCheck("desktop has no horizontal overflow", desktopLayout.overflow <= 1, JSON.stringify(desktopLayout));
    assertCheck(
      "desktop stays a centered column",
      desktopLayout.bodyWidth >= 640 &&
        desktopLayout.bodyWidth <= 900 &&
        desktopLayout.bodyWidth <= desktopLayout.innerWidth - 80,
      JSON.stringify(desktopLayout)
    );
    await saveShot(cdp, "/tmp/travel-default.png");

    await evaluate(cdp, `document.querySelector("[data-testid='answer-8-yes']").click()`);
    await sleep(100);
    const afterYes = await evaluate(cdp, `(() => {
      const pre = document.getElementById("applicable-checklist-text").textContent;
      return {
        pre,
        status: document.getElementById("status").textContent,
        heater: pre.includes("Turn off air conditioners and heaters. Leave smoke alarms and carbon monoxide alarms on and plugged in."),
        unplug: pre.includes("Unplug nonessential electronics. Do not unplug smoke alarms, carbon monoxide alarms, or the refrigerator.")
      };
    })()`);
    assertCheck("heater shown with warning", afterYes.heater, afterYes.pre);
    assertCheck("unplug warning", afterYes.unplug, afterYes.pre);
    assertCheck("answer status", afterYes.status.includes("Saved answer. Yes."), afterYes.status);

    await evaluate(cdp, `document.getElementById("tab-checklist").click()`);
    await sleep(50);
    const checked = await evaluate(cdp, `(() => {
      const boxes = [...document.querySelectorAll("#tasks-root input[type=checkbox]")];
      const heater = boxes.find((box) => (box.getAttribute("data-task-text") || "").includes("Turn off air conditioners"));
      heater.click();
      const live = document.getElementById(heater.id);
      const label = live ? document.querySelector("label[for='" + live.id + "']") : null;
      const visible = label ? label.querySelector(".task-text").innerText : "";
      const stateEl = label ? label.querySelector(".task-state") : null;
      const noteEl = label ? label.querySelector(".visually-hidden:not(.task-state)") : null;
      const hiddenBox = (el) => {
        if (!el) return false;
        const box = el.getBoundingClientRect();
        return getComputedStyle(el).position === "absolute" && box.width <= 2 && box.height <= 2;
      };
      return {
        panelHidden: document.getElementById("panel-checklist").hidden,
        visible,
        state: stateEl ? stateEl.textContent : "",
        noteHidden: hiddenBox(noteEl),
        stateHidden: hiddenBox(stateEl),
        status: document.getElementById("status").textContent,
        url: location.search
      };
    })()`);
    assertCheck("checklist visible", !checked.panelHidden, "panel stayed hidden");
    assertCheck("heater label stays short", checked.visible === "Turn off air conditioners and heaters", checked.visible);
    assertCheck(
      "completed text is hidden",
      checked.state === "Completed." && checked.noteHidden && checked.stateHidden,
      JSON.stringify(checked)
    );
    assertCheck("complete status", checked.status.startsWith("Marked complete:"), checked.status);
    assertCheck("url saved", checked.url.includes("redirectToTasks=true") && checked.url.includes("answers="), checked.url);
    await evaluate(
      cdp,
      `document.querySelector("#tasks-root input[data-task-text*='Turn off air conditioners']")?.scrollIntoView({block:"center"})`
    );
    await saveShot(cdp, "/tmp/travel-heater-checked.png");

    const deepLink = cdp.wait("Page.loadEventFired");
    const answers = encodeURIComponent(JSON.stringify({ 8: true, 11: true }));
    await cdp.send("Page.navigate", {
      url: `http://127.0.0.1:${port}/examples/travel-checklist/checklist.html?answers=${answers}&redirectToTasks=true&done=[0]`,
    });
    await deepLink;
    await sleep(100);
    const deep = await evaluate(cdp, `(() => {
      const pre = document.getElementById("applicable-checklist-text").textContent;
      return {
        checklistHidden: document.getElementById("panel-checklist").hidden,
        corporate: pre.includes("Obtain Corporate Card"),
        heater: pre.includes("Turn off air conditioners and heaters. Leave smoke alarms and carbon monoxide alarms on and plugged in."),
        firstChecked: document.getElementById("task-0")?.checked || false,
        houseYes: document.getElementById("question-8-yes")?.checked || false
      };
    })()`);
    assertCheck("deep link opens checklist", !deep.checklistHidden, JSON.stringify(deep));
    assertCheck("deep link corporate card", deep.corporate, "missing corporate card");
    assertCheck("deep link heater warning", deep.heater, "missing heater warning");
    assertCheck("deep link done state", deep.firstChecked, "task 0 was not checked");
    assertCheck("deep link answer", deep.houseYes, "question 8 was not yes");

    await saveShot(cdp, "/tmp/travel-checklist-deeplink.png");

    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 393,
      height: 852,
      deviceScaleFactor: 3,
      mobile: true,
    });
    const phoneLoaded = cdp.wait("Page.loadEventFired");
    await cdp.send("Page.navigate", {
      url: `http://127.0.0.1:${port}/examples/cleaning-checklist/checklist.html`,
    });
    await phoneLoaded;
    await sleep(150);
    const phoneQuestions = await evaluate(cdp, `(() => {
      const doc = document.documentElement;
      const text = document.querySelector(".question-text");
      const labels = [...document.querySelectorAll("#panel-questions .answer-choices label")];
      const boxes = labels.map((label) => {
        const rect = label.getBoundingClientRect();
        return { w: rect.width, h: rect.height, right: rect.right, left: rect.left };
      });
      return {
        viewport: document.querySelector('meta[name="viewport"]').content,
        htmlSize: parseFloat(getComputedStyle(document.documentElement).fontSize),
        bodySize: parseFloat(getComputedStyle(document.body).fontSize),
        questionSize: parseFloat(getComputedStyle(text).fontSize),
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        overflow: doc.scrollWidth - doc.clientWidth,
        clientWidth: doc.clientWidth,
        questionCount: document.querySelectorAll(".question").length,
        minLabelW: Math.min(...boxes.map((box) => box.w)),
        minLabelH: Math.min(...boxes.map((box) => box.h)),
        maxRight: Math.max(...boxes.map((box) => box.right)),
        minLeft: Math.min(...boxes.map((box) => box.left)),
        stacked: getComputedStyle(document.querySelector(".question")).flexDirection
      };
    })()`);
    assertCheck("phone viewport meta", phoneQuestions.viewport.includes("width=device-width"), phoneQuestions.viewport);
    assertCheck(
      "phone viewport size",
      phoneQuestions.innerWidth === 393 && phoneQuestions.innerHeight === 852,
      JSON.stringify(phoneQuestions)
    );
    assertCheck(
      "phone question text is readable",
      phoneQuestions.htmlSize >= 17 && phoneQuestions.bodySize >= 17 && phoneQuestions.questionSize >= 17,
      JSON.stringify(phoneQuestions)
    );
    assertCheck(
      "phone answer tap targets",
      phoneQuestions.questionCount >= 10 &&
        phoneQuestions.minLabelH >= 44 &&
        phoneQuestions.minLabelW >= 44,
      JSON.stringify(phoneQuestions)
    );
    assertCheck(
      "phone questions stay on screen",
      phoneQuestions.overflow <= 1 &&
        phoneQuestions.maxRight <= phoneQuestions.clientWidth + 1 &&
        phoneQuestions.minLeft >= -1,
      JSON.stringify(phoneQuestions)
    );
    assertCheck("phone questions stack the answers", phoneQuestions.stacked === "column", phoneQuestions.stacked);

    const phoneTop = await evaluate(cdp, `(() => {
      const notice = document.getElementById("safety-notice");
      const rolesTab = document.getElementById("tab-roles");
      const button = document.getElementById("show-checklist");
      const question = document.querySelector("#question-10-text");
      const tasks = document.getElementById("tasks-root").innerText;
      return {
        notice: notice ? notice.textContent : "",
        rolesHidden: !!(rolesTab && rolesTab.hidden),
        roleLabels: document.querySelectorAll("#tasks-root .task-role").length,
        nickVisible: document.getElementById("tasks-root").innerText.includes("Nick"),
        question: question ? question.textContent : "",
        litterHidden: !tasks.includes("Clean litterbox"),
        button: button ? button.textContent : "",
        scrollY: window.scrollY
      };
    })()`);
    assertCheck("cleaning has no alarm banner", phoneTop.notice === "", phoneTop.notice);
    assertCheck("single role hides the Roles tab", phoneTop.rolesHidden, JSON.stringify(phoneTop));
    assertCheck("single role hides the role name", phoneTop.roleLabels === 0 && !phoneTop.nickVisible, JSON.stringify(phoneTop));
    assertCheck(
      "litterbox question asks if it needs cleaning",
      phoneTop.question === "Does the litterbox need cleaning?" && phoneTop.litterHidden,
      JSON.stringify(phoneTop)
    );
    assertCheck("show my checklist button", phoneTop.button === "Show my checklist", phoneTop.button);
    assertCheck("questions start at the top", phoneTop.scrollY < 2, String(phoneTop.scrollY));
    await saveShot(cdp, "/tmp/cleaning-questions-top.png");

    const phoneButton = await evaluate(cdp, `(() => {
      const button = document.getElementById("show-checklist");
      button.scrollIntoView({ block: "center" });
      const buttonBox = button.getBoundingClientRect();
      const formBox = document.getElementById("question-form").getBoundingClientRect();
      const tabs = document.querySelector(".tablist").getBoundingClientRect();
      const doc = document.documentElement;
      return {
        buttonTop: buttonBox.top,
        buttonBottom: buttonBox.bottom,
        buttonWidth: buttonBox.width,
        formWidth: formBox.width,
        tabsTop: tabs.top,
        tabsHeight: tabs.height,
        innerHeight: window.innerHeight,
        overflow: doc.scrollWidth - doc.clientWidth
      };
    })()`);
    assertCheck(
      "show my checklist is full width",
      Math.abs(phoneButton.buttonWidth - phoneButton.formWidth) <= 2 && phoneButton.buttonWidth > 280,
      JSON.stringify(phoneButton)
    );
    assertCheck(
      "tab bar stays on screen while questions scroll",
      phoneButton.tabsTop <= 1 && phoneButton.tabsHeight >= 44,
      JSON.stringify(phoneButton)
    );
    assertCheck(
      "show my checklist button is on screen",
      phoneButton.buttonTop >= 0 && phoneButton.buttonBottom <= phoneButton.innerHeight + 1,
      JSON.stringify(phoneButton)
    );
    assertCheck("scrolled questions stay on screen", phoneButton.overflow <= 1, JSON.stringify(phoneButton));
    await saveShot(cdp, "/tmp/cleaning-show-checklist.png");

    await evaluate(cdp, `window.scrollTo(0, 0); document.getElementById("tab-checklist").click()`);
    await sleep(50);
    const phoneChecklist = await evaluate(cdp, `(() => {
      const doc = document.documentElement;
      const rows = [...document.querySelectorAll("#tasks-root .task-list li")];
      const checks = [...document.querySelectorAll("#tasks-root .task-list input")];
      const label = document.querySelector("#tasks-root .task-list label");
      const rowBoxes = rows.map((row) => row.getBoundingClientRect().height);
      const checkBoxes = checks.map((box) => {
        const rect = box.getBoundingClientRect();
        return { w: rect.width, h: rect.height, right: rect.right };
      });
      return {
        hidden: document.getElementById("panel-checklist").hidden,
        taskCount: rows.length,
        taskSize: label ? parseFloat(getComputedStyle(label).fontSize) : 0,
        minRowH: rowBoxes.length ? Math.min(...rowBoxes) : 0,
        minCheckW: checkBoxes.length ? Math.min(...checkBoxes.map((box) => box.w)) : 0,
        minCheckH: checkBoxes.length ? Math.min(...checkBoxes.map((box) => box.h)) : 0,
        maxRight: checkBoxes.length ? Math.max(...checkBoxes.map((box) => box.right)) : 0,
        overflow: doc.scrollWidth - doc.clientWidth,
        clientWidth: doc.clientWidth
      };
    })()`);
    assertCheck("phone checklist visible", phoneChecklist.hidden === false && phoneChecklist.taskCount > 0, JSON.stringify(phoneChecklist));
    assertCheck("phone checklist text is readable", phoneChecklist.taskSize >= 17, JSON.stringify(phoneChecklist));
    assertCheck(
      "phone checklist tap targets",
      phoneChecklist.minRowH >= 44 && phoneChecklist.minCheckW >= 44 && phoneChecklist.minCheckH >= 44,
      JSON.stringify(phoneChecklist)
    );
    assertCheck(
      "phone checklist stays on screen",
      phoneChecklist.overflow <= 1 && phoneChecklist.maxRight <= phoneChecklist.clientWidth + 1,
      JSON.stringify(phoneChecklist)
    );

    const continued = await evaluate(cdp, `(() => {
      document.getElementById("tab-questions").click();
      const button = document.getElementById("show-checklist");
      button.scrollIntoView({ block: "end" });
      const before = window.scrollY;
      button.click();
      return {
        before,
        scrollY: window.scrollY,
        hidden: document.getElementById("panel-checklist").hidden,
        selected: document.getElementById("tab-checklist").getAttribute("aria-selected"),
        questionsHidden: document.getElementById("panel-questions").hidden
      };
    })()`);
    assertCheck("show my checklist leaves the questions", continued.before > 400, String(continued.before));
    assertCheck(
      "show my checklist opens the checklist at the top",
      continued.hidden === false &&
        continued.questionsHidden === true &&
        continued.selected === "true" &&
        continued.scrollY < 2,
      JSON.stringify(continued)
    );

    const progress = await evaluate(cdp, `(() => {
      document.querySelector("[data-testid='answer-10-yes']").click();
      const before = [...document.querySelectorAll("#tasks-root li")].map((row) => row.getAttribute("data-task-index"));
      const first = before[0];
      const second = before[1];
      document.getElementById("task-" + first).click();
      document.getElementById("task-" + second).click();
      const after = [...document.querySelectorAll("#tasks-root li")].map((row) => row.getAttribute("data-task-index"));
      const checked = [...document.querySelectorAll("#tasks-root input:checked")].map((box) => box.getAttribute("data-task-index"));
      const total = document.querySelectorAll("#tasks-root input[type=checkbox]").length;
      document.getElementById("task-" + first).click();
      const unchecked = [...document.querySelectorAll("#tasks-root li")].map((row) => row.getAttribute("data-task-index"));
      document.getElementById("task-" + first).click();
      const restored = [...document.querySelectorAll("#tasks-root li")].map((row) => row.getAttribute("data-task-index"));
      const count = document.getElementById("done-count").textContent;
      const doc = document.documentElement;
      return {
        litter: document.getElementById("tasks-root").innerText.includes("Clean litterbox"),
        before,
        after,
        checked,
        unchecked,
        restored,
        first,
        second,
        count,
        total,
        done: document.querySelectorAll("#tasks-root input:checked").length,
        overflow: doc.scrollWidth - doc.clientWidth,
        countTop: document.getElementById("done-count").getBoundingClientRect().top
      };
    })()`);
    assertCheck("yes adds clean litterbox", progress.litter, "Clean litterbox missing");
    assertCheck(
      "checked items move to the bottom of the group",
      progress.after.slice(-2).join(",") === progress.first + "," + progress.second &&
        progress.checked.join(",") === progress.first + "," + progress.second,
      JSON.stringify(progress)
    );
    assertCheck(
      "unchecking returns the item to its original place",
      progress.unchecked[0] === progress.first && progress.unchecked.at(-1) === progress.second,
      JSON.stringify(progress)
    );
    assertCheck(
      "checking again sinks the item",
      progress.restored.slice(-2).join(",") === progress.first + "," + progress.second,
      JSON.stringify(progress)
    );
    assertCheck(
      "done count matches checked items",
      progress.count === progress.done + " of " + progress.total + " done" && progress.done === 2,
      JSON.stringify(progress)
    );
    assertCheck("checklist progress stays on screen", progress.overflow <= 1, JSON.stringify(progress));
    await evaluate(cdp, `window.scrollTo(0, 0)`);
    await saveShot(cdp, "/tmp/cleaning-checklist-progress.png", true);

    const plainLoaded = cdp.wait("Page.loadEventFired");
    await cdp.send("Page.navigate", {
      url: `http://127.0.0.1:${port}/examples/cleaning-checklist/checklist.html`,
    });
    await plainLoaded;
    await sleep(150);
    const restored = await evaluate(cdp, `(() => {
      document.getElementById("show-checklist").click();
      const checked = [...document.querySelectorAll("#tasks-root input:checked")].map((box) => box.getAttribute("data-task-text"));
      return {
        searchAtLoad: document.body.dataset.restoredSearch || "",
        litterYes: document.getElementById("question-10-yes").checked,
        litterTask: document.getElementById("tasks-root").innerText.includes("Clean litterbox"),
        count: document.getElementById("done-count").textContent,
        checked,
        hidden: document.getElementById("panel-checklist").hidden,
        storageKey: Object.keys(localStorage).find((key) => key.indexOf("checklist-progress:") === 0) || ""
      };
    })()`);
    assertCheck("plain URL restores the litterbox answer", restored.litterYes && restored.litterTask, JSON.stringify(restored));
    assertCheck(
      "plain URL restores checked tasks",
      restored.checked.length === 2 && restored.count.startsWith("2 of "),
      JSON.stringify(restored)
    );
    assertCheck("progress is stored for this page", restored.storageKey.includes("cleaning-checklist"), restored.storageKey);
    assertCheck("restored checklist is visible", restored.hidden === false, JSON.stringify(restored));
    await saveShot(cdp, "/tmp/cleaning-restored-progress.png", true);

    const overrideLoaded = cdp.wait("Page.loadEventFired");
    const overrideAnswers = encodeURIComponent(JSON.stringify({ 10: false }));
    await cdp.send("Page.navigate", {
      url: `http://127.0.0.1:${port}/examples/cleaning-checklist/checklist.html?answers=${overrideAnswers}`,
    });
    await overrideLoaded;
    await sleep(100);
    const override = await evaluate(cdp, `(() => {
      return {
        litterYes: document.getElementById("question-10-yes").checked,
        litterTask: document.getElementById("tasks-root").innerText.includes("Clean litterbox"),
        checked: document.querySelectorAll("#tasks-root input:checked").length,
        count: document.getElementById("done-count").textContent
      };
    })()`);
    assertCheck("URL answers override stored progress", override.litterYes === false && !override.litterTask, JSON.stringify(override));
    assertCheck("URL without done clears stored checks", override.checked === 0 && override.count.startsWith("0 of "), JSON.stringify(override));

    await cdp.send("Emulation.clearDeviceMetricsOverride");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const desktopLoaded = cdp.wait("Page.loadEventFired");
    await cdp.send("Page.navigate", {
      url: `http://127.0.0.1:${port}/examples/cleaning-checklist/checklist.html`,
    });
    await desktopLoaded;
    await sleep(100);
    const desktopCleaning = await evaluate(cdp, `(() => {
      const doc = document.documentElement;
      const button = document.getElementById("show-checklist");
      const buttonBox = button.getBoundingClientRect();
      const formBox = document.getElementById("question-form").getBoundingClientRect();
      const questionsOverflow = doc.scrollWidth - doc.clientWidth;
      button.click();
      return {
        innerWidth: window.innerWidth,
        overflow: Math.max(questionsOverflow, doc.scrollWidth - doc.clientWidth),
        hidden: document.getElementById("panel-checklist").hidden,
        count: document.getElementById("done-count").textContent,
        buttonWidth: buttonBox.width,
        formWidth: formBox.width,
        bodyWidth: document.body.getBoundingClientRect().width
      };
    })()`);
    assertCheck(
      "desktop cleaning has no horizontal overflow",
      desktopCleaning.innerWidth === 1280 && desktopCleaning.overflow <= 1,
      JSON.stringify(desktopCleaning)
    );
    assertCheck(
      "desktop show my checklist is full width",
      Math.abs(desktopCleaning.buttonWidth - desktopCleaning.formWidth) <= 2 &&
        desktopCleaning.hidden === false &&
        desktopCleaning.bodyWidth <= 900,
      JSON.stringify(desktopCleaning)
    );

    console.log("browser smoke passed");
  } finally {
    chrome.kill("SIGKILL");
    server.kill("SIGKILL");
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
