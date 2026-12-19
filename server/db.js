import { createClient } from "@libsql/client";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const localDbFile = join(root, "data", "forge.db");
const legacyDbFile = join(root, "data", "forge-log.db");

function resolveDatabaseUrl() {
  if (process.env.TURSO_DATABASE_URL) return process.env.TURSO_DATABASE_URL;
  if (process.env.DATABASE_PATH) {
    const path = process.env.DATABASE_PATH;
    return path.startsWith("file:") ? path : `file:${path}`;
  }
  mkdirSync(dirname(localDbFile), { recursive: true });
  if (!existsSync(localDbFile) && existsSync(legacyDbFile)) {
    copyFileSync(legacyDbFile, localDbFile);
  }
  return "file:./data/forge.db";
}

export const databaseUrl = resolveDatabaseUrl();

const client = createClient({
  url: databaseUrl,
  authToken: process.env.TURSO_AUTH_TOKEN,
});

const SCHEMA = `
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS exercises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS template_exercises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    template_id INTEGER NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
    exercise_id INTEGER NOT NULL REFERENCES exercises(id),
    sort_order INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS workouts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    started_at TEXT NOT NULL,
    completed_at TEXT,
    notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'completed'
  );

  CREATE TABLE IF NOT EXISTS workout_exercises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workout_id INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
    exercise_id INTEGER REFERENCES exercises(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL,
    notes TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS sets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workout_exercise_id INTEGER NOT NULL REFERENCES workout_exercises(id) ON DELETE CASCADE,
    set_number INTEGER NOT NULL,
    weight REAL,
    reps INTEGER,
    completed INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS substance_presets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    default_unit TEXT NOT NULL,
    sort_order INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS injections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    injected_at TEXT NOT NULL,
    substance TEXT NOT NULL,
    dose REAL NOT NULL,
    unit TEXT NOT NULL,
    injection_type TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS drafts (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS murph_workouts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    performed_at TEXT NOT NULL,
    total_ms INTEGER NOT NULL,
    mile1_ms INTEGER,
    calisthenics_ms INTEGER,
    mile2_ms INTEGER,
    vest_lb REAL NOT NULL DEFAULT 0,
    partition TEXT NOT NULL,
    rounds_completed INTEGER,
    pullups INTEGER NOT NULL,
    pushups INTEGER NOT NULL,
    squats INTEGER NOT NULL,
    pullup_target INTEGER NOT NULL DEFAULT 100,
    pushup_target INTEGER NOT NULL DEFAULT 200,
    squat_target INTEGER NOT NULL DEFAULT 300,
    notes TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'live'
  );
`;

const SEED_TEMPLATES = [
  {
    name: "Lower A",
    exercises: [
      "Barbell Back Squat",
      "Leg Press",
      "Leg Curls (seated)",
      "Lunges",
      "Romanian Deadlift",
    ],
  },
  {
    name: "Upper A",
    exercises: [
      "Bench Press",
      "Seated Cable Row",
      "Incline Bench (dumbbell)",
      "Side Lateral Raise",
      "Bicep Curl (barbell)",
      "Tricep Rope Pushdown",
    ],
  },
  {
    name: "Lower B",
    exercises: [
      "Deadlifts",
      "Barbell Back Squat",
      "Leg Press",
      "Leg Curls (seated)",
      "Lunges",
    ],
  },
  {
    name: "Upper B",
    exercises: [
      "Bench Press",
      "Pull-ups",
      "Overhead Press",
      "Bent Over Row (dumbbell)",
      "Dips",
      "Hammer Curls",
    ],
  },
];

const SEED_PRESETS = [
  { name: "Testosterone", default_unit: "mg" },
  { name: "Tirzapetide", default_unit: "mg" },
  { name: "GH", default_unit: "IU" },
  { name: "HCG", default_unit: "IU" },
];

function nowIso() {
  return new Date().toISOString();
}

function rowObject(row) {
  if (!row) return null;
  if (!Array.isArray(row)) return { ...row };
  return { ...row };
}

async function all(sql, args = [], executor = client) {
  const result = await executor.execute({ sql, args });
  return result.rows.map(rowObject);
}

async function get(sql, args = [], executor = client) {
  const rows = await all(sql, args, executor);
  return rows[0] || null;
}

async function run(sql, args = [], executor = client) {
  const result = await executor.execute({ sql, args });
  return {
    lastInsertRowid: Number(result.lastInsertRowid ?? 0),
    changes: result.rowsAffected ?? 0,
  };
}

let readyPromise = null;

async function initialize() {
  if (databaseUrl.startsWith("file:")) {
    mkdirSync(join(root, "data"), { recursive: true });
  }
  await client.executeMultiple(SCHEMA);
  await seedIfEmpty();
}

export function ensureDbReady() {
  if (!readyPromise) {
    readyPromise = initialize().catch((error) => {
      readyPromise = null;
      throw error;
    });
  }
  return readyPromise;
}

export async function seedIfEmpty() {
  const exerciseCount = (await get("SELECT COUNT(*) AS n FROM exercises")).n;
  if (Number(exerciseCount) === 0) {
    const names = new Set();
    for (const template of SEED_TEMPLATES) {
      for (const name of template.exercises) names.add(name);
    }
    const created = nowIso();
    for (const name of names) {
      await run("INSERT INTO exercises (name, created_at) VALUES (?, ?)", [name, created]);
    }
    for (const [index, template] of SEED_TEMPLATES.entries()) {
      const result = await run("INSERT INTO templates (name, sort_order) VALUES (?, ?)", [
        template.name,
        index,
      ]);
      for (const [exerciseIndex, name] of template.exercises.entries()) {
        const row = await get("SELECT id FROM exercises WHERE name = ?", [name]);
        await run(
          "INSERT INTO template_exercises (template_id, exercise_id, sort_order) VALUES (?, ?, ?)",
          [result.lastInsertRowid, row.id, exerciseIndex],
        );
      }
    }
  }

  const presetCount = (await get("SELECT COUNT(*) AS n FROM substance_presets")).n;
  if (Number(presetCount) === 0) {
    for (const [index, preset] of SEED_PRESETS.entries()) {
      await run(
        "INSERT INTO substance_presets (name, default_unit, sort_order) VALUES (?, ?, ?)",
        [preset.name, preset.default_unit, index],
      );
    }
  }

  if (!(await get("SELECT value FROM settings WHERE key = ?", ["restAutoStart"]))) {
    await run("INSERT INTO settings (key, value) VALUES (?, ?)", ["restAutoStart", "true"]);
  }
  if (!(await get("SELECT value FROM settings WHERE key = ?", ["weightUnit"]))) {
    await run("INSERT INTO settings (key, value) VALUES (?, ?)", ["weightUnit", "lb"]);
  }
}

export async function withTransaction(fn) {
  const tx = await client.transaction("write");
  try {
    const result = await fn({
      all: (sql, args = []) => all(sql, args, tx),
      get: (sql, args = []) => get(sql, args, tx),
      run: (sql, args = []) => run(sql, args, tx),
    });
    await tx.commit();
    return result;
  } catch (error) {
    await tx.rollback();
    throw error;
  }
}

export async function getExerciseByName(name) {
  return get("SELECT * FROM exercises WHERE name = ?", [name]);
}

export async function getExercise(id) {
  return get("SELECT * FROM exercises WHERE id = ?", [id]);
}

export async function ensureExercise(name) {
  const trimmed = String(name || "").trim();
  if (!trimmed) throw new Error("Exercise name is required");
  const existing = await getExerciseByName(trimmed);
  if (existing) return existing;
  const result = await run("INSERT INTO exercises (name, created_at) VALUES (?, ?)", [
    trimmed,
    nowIso(),
  ]);
  return get("SELECT * FROM exercises WHERE id = ?", [result.lastInsertRowid]);
}

export async function listExercises() {
  return all("SELECT * FROM exercises ORDER BY name COLLATE NOCASE");
}

export async function renameExercise(id, name) {
  await run("UPDATE exercises SET name = ? WHERE id = ?", [name, id]);
  await run("UPDATE workout_exercises SET name = ? WHERE exercise_id = ?", [name, id]);
  return getExercise(id);
}

export async function exerciseUsedInTemplates(id) {
  const row = await get(
    "SELECT COUNT(*) AS n FROM template_exercises WHERE exercise_id = ?",
    [id],
  );
  return Number(row.n) > 0;
}

export async function deleteExercise(id) {
  await run("UPDATE workout_exercises SET exercise_id = NULL WHERE exercise_id = ?", [id]);
  await run("DELETE FROM exercises WHERE id = ?", [id]);
}

export async function listTemplates() {
  const templates = await all("SELECT * FROM templates ORDER BY sort_order, id");
  const items = await all(
    `SELECT te.id, te.template_id, te.exercise_id, te.sort_order, e.name
     FROM template_exercises te
     JOIN exercises e ON e.id = te.exercise_id
     ORDER BY te.sort_order, te.id`,
  );
  return templates.map((template) => ({
    ...template,
    exercises: items
      .filter((item) => item.template_id === template.id)
      .map((item) => ({
        id: item.id,
        exerciseId: item.exercise_id,
        name: item.name,
        sortOrder: item.sort_order,
      })),
  }));
}

export async function getTemplate(id) {
  return get("SELECT * FROM templates WHERE id = ?", [id]);
}

export async function createTemplate(name, exercises = []) {
  const max = await get("SELECT COALESCE(MAX(sort_order), -1) AS n FROM templates");
  const result = await run("INSERT INTO templates (name, sort_order) VALUES (?, ?)", [
    name,
    Number(max.n) + 1,
  ]);
  for (const [index, item] of exercises.entries()) {
    const exercise = item.exerciseId
      ? await getExercise(item.exerciseId)
      : await ensureExercise(item.name);
    if (exercise) {
      await run(
        "INSERT INTO template_exercises (template_id, exercise_id, sort_order) VALUES (?, ?, ?)",
        [result.lastInsertRowid, exercise.id, index],
      );
    }
  }
  return (await listTemplates()).find((template) => template.id === result.lastInsertRowid);
}

export async function updateTemplate(id, payload) {
  return withTransaction(async (tx) => {
    if (payload?.name != null) {
      const name = String(payload.name).trim();
      if (!name) throw new Error("Template name is required");
      await tx.run("UPDATE templates SET name = ? WHERE id = ?", [name, id]);
    }
    if (Array.isArray(payload?.exercises)) {
      await tx.run("DELETE FROM template_exercises WHERE template_id = ?", [id]);
      for (const [index, item] of payload.exercises.entries()) {
        const exercise = item.exerciseId
          ? await tx.get("SELECT * FROM exercises WHERE id = ?", [item.exerciseId])
          : await ensureExercise(item.name);
        if (exercise) {
          await tx.run(
            "INSERT INTO template_exercises (template_id, exercise_id, sort_order) VALUES (?, ?, ?)",
            [id, exercise.id, index],
          );
        }
      }
    }
  }).then(async () => (await listTemplates()).find((template) => template.id === id));
}

export async function reorderTemplates(ids) {
  await withTransaction(async (tx) => {
    for (const [index, id] of ids.entries()) {
      await tx.run("UPDATE templates SET sort_order = ? WHERE id = ?", [index, id]);
    }
  });
  return listTemplates();
}

export async function deleteTemplate(id) {
  await run("DELETE FROM templates WHERE id = ?", [id]);
}

export async function getWorkout(id) {
  const workout = await get("SELECT * FROM workouts WHERE id = ?", [id]);
  if (!workout) return null;
  const exercises = await all(
    "SELECT * FROM workout_exercises WHERE workout_id = ? ORDER BY sort_order, id",
    [id],
  );
  const detailed = [];
  for (const exercise of exercises) {
    const sets = await all(
      "SELECT * FROM sets WHERE workout_exercise_id = ? ORDER BY set_number, id",
      [exercise.id],
    );
    detailed.push({
      ...exercise,
      sets: sets.map((set) => ({ ...set, completed: Boolean(set.completed) })),
    });
  }
  return { ...workout, exercises: detailed };
}

export async function listWorkouts({ status } = {}) {
  const rows = status
    ? await all(
        "SELECT * FROM workouts WHERE status = ? ORDER BY COALESCE(completed_at, started_at) DESC, id DESC",
        [status],
      )
    : await all(
        "SELECT * FROM workouts ORDER BY COALESCE(completed_at, started_at) DESC, id DESC",
      );
  const workouts = [];
  for (const row of rows) workouts.push(await getWorkout(row.id));
  return workouts;
}

export async function saveWorkout(payload, existingId = null) {
  return withTransaction(async (tx) => {
    const name = String(payload.name || "Workout").trim() || "Workout";
    const startedAt = payload.startedAt || payload.started_at || nowIso();
    const completedAt = payload.completedAt || payload.completed_at || nowIso();
    const notes = String(payload.notes || "");
    const status = payload.status || "completed";
    let workoutId = existingId;

    if (workoutId) {
      const current = await tx.get("SELECT id FROM workouts WHERE id = ?", [workoutId]);
      if (!current) throw new Error("Workout not found");
      await tx.run(
        `UPDATE workouts
         SET name = ?, started_at = ?, completed_at = ?, notes = ?, status = ?
         WHERE id = ?`,
        [name, startedAt, completedAt, notes, status, workoutId],
      );
      await tx.run("DELETE FROM workout_exercises WHERE workout_id = ?", [workoutId]);
    } else {
      const result = await tx.run(
        `INSERT INTO workouts (name, started_at, completed_at, notes, status)
         VALUES (?, ?, ?, ?, ?)`,
        [name, startedAt, completedAt, notes, status],
      );
      workoutId = result.lastInsertRowid;
    }

    for (const [index, exercise] of (payload.exercises || []).entries()) {
      const library = exercise.exerciseId
        ? await tx.get("SELECT * FROM exercises WHERE id = ?", [exercise.exerciseId])
        : await ensureExercise(exercise.name);
      const exerciseName = String(exercise.name || library?.name || "Exercise").trim();
      const result = await tx.run(
        `INSERT INTO workout_exercises (workout_id, exercise_id, name, sort_order, notes)
         VALUES (?, ?, ?, ?, ?)`,
        [workoutId, library?.id ?? null, exerciseName, index, String(exercise.notes || "")],
      );
      for (const [setIndex, set] of (exercise.sets || []).entries()) {
        await tx.run(
          `INSERT INTO sets (workout_exercise_id, set_number, weight, reps, completed)
           VALUES (?, ?, ?, ?, ?)`,
          [
            result.lastInsertRowid,
            setIndex + 1,
            set.weight === "" || set.weight == null ? null : Number(set.weight),
            set.reps === "" || set.reps == null ? null : Number(set.reps),
            set.completed ? 1 : 0,
          ],
        );
      }
    }

    return workoutId;
  }).then((workoutId) => getWorkout(workoutId));
}

export async function deleteWorkout(id) {
  await run("DELETE FROM workouts WHERE id = ?", [id]);
}

export async function previousSetsForExercise(exerciseId, excludeWorkoutId = null) {
  const exercise = await getExercise(exerciseId);
  if (!exercise) return [];
  const workout = excludeWorkoutId
    ? await get(
        `SELECT w.id
         FROM workouts w
         JOIN workout_exercises we ON we.workout_id = w.id
         WHERE w.status = 'completed'
           AND w.id != ?
           AND (we.exercise_id = ? OR we.name = ?)
         ORDER BY COALESCE(w.completed_at, w.started_at) DESC, w.id DESC
         LIMIT 1`,
        [excludeWorkoutId, exerciseId, exercise.name],
      )
    : await get(
        `SELECT w.id
         FROM workouts w
         JOIN workout_exercises we ON we.workout_id = w.id
         WHERE w.status = 'completed'
           AND (we.exercise_id = ? OR we.name = ?)
         ORDER BY COALESCE(w.completed_at, w.started_at) DESC, w.id DESC
         LIMIT 1`,
        [exerciseId, exercise.name],
      );
  if (!workout) return [];
  const workoutExercise = await get(
    `SELECT id FROM workout_exercises
     WHERE workout_id = ? AND (exercise_id = ? OR name = ?)
     ORDER BY sort_order, id LIMIT 1`,
    [workout.id, exerciseId, exercise.name],
  );
  if (!workoutExercise) return [];
  const sets = await all(
    "SELECT set_number, weight, reps, completed FROM sets WHERE workout_exercise_id = ? ORDER BY set_number, id",
    [workoutExercise.id],
  );
  return sets.map((set) => ({ ...set, completed: Boolean(set.completed) }));
}

export async function exerciseHistory(exerciseId) {
  const exercise = await getExercise(exerciseId);
  if (!exercise) return null;
  const sessions = await all(
    `SELECT w.id AS workout_id, w.name AS workout_name, w.completed_at, w.started_at,
            we.id AS workout_exercise_id, we.notes
     FROM workout_exercises we
     JOIN workouts w ON w.id = we.workout_id
     WHERE w.status = 'completed' AND (we.exercise_id = ? OR we.name = ?)
     ORDER BY COALESCE(w.completed_at, w.started_at) DESC, w.id DESC`,
    [exerciseId, exercise.name],
  );

  const detailed = [];
  for (const session of sessions) {
    const sets = (
      await all(
        "SELECT set_number, weight, reps, completed FROM sets WHERE workout_exercise_id = ? ORDER BY set_number, id",
        [session.workout_exercise_id],
      )
    ).map((set) => ({ ...set, completed: Boolean(set.completed) }));
    const completedSets = sets.filter((set) => set.completed && set.weight != null);
    const topSet = completedSets.reduce((best, set) => {
      if (!best) return set;
      if ((set.weight ?? 0) > (best.weight ?? 0)) return set;
      if ((set.weight ?? 0) === (best.weight ?? 0) && (set.reps ?? 0) > (best.reps ?? 0)) {
        return set;
      }
      return best;
    }, null);
    detailed.push({
      workoutId: session.workout_id,
      workoutName: session.workout_name,
      date: session.completed_at || session.started_at,
      notes: session.notes,
      sets,
      topSet,
    });
  }

  const topSets = detailed
    .filter((session) => session.topSet)
    .map((session) => ({
      date: session.date,
      workoutName: session.workoutName,
      weight: session.topSet.weight,
      reps: session.topSet.reps,
    }))
    .sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0) || (b.reps ?? 0) - (a.reps ?? 0));

  return { exercise, sessions: detailed, topSets };
}

export async function listPresets() {
  return all("SELECT * FROM substance_presets ORDER BY sort_order, id");
}

export async function getPreset(id) {
  return get("SELECT * FROM substance_presets WHERE id = ?", [id]);
}

export async function createPreset(name, defaultUnit) {
  const max = await get("SELECT COALESCE(MAX(sort_order), -1) AS n FROM substance_presets");
  const result = await run(
    "INSERT INTO substance_presets (name, default_unit, sort_order) VALUES (?, ?, ?)",
    [name, defaultUnit, Number(max.n) + 1],
  );
  return getPreset(result.lastInsertRowid);
}

export async function updatePreset(id, name, defaultUnit) {
  await run("UPDATE substance_presets SET name = ?, default_unit = ? WHERE id = ?", [
    name,
    defaultUnit,
    id,
  ]);
  return getPreset(id);
}

export async function deletePreset(id) {
  await run("DELETE FROM substance_presets WHERE id = ?", [id]);
}

export async function listInjections() {
  return all("SELECT * FROM injections ORDER BY injected_at DESC, id DESC");
}

export async function getInjection(id) {
  return get("SELECT * FROM injections WHERE id = ?", [id]);
}

export async function createInjection({ injectedAt, substance, dose, unit, injectionType, notes }) {
  const result = await run(
    `INSERT INTO injections (injected_at, substance, dose, unit, injection_type, notes)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [injectedAt, substance, dose, unit, injectionType, notes],
  );
  return getInjection(result.lastInsertRowid);
}

export async function updateInjection(id, fields) {
  await run(
    `UPDATE injections
     SET injected_at = ?, substance = ?, dose = ?, unit = ?, injection_type = ?, notes = ?
     WHERE id = ?`,
    [
      fields.injectedAt,
      fields.substance,
      fields.dose,
      fields.unit,
      fields.injectionType,
      fields.notes,
      id,
    ],
  );
  return getInjection(id);
}

export async function deleteInjection(id) {
  await run("DELETE FROM injections WHERE id = ?", [id]);
}

export async function repeatLastInjection() {
  const last = (await listInjections())[0];
  if (!last) throw new Error("No previous injection to repeat");
  return createInjection({
    injectedAt: new Date().toISOString(),
    substance: last.substance,
    dose: last.dose,
    unit: last.unit,
    injectionType: last.injection_type,
    notes: last.notes,
  });
}

export async function repeatDayInjections() {
  const injections = await listInjections();
  if (!injections.length) throw new Error("No previous injections to repeat");
  const latest = new Date(injections[0].injected_at);
  const sameDay = injections.filter((item) => {
    const date = new Date(item.injected_at);
    return (
      date.getFullYear() === latest.getFullYear() &&
      date.getMonth() === latest.getMonth() &&
      date.getDate() === latest.getDate()
    );
  });
  const today = new Date();
  return withTransaction(async (tx) => {
    const created = [];
    for (const item of sameDay.slice().reverse()) {
      const original = new Date(item.injected_at);
      const stamped = new Date(today);
      stamped.setHours(
        original.getHours(),
        original.getMinutes(),
        original.getSeconds(),
        0,
      );
      const result = await tx.run(
        `INSERT INTO injections (injected_at, substance, dose, unit, injection_type, notes)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          stamped.toISOString(),
          item.substance,
          item.dose,
          item.unit,
          item.injection_type,
          item.notes,
        ],
      );
      created.push(await tx.get("SELECT * FROM injections WHERE id = ?", [result.lastInsertRowid]));
    }
    return created;
  });
}

export async function getSettings() {
  const rows = await all("SELECT key, value FROM settings");
  return Object.fromEntries(rows.map((row) => [row.key, row.value]));
}

export async function setSetting(key, value) {
  await run(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, String(value)],
  );
}

export async function getDraft() {
  const row = await get("SELECT payload, updated_at FROM drafts WHERE id = 1");
  if (!row) return null;
  try {
    return { payload: JSON.parse(row.payload), updatedAt: row.updated_at };
  } catch {
    return null;
  }
}

export async function saveDraft(payload) {
  const updatedAt = nowIso();
  await run(
    `INSERT INTO drafts (id, payload, updated_at) VALUES (1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
    [JSON.stringify(payload), updatedAt],
  );
  return { payload, updatedAt };
}

export async function clearDraft() {
  await run("DELETE FROM drafts WHERE id = 1");
}

function normalizeMurph(payload, current = null) {
  const performedAt =
    payload.performedAt || payload.performed_at || current?.performed_at;
  const totalMs = Number(payload.totalMs ?? payload.total_ms ?? current?.total_ms);
  const vestLb = Number(payload.vestLb ?? payload.vest_lb ?? current?.vest_lb ?? 0);
  const partition = String(payload.partition ?? current?.partition ?? "straight").trim();
  const pullups = Number(payload.pullups ?? current?.pullups ?? 0);
  const pushups = Number(payload.pushups ?? current?.pushups ?? 0);
  const squats = Number(payload.squats ?? current?.squats ?? 0);
  const pullupTarget = Number(
    payload.pullupTarget ?? payload.pullup_target ?? current?.pullup_target ?? 100,
  );
  const pushupTarget = Number(
    payload.pushupTarget ?? payload.pushup_target ?? current?.pushup_target ?? 200,
  );
  const squatTarget = Number(
    payload.squatTarget ?? payload.squat_target ?? current?.squat_target ?? 300,
  );
  const roundsRaw =
    payload.roundsCompleted ?? payload.rounds_completed ?? current?.rounds_completed;
  const mile1 = payload.mile1Ms ?? payload.mile1_ms ?? current?.mile1_ms ?? null;
  const calisthenics =
    payload.calisthenicsMs ?? payload.calisthenics_ms ?? current?.calisthenics_ms ?? null;
  const mile2 = payload.mile2Ms ?? payload.mile2_ms ?? current?.mile2_ms ?? null;
  const notes = String(payload.notes ?? current?.notes ?? "");
  const source = String(payload.source ?? current?.source ?? "live");

  if (!performedAt) throw new Error("Date is required");
  if (!Number.isFinite(totalMs) || totalMs <= 0) {
    throw new Error("Total time is required");
  }
  if (!partition) throw new Error("Partition strategy is required");
  if (
    ![pullups, pushups, squats, vestLb, pullupTarget, pushupTarget, squatTarget].every(
      Number.isFinite,
    )
  ) {
    throw new Error("Murph numbers are invalid");
  }

  const optionalMs = (value) => {
    if (value === "" || value == null) return null;
    const number = Number(value);
    return Number.isFinite(number) ? Math.round(number) : null;
  };

  return {
    performedAt,
    totalMs: Math.round(totalMs),
    mile1Ms: optionalMs(mile1),
    calisthenicsMs: optionalMs(calisthenics),
    mile2Ms: optionalMs(mile2),
    vestLb,
    partition,
    roundsCompleted: roundsRaw === "" || roundsRaw == null ? null : Number(roundsRaw),
    pullups: Math.round(pullups),
    pushups: Math.round(pushups),
    squats: Math.round(squats),
    pullupTarget: Math.round(pullupTarget),
    pushupTarget: Math.round(pushupTarget),
    squatTarget: Math.round(squatTarget),
    notes,
    source,
  };
}

export async function listMurph() {
  return all("SELECT * FROM murph_workouts ORDER BY performed_at DESC, id DESC");
}

export async function getMurph(id) {
  return get("SELECT * FROM murph_workouts WHERE id = ?", [id]);
}

export async function saveMurph(payload, existingId = null) {
  if (existingId) {
    const current = await getMurph(existingId);
    if (!current) throw new Error("Murph workout not found");
    const next = normalizeMurph(payload, current);
    await run(
      `UPDATE murph_workouts SET
        performed_at = ?, total_ms = ?, mile1_ms = ?, calisthenics_ms = ?, mile2_ms = ?,
        vest_lb = ?, partition = ?, rounds_completed = ?, pullups = ?, pushups = ?, squats = ?,
        pullup_target = ?, pushup_target = ?, squat_target = ?, notes = ?, source = ?
       WHERE id = ?`,
      [
        next.performedAt,
        next.totalMs,
        next.mile1Ms,
        next.calisthenicsMs,
        next.mile2Ms,
        next.vestLb,
        next.partition,
        next.roundsCompleted,
        next.pullups,
        next.pushups,
        next.squats,
        next.pullupTarget,
        next.pushupTarget,
        next.squatTarget,
        next.notes,
        next.source,
        existingId,
      ],
    );
    return getMurph(existingId);
  }

  const next = normalizeMurph(payload);
  const result = await run(
    `INSERT INTO murph_workouts (
      performed_at, total_ms, mile1_ms, calisthenics_ms, mile2_ms, vest_lb, partition,
      rounds_completed, pullups, pushups, squats, pullup_target, pushup_target, squat_target,
      notes, source
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      next.performedAt,
      next.totalMs,
      next.mile1Ms,
      next.calisthenicsMs,
      next.mile2Ms,
      next.vestLb,
      next.partition,
      next.roundsCompleted,
      next.pullups,
      next.pushups,
      next.squats,
      next.pullupTarget,
      next.pushupTarget,
      next.squatTarget,
      next.notes,
      next.source,
    ],
  );
  return getMurph(result.lastInsertRowid);
}

export async function deleteMurph(id) {
  await run("DELETE FROM murph_workouts WHERE id = ?", [id]);
}

function fastest(rows) {
  return rows.reduce((best, row) => {
    if (!best || row.total_ms < best.total_ms) return row;
    return best;
  }, null);
}

export async function murphPrs() {
  const rows = await listMurph();
  return {
    fastestOverall: fastest(rows),
    fastestVest20: fastest(rows.filter((row) => Number(row.vest_lb) === 20)),
    fastestUnvested: fastest(rows.filter((row) => Number(row.vest_lb) === 0)),
  };
}

export { localDbFile as dbPath };
