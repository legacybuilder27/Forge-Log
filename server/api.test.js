import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";

const dir = mkdtempSync(join(tmpdir(), "forge-log-"));
const dbPath = join(dir, "test.db");
const port = 18080;
let child;

async function waitForHealth() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (response.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Server did not start");
}

async function api(path, options) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  return { response, body, text };
}

before(async () => {
  child = spawn(process.execPath, ["server/index.js"], {
    cwd: new URL("..", import.meta.url).pathname,
    env: { ...process.env, PORT: String(port), DATABASE_PATH: dbPath },
    stdio: "pipe",
  });
  await waitForHealth();
});

after(() => {
  child?.kill("SIGTERM");
  rmSync(dir, { recursive: true, force: true });
});

test("seeds templates, exercises, and presets without personal logs", async () => {
  const boot = await api("/api/bootstrap");
  assert.equal(boot.response.status, 200);
  assert.deepEqual(
    boot.body.templates.map((template) => template.name),
    ["Lower A", "Upper A", "Lower B", "Upper B"],
  );
  assert.ok(boot.body.exercises.some((exercise) => exercise.name === "Deadlifts"));
  assert.deepEqual(
    boot.body.presets.map((preset) => preset.name),
    ["Testosterone", "Tirzapetide", "GH", "HCG"],
  );
  assert.equal(boot.body.recentWorkouts.length, 0);
  assert.equal(boot.body.lastInjection, null);
  const injections = await api("/api/injections");
  assert.equal(injections.body.length, 0);
});

test("saves a workout, previous sets, history, and exports", async () => {
  const boot = await api("/api/bootstrap");
  const squat = boot.body.exercises.find((exercise) => exercise.name === "Barbell Back Squat");
  const saved = await api("/api/workouts", {
    method: "POST",
    body: JSON.stringify({
      name: "Lower A",
      startedAt: "2026-12-19T15:00:00.000Z",
      completedAt: "2026-12-19T16:00:00.000Z",
      notes: "Felt solid",
      exercises: [
        {
          exerciseId: squat.id,
          name: "Barbell Back Squat",
          notes: "Belt on",
          sets: [
            { weight: 225, reps: 5, completed: true },
            { weight: 225, reps: 5, completed: true },
          ],
        },
      ],
    }),
  });
  assert.equal(saved.response.status, 201);
  const previous = await api(`/api/exercises/${squat.id}/previous`);
  assert.equal(previous.body[0].weight, 225);
  const history = await api(`/api/exercises/${squat.id}/history`);
  assert.equal(history.body.topSets[0].weight, 225);

  const workoutsCsv = await fetch(`http://127.0.0.1:${port}/api/export?format=csv&kind=workouts`);
  const workoutsText = await workoutsCsv.text();
  assert.match(workoutsText, /Date,Day,Time,Workout/);
  assert.match(workoutsText, /Lower A/);

  const setsCsv = await fetch(`http://127.0.0.1:${port}/api/export?format=csv&kind=sets`);
  const setsText = await setsCsv.text();
  assert.match(setsText, /Exercise,Set,Weight,Reps/);
  assert.match(setsText, /Barbell Back Squat/);

  const json = await fetch(`http://127.0.0.1:${port}/api/export?format=json`);
  const payload = await json.json();
  assert.equal(payload.workouts.length, 1);
});

test("logs, edits, repeats, and exports injections", async () => {
  const created = await api("/api/injections", {
    method: "POST",
    body: JSON.stringify({
      injectedAt: "2026-12-18T12:00:00.000Z",
      substance: "Tirzapetide",
      dose: 2.5,
      unit: "mg",
      injectionType: "Subcutaneous",
      notes: "weekly",
    }),
  });
  assert.equal(created.response.status, 201);
  const updated = await api(`/api/injections/${created.body.id}`, {
    method: "PATCH",
    body: JSON.stringify({ dose: 5 }),
  });
  assert.equal(updated.body.dose, 5);
  const repeated = await api("/api/injections/repeat-last", { method: "POST" });
  assert.equal(repeated.body.substance, "Tirzapetide");
  const csv = await fetch(`http://127.0.0.1:${port}/api/export?format=csv&kind=injections`);
  const text = await csv.text();
  assert.match(text, /Date,Day,Time,Substance,Dose,Unit/);
  assert.match(text, /Tirzapetide/);
});

test("starts with empty Murph logs and tracks PRs plus export", async () => {
  const empty = await api("/api/murph");
  assert.equal(empty.body.length, 0);
  const emptyPrs = await api("/api/murph/prs");
  assert.equal(emptyPrs.body.fastestOverall, null);

  const slow = await api("/api/murph", {
    method: "POST",
    body: JSON.stringify({
      performedAt: "2026-12-18T14:00:00.000Z",
      totalMs: 50 * 60 * 1000,
      mile1Ms: 9 * 60 * 1000,
      calisthenicsMs: 31 * 60 * 1000,
      mile2Ms: 10 * 60 * 1000,
      vestLb: 20,
      partition: "cindy",
      roundsCompleted: 20,
      pullups: 100,
      pushups: 200,
      squats: 300,
      notes: "vest",
      source: "manual",
    }),
  });
  assert.equal(slow.response.status, 201);

  const fast = await api("/api/murph", {
    method: "POST",
    body: JSON.stringify({
      performedAt: "2026-12-19T14:00:00.000Z",
      totalMs: 42 * 60 * 1000,
      vestLb: 0,
      partition: "straight",
      pullups: 100,
      pushups: 200,
      squats: 300,
      source: "live",
    }),
  });
  assert.equal(fast.response.status, 201);

  const prs = await api("/api/murph/prs");
  assert.equal(prs.body.fastestOverall.total_ms, 42 * 60 * 1000);
  assert.equal(prs.body.fastestUnvested.total_ms, 42 * 60 * 1000);
  assert.equal(prs.body.fastestVest20.total_ms, 50 * 60 * 1000);

  const updated = await api(`/api/murph/${fast.body.id}`, {
    method: "PATCH",
    body: JSON.stringify({ notes: "kipping" }),
  });
  assert.equal(updated.body.notes, "kipping");

  const csv = await fetch(`http://127.0.0.1:${port}/api/export?format=csv&kind=murph`);
  const csvText = await csv.text();
  assert.match(csvText, /Date,Day,Time,Total Time,Mile 1/);
  assert.match(csvText, /42:00/);

  const json = await fetch(`http://127.0.0.1:${port}/api/export?format=json`);
  const payload = await json.json();
  assert.equal(payload.murphs.length, 2);

  await api(`/api/murph/${slow.body.id}`, { method: "DELETE" });
  const remaining = await api("/api/murph");
  assert.equal(remaining.body.length, 1);
});

test("persists and clears an in-progress draft", async () => {
  const draft = { localId: "abc", name: "Lower A", exercises: [] };
  const saved = await api("/api/draft", { method: "PUT", body: JSON.stringify(draft) });
  assert.equal(saved.body.payload.name, "Lower A");
  const loaded = await api("/api/draft");
  assert.equal(loaded.body.payload.localId, "abc");
  await api("/api/draft", { method: "DELETE" });
  const cleared = await api("/api/draft");
  assert.equal(cleared.body, null);
});
