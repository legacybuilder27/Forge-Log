import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dbPath = process.env.DATABASE_PATH || join(root, "data", "forge-log.db");

mkdirSync(dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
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
`);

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

export function seedIfEmpty() {
  const exerciseCount = db.prepare("SELECT COUNT(*) AS n FROM exercises").get().n;
  if (exerciseCount === 0) {
    const insertExercise = db.prepare(
      "INSERT INTO exercises (name, created_at) VALUES (?, ?)",
    );
    const insertTemplate = db.prepare(
      "INSERT INTO templates (name, sort_order) VALUES (?, ?)",
    );
    const insertTemplateExercise = db.prepare(
      "INSERT INTO template_exercises (template_id, exercise_id, sort_order) VALUES (?, ?, ?)",
    );
    const names = new Set();
    for (const template of SEED_TEMPLATES) {
      for (const name of template.exercises) names.add(name);
    }
    const created = nowIso();
    for (const name of names) insertExercise.run(name, created);

    const exerciseId = db.prepare("SELECT id FROM exercises WHERE name = ?");
    SEED_TEMPLATES.forEach((template, index) => {
      const result = insertTemplate.run(template.name, index);
      const templateId = Number(result.lastInsertRowid);
      template.exercises.forEach((name, exerciseIndex) => {
        const row = exerciseId.get(name);
        insertTemplateExercise.run(templateId, row.id, exerciseIndex);
      });
    });
  }

  const presetCount = db.prepare("SELECT COUNT(*) AS n FROM substance_presets").get().n;
  if (presetCount === 0) {
    const insertPreset = db.prepare(
      "INSERT INTO substance_presets (name, default_unit, sort_order) VALUES (?, ?, ?)",
    );
    SEED_PRESETS.forEach((preset, index) => {
      insertPreset.run(preset.name, preset.default_unit, index);
    });
  }

  const setting = db.prepare("SELECT value FROM settings WHERE key = ?");
  if (!setting.get("restAutoStart")) {
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(
      "restAutoStart",
      "true",
    );
  }
  if (!setting.get("weightUnit")) {
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(
      "weightUnit",
      "lb",
    );
  }
}

export function withTransaction(fn) {
  db.exec("BEGIN");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function getExerciseByName(name) {
  return db.prepare("SELECT * FROM exercises WHERE name = ?").get(name);
}

export function ensureExercise(name) {
  const trimmed = String(name || "").trim();
  if (!trimmed) throw new Error("Exercise name is required");
  const existing = getExerciseByName(trimmed);
  if (existing) return existing;
  const result = db
    .prepare("INSERT INTO exercises (name, created_at) VALUES (?, ?)")
    .run(trimmed, nowIso());
  return db.prepare("SELECT * FROM exercises WHERE id = ?").get(result.lastInsertRowid);
}

export function listExercises() {
  return db.prepare("SELECT * FROM exercises ORDER BY name COLLATE NOCASE").all();
}

export function listTemplates() {
  const templates = db
    .prepare("SELECT * FROM templates ORDER BY sort_order, id")
    .all();
  const items = db
    .prepare(
      `SELECT te.id, te.template_id, te.exercise_id, te.sort_order, e.name
       FROM template_exercises te
       JOIN exercises e ON e.id = te.exercise_id
       ORDER BY te.sort_order, te.id`,
    )
    .all();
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

export function getWorkout(id) {
  const workout = db.prepare("SELECT * FROM workouts WHERE id = ?").get(id);
  if (!workout) return null;
  const exercises = db
    .prepare(
      "SELECT * FROM workout_exercises WHERE workout_id = ? ORDER BY sort_order, id",
    )
    .all(id);
  const setStmt = db.prepare(
    "SELECT * FROM sets WHERE workout_exercise_id = ? ORDER BY set_number, id",
  );
  return {
    ...workout,
    exercises: exercises.map((exercise) => ({
      ...exercise,
      sets: setStmt.all(exercise.id).map((set) => ({
        ...set,
        completed: Boolean(set.completed),
      })),
    })),
  };
}

export function listWorkouts({ status } = {}) {
  const rows = status
    ? db
        .prepare(
          "SELECT * FROM workouts WHERE status = ? ORDER BY COALESCE(completed_at, started_at) DESC, id DESC",
        )
        .all(status)
    : db
        .prepare(
          "SELECT * FROM workouts ORDER BY COALESCE(completed_at, started_at) DESC, id DESC",
        )
        .all();
  return rows.map((row) => getWorkout(row.id));
}

export function saveWorkout(payload, existingId = null) {
  return withTransaction(() => {
    const name = String(payload.name || "Workout").trim() || "Workout";
    const startedAt = payload.startedAt || payload.started_at || nowIso();
    const completedAt =
      payload.completedAt || payload.completed_at || nowIso();
    const notes = String(payload.notes || "");
    const status = payload.status || "completed";
    let workoutId = existingId;

    if (workoutId) {
      const current = db.prepare("SELECT id FROM workouts WHERE id = ?").get(workoutId);
      if (!current) throw new Error("Workout not found");
      db.prepare(
        `UPDATE workouts
         SET name = ?, started_at = ?, completed_at = ?, notes = ?, status = ?
         WHERE id = ?`,
      ).run(name, startedAt, completedAt, notes, status, workoutId);
      db.prepare("DELETE FROM workout_exercises WHERE workout_id = ?").run(workoutId);
    } else {
      const result = db
        .prepare(
          `INSERT INTO workouts (name, started_at, completed_at, notes, status)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(name, startedAt, completedAt, notes, status);
      workoutId = Number(result.lastInsertRowid);
    }

    const insertExercise = db.prepare(
      `INSERT INTO workout_exercises (workout_id, exercise_id, name, sort_order, notes)
       VALUES (?, ?, ?, ?, ?)`,
    );
    const insertSet = db.prepare(
      `INSERT INTO sets (workout_exercise_id, set_number, weight, reps, completed)
       VALUES (?, ?, ?, ?, ?)`,
    );

    (payload.exercises || []).forEach((exercise, index) => {
      const library = exercise.exerciseId
        ? db.prepare("SELECT * FROM exercises WHERE id = ?").get(exercise.exerciseId)
        : ensureExercise(exercise.name);
      const exerciseName = String(exercise.name || library?.name || "Exercise").trim();
      const result = insertExercise.run(
        workoutId,
        library?.id ?? null,
        exerciseName,
        index,
        String(exercise.notes || ""),
      );
      const workoutExerciseId = Number(result.lastInsertRowid);
      (exercise.sets || []).forEach((set, setIndex) => {
        insertSet.run(
          workoutExerciseId,
          setIndex + 1,
          set.weight === "" || set.weight == null ? null : Number(set.weight),
          set.reps === "" || set.reps == null ? null : Number(set.reps),
          set.completed ? 1 : 0,
        );
      });
    });

    return getWorkout(workoutId);
  });
}

export function previousSetsForExercise(exerciseId, excludeWorkoutId = null) {
  const exercise = db.prepare("SELECT * FROM exercises WHERE id = ?").get(exerciseId);
  if (!exercise) return [];
  const workout = excludeWorkoutId
    ? db
        .prepare(
          `SELECT w.id
           FROM workouts w
           JOIN workout_exercises we ON we.workout_id = w.id
           WHERE w.status = 'completed'
             AND w.id != ?
             AND (we.exercise_id = ? OR we.name = ?)
           ORDER BY COALESCE(w.completed_at, w.started_at) DESC, w.id DESC
           LIMIT 1`,
        )
        .get(excludeWorkoutId, exerciseId, exercise.name)
    : db
        .prepare(
          `SELECT w.id
           FROM workouts w
           JOIN workout_exercises we ON we.workout_id = w.id
           WHERE w.status = 'completed'
             AND (we.exercise_id = ? OR we.name = ?)
           ORDER BY COALESCE(w.completed_at, w.started_at) DESC, w.id DESC
           LIMIT 1`,
        )
        .get(exerciseId, exercise.name);
  if (!workout) return [];
  const workoutExercise = db
    .prepare(
      `SELECT id FROM workout_exercises
       WHERE workout_id = ? AND (exercise_id = ? OR name = ?)
       ORDER BY sort_order, id LIMIT 1`,
    )
    .get(workout.id, exerciseId, exercise.name);
  if (!workoutExercise) return [];
  return db
    .prepare(
      "SELECT set_number, weight, reps, completed FROM sets WHERE workout_exercise_id = ? ORDER BY set_number, id",
    )
    .all(workoutExercise.id)
    .map((set) => ({ ...set, completed: Boolean(set.completed) }));
}

export function exerciseHistory(exerciseId) {
  const exercise = db.prepare("SELECT * FROM exercises WHERE id = ?").get(exerciseId);
  if (!exercise) return null;
  const sessions = db
    .prepare(
      `SELECT w.id AS workout_id, w.name AS workout_name, w.completed_at, w.started_at,
              we.id AS workout_exercise_id, we.notes
       FROM workout_exercises we
       JOIN workouts w ON w.id = we.workout_id
       WHERE w.status = 'completed' AND (we.exercise_id = ? OR we.name = ?)
       ORDER BY COALESCE(w.completed_at, w.started_at) DESC, w.id DESC`,
    )
    .all(exerciseId, exercise.name);

  const setStmt = db.prepare(
    "SELECT set_number, weight, reps, completed FROM sets WHERE workout_exercise_id = ? ORDER BY set_number, id",
  );

  const detailed = sessions.map((session) => {
    const sets = setStmt.all(session.workout_exercise_id).map((set) => ({
      ...set,
      completed: Boolean(set.completed),
    }));
    const completedSets = sets.filter((set) => set.completed && set.weight != null);
    const topSet = completedSets.reduce((best, set) => {
      if (!best) return set;
      if ((set.weight ?? 0) > (best.weight ?? 0)) return set;
      if ((set.weight ?? 0) === (best.weight ?? 0) && (set.reps ?? 0) > (best.reps ?? 0)) {
        return set;
      }
      return best;
    }, null);
    return {
      workoutId: session.workout_id,
      workoutName: session.workout_name,
      date: session.completed_at || session.started_at,
      notes: session.notes,
      sets,
      topSet,
    };
  });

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

export function listPresets() {
  return db
    .prepare("SELECT * FROM substance_presets ORDER BY sort_order, id")
    .all();
}

export function listInjections() {
  return db
    .prepare("SELECT * FROM injections ORDER BY injected_at DESC, id DESC")
    .all();
}

export function getSettings() {
  const rows = db.prepare("SELECT key, value FROM settings").all();
  return Object.fromEntries(rows.map((row) => [row.key, row.value]));
}

export function setSetting(key, value) {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, String(value));
}

export function getDraft() {
  const row = db.prepare("SELECT payload, updated_at FROM drafts WHERE id = 1").get();
  if (!row) return null;
  try {
    return { payload: JSON.parse(row.payload), updatedAt: row.updated_at };
  } catch {
    return null;
  }
}

export function saveDraft(payload) {
  const updatedAt = nowIso();
  db.prepare(
    `INSERT INTO drafts (id, payload, updated_at) VALUES (1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
  ).run(JSON.stringify(payload), updatedAt);
  return { payload, updatedAt };
}

export function clearDraft() {
  db.prepare("DELETE FROM drafts WHERE id = 1").run();
}

export { dbPath };
