import express from "express";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  clearDraft,
  db,
  ensureExercise,
  exerciseHistory,
  getDraft,
  getSettings,
  getWorkout,
  listExercises,
  listInjections,
  listPresets,
  listTemplates,
  listWorkouts,
  listMurph,
  murphPrs,
  previousSetsForExercise,
  saveDraft,
  saveMurph,
  saveWorkout,
  seedIfEmpty,
  setSetting,
  deleteMurph,
  getMurph,
  withTransaction,
} from "./db.js";
import { fullJson, injectionsCsv, murphCsv, setsCsv, workoutsCsv } from "./export.js";

seedIfEmpty();

const app = express();
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const port = Number(process.env.PORT || 8080);

app.use(express.json({ limit: "2mb" }));

function sendError(res, status, message) {
  res.status(status).json({ error: message });
}

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/bootstrap", (_req, res) => {
  res.json({
    exercises: listExercises(),
    templates: listTemplates(),
    presets: listPresets(),
    settings: getSettings(),
    draft: getDraft(),
    recentWorkouts: listWorkouts({ status: "completed" }).slice(0, 8),
    lastInjection: listInjections()[0] || null,
  });
});

app.get("/api/exercises", (_req, res) => {
  res.json(listExercises());
});

app.post("/api/exercises", (req, res) => {
  try {
    res.status(201).json(ensureExercise(req.body?.name));
  } catch (error) {
    sendError(res, 400, error.message);
  }
});

app.patch("/api/exercises/:id", (req, res) => {
  const id = parseId(req.params.id);
  const name = String(req.body?.name || "").trim();
  if (!id) return sendError(res, 400, "Invalid exercise id");
  if (!name) return sendError(res, 400, "Exercise name is required");
  const current = db.prepare("SELECT * FROM exercises WHERE id = ?").get(id);
  if (!current) return sendError(res, 404, "Exercise not found");
  try {
    db.prepare("UPDATE exercises SET name = ? WHERE id = ?").run(name, id);
    db.prepare(
      "UPDATE workout_exercises SET name = ? WHERE exercise_id = ?",
    ).run(name, id);
    res.json(db.prepare("SELECT * FROM exercises WHERE id = ?").get(id));
  } catch {
    sendError(res, 400, "An exercise with that name already exists");
  }
});

app.delete("/api/exercises/:id", (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid exercise id");
  const used = db
    .prepare("SELECT COUNT(*) AS n FROM template_exercises WHERE exercise_id = ?")
    .get(id).n;
  if (used) {
    return sendError(res, 400, "Remove this exercise from templates before deleting it");
  }
  db.prepare("UPDATE workout_exercises SET exercise_id = NULL WHERE exercise_id = ?").run(id);
  db.prepare("DELETE FROM exercises WHERE id = ?").run(id);
  res.json({ ok: true });
});

app.get("/api/exercises/:id/previous", (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid exercise id");
  const exclude = parseId(req.query.excludeWorkoutId);
  res.json(previousSetsForExercise(id, exclude));
});

app.get("/api/exercises/:id/history", (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid exercise id");
  const history = exerciseHistory(id);
  if (!history) return sendError(res, 404, "Exercise not found");
  res.json(history);
});

app.get("/api/templates", (_req, res) => {
  res.json(listTemplates());
});

app.post("/api/templates", (req, res) => {
  const name = String(req.body?.name || "").trim();
  if (!name) return sendError(res, 400, "Template name is required");
  const max = db.prepare("SELECT COALESCE(MAX(sort_order), -1) AS n FROM templates").get().n;
  const result = db
    .prepare("INSERT INTO templates (name, sort_order) VALUES (?, ?)")
    .run(name, max + 1);
  const templateId = Number(result.lastInsertRowid);
  const exercises = Array.isArray(req.body?.exercises) ? req.body.exercises : [];
  const insert = db.prepare(
    "INSERT INTO template_exercises (template_id, exercise_id, sort_order) VALUES (?, ?, ?)",
  );
  exercises.forEach((item, index) => {
    const exercise = item.exerciseId
      ? db.prepare("SELECT * FROM exercises WHERE id = ?").get(item.exerciseId)
      : ensureExercise(item.name);
    if (exercise) insert.run(templateId, exercise.id, index);
  });
  res.status(201).json(listTemplates().find((template) => template.id === templateId));
});

app.patch("/api/templates/:id", (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid template id");
  const current = db.prepare("SELECT * FROM templates WHERE id = ?").get(id);
  if (!current) return sendError(res, 404, "Template not found");
  try {
    withTransaction(() => {
      if (req.body?.name != null) {
        const name = String(req.body.name).trim();
        if (!name) throw new Error("Template name is required");
        db.prepare("UPDATE templates SET name = ? WHERE id = ?").run(name, id);
      }
      if (Array.isArray(req.body?.exercises)) {
        db.prepare("DELETE FROM template_exercises WHERE template_id = ?").run(id);
        const insert = db.prepare(
          "INSERT INTO template_exercises (template_id, exercise_id, sort_order) VALUES (?, ?, ?)",
        );
        req.body.exercises.forEach((item, index) => {
          const exercise = item.exerciseId
            ? db.prepare("SELECT * FROM exercises WHERE id = ?").get(item.exerciseId)
            : ensureExercise(item.name);
          if (exercise) insert.run(id, exercise.id, index);
        });
      }
    });
    res.json(listTemplates().find((template) => template.id === id));
  } catch (error) {
    sendError(res, 400, error.message);
  }
});

app.put("/api/templates/reorder", (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : [];
  withTransaction(() => {
    ids.forEach((id, index) => {
      db.prepare("UPDATE templates SET sort_order = ? WHERE id = ?").run(index, id);
    });
  });
  res.json(listTemplates());
});

app.delete("/api/templates/:id", (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid template id");
  db.prepare("DELETE FROM templates WHERE id = ?").run(id);
  res.json({ ok: true });
});

app.get("/api/workouts", (req, res) => {
  const status = req.query.status ? String(req.query.status) : "completed";
  res.json(listWorkouts({ status }));
});

app.get("/api/workouts/:id", (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid workout id");
  const workout = getWorkout(id);
  if (!workout) return sendError(res, 404, "Workout not found");
  res.json(workout);
});

app.post("/api/workouts", (req, res) => {
  try {
    const workout = saveWorkout(req.body || {});
    if ((req.body?.status || "completed") === "completed") clearDraft();
    res.status(201).json(workout);
  } catch (error) {
    sendError(res, 400, error.message);
  }
});

app.patch("/api/workouts/:id", (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid workout id");
  try {
    res.json(saveWorkout(req.body || {}, id));
  } catch (error) {
    sendError(res, error.message === "Workout not found" ? 404 : 400, error.message);
  }
});

app.delete("/api/workouts/:id", (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid workout id");
  db.prepare("DELETE FROM workouts WHERE id = ?").run(id);
  res.json({ ok: true });
});

app.get("/api/presets", (_req, res) => {
  res.json(listPresets());
});

app.post("/api/presets", (req, res) => {
  const name = String(req.body?.name || "").trim();
  const defaultUnit = String(req.body?.default_unit || req.body?.defaultUnit || "mg");
  if (!name) return sendError(res, 400, "Substance name is required");
  const max = db
    .prepare("SELECT COALESCE(MAX(sort_order), -1) AS n FROM substance_presets")
    .get().n;
  try {
    const result = db
      .prepare(
        "INSERT INTO substance_presets (name, default_unit, sort_order) VALUES (?, ?, ?)",
      )
      .run(name, defaultUnit, max + 1);
    res.status(201).json(
      db.prepare("SELECT * FROM substance_presets WHERE id = ?").get(result.lastInsertRowid),
    );
  } catch {
    sendError(res, 400, "That substance preset already exists");
  }
});

app.patch("/api/presets/:id", (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid preset id");
  const current = db.prepare("SELECT * FROM substance_presets WHERE id = ?").get(id);
  if (!current) return sendError(res, 404, "Preset not found");
  const name = req.body?.name != null ? String(req.body.name).trim() : current.name;
  const defaultUnit =
    req.body?.default_unit || req.body?.defaultUnit || current.default_unit;
  if (!name) return sendError(res, 400, "Substance name is required");
  try {
    db.prepare(
      "UPDATE substance_presets SET name = ?, default_unit = ? WHERE id = ?",
    ).run(name, defaultUnit, id);
    res.json(db.prepare("SELECT * FROM substance_presets WHERE id = ?").get(id));
  } catch {
    sendError(res, 400, "That substance preset already exists");
  }
});

app.delete("/api/presets/:id", (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid preset id");
  db.prepare("DELETE FROM substance_presets WHERE id = ?").run(id);
  res.json({ ok: true });
});

app.get("/api/injections", (_req, res) => {
  res.json(listInjections());
});

app.post("/api/injections", (req, res) => {
  const injectedAt = req.body?.injected_at || req.body?.injectedAt;
  const substance = String(req.body?.substance || "").trim();
  const dose = Number(req.body?.dose);
  const unit = String(req.body?.unit || "").trim();
  const injectionType = String(
    req.body?.injection_type || req.body?.injectionType || "",
  ).trim();
  const notes = String(req.body?.notes || "");
  if (!injectedAt) return sendError(res, 400, "Date and time are required");
  if (!substance) return sendError(res, 400, "Substance is required");
  if (!Number.isFinite(dose)) return sendError(res, 400, "Dose must be a number");
  if (!unit) return sendError(res, 400, "Unit is required");
  if (!injectionType) return sendError(res, 400, "Injection type is required");
  const result = db
    .prepare(
      `INSERT INTO injections (injected_at, substance, dose, unit, injection_type, notes)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(injectedAt, substance, dose, unit, injectionType, notes);
  res.status(201).json(
    db.prepare("SELECT * FROM injections WHERE id = ?").get(result.lastInsertRowid),
  );
});

app.patch("/api/injections/:id", (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid injection id");
  const current = db.prepare("SELECT * FROM injections WHERE id = ?").get(id);
  if (!current) return sendError(res, 404, "Injection not found");
  const injectedAt =
    req.body?.injected_at || req.body?.injectedAt || current.injected_at;
  const substance = String(req.body?.substance ?? current.substance).trim();
  const dose = req.body?.dose == null ? current.dose : Number(req.body.dose);
  const unit = String(req.body?.unit ?? current.unit).trim();
  const injectionType = String(
    req.body?.injection_type || req.body?.injectionType || current.injection_type,
  ).trim();
  const notes = req.body?.notes == null ? current.notes : String(req.body.notes);
  if (!substance || !unit || !injectionType || !Number.isFinite(dose)) {
    return sendError(res, 400, "Invalid injection fields");
  }
  db.prepare(
    `UPDATE injections
     SET injected_at = ?, substance = ?, dose = ?, unit = ?, injection_type = ?, notes = ?
     WHERE id = ?`,
  ).run(injectedAt, substance, dose, unit, injectionType, notes, id);
  res.json(db.prepare("SELECT * FROM injections WHERE id = ?").get(id));
});

app.delete("/api/injections/:id", (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid injection id");
  db.prepare("DELETE FROM injections WHERE id = ?").run(id);
  res.json({ ok: true });
});

app.post("/api/injections/repeat-last", (_req, res) => {
  const last = listInjections()[0];
  if (!last) return sendError(res, 400, "No previous injection to repeat");
  const injectedAt = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO injections (injected_at, substance, dose, unit, injection_type, notes)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      injectedAt,
      last.substance,
      last.dose,
      last.unit,
      last.injection_type,
      last.notes,
    );
  res.status(201).json(
    db.prepare("SELECT * FROM injections WHERE id = ?").get(result.lastInsertRowid),
  );
});

app.post("/api/injections/repeat-day", (_req, res) => {
  const injections = listInjections();
  if (!injections.length) return sendError(res, 400, "No previous injections to repeat");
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
  const created = withTransaction(() =>
    sameDay
      .slice()
      .reverse()
      .map((item) => {
        const original = new Date(item.injected_at);
        const stamped = new Date(today);
        stamped.setHours(
          original.getHours(),
          original.getMinutes(),
          original.getSeconds(),
          0,
        );
        const result = db
          .prepare(
            `INSERT INTO injections (injected_at, substance, dose, unit, injection_type, notes)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .run(
            stamped.toISOString(),
            item.substance,
            item.dose,
            item.unit,
            item.injection_type,
            item.notes,
          );
        return db
          .prepare("SELECT * FROM injections WHERE id = ?")
          .get(result.lastInsertRowid);
      }),
  );
  res.status(201).json(created);
});

app.get("/api/draft", (_req, res) => {
  res.json(getDraft());
});

app.put("/api/draft", (req, res) => {
  if (!req.body || typeof req.body !== "object") {
    return sendError(res, 400, "Draft payload is required");
  }
  res.json(saveDraft(req.body));
});

app.delete("/api/draft", (_req, res) => {
  clearDraft();
  res.json({ ok: true });
});

app.get("/api/murph", (_req, res) => {
  res.json(listMurph());
});

app.get("/api/murph/prs", (_req, res) => {
  res.json(murphPrs());
});

app.get("/api/murph/:id", (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid Murph id");
  const murph = getMurph(id);
  if (!murph) return sendError(res, 404, "Murph workout not found");
  res.json(murph);
});

app.post("/api/murph", (req, res) => {
  try {
    res.status(201).json(saveMurph(req.body || {}));
  } catch (error) {
    sendError(res, 400, error.message);
  }
});

app.patch("/api/murph/:id", (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid Murph id");
  try {
    res.json(saveMurph(req.body || {}, id));
  } catch (error) {
    sendError(res, error.message === "Murph workout not found" ? 404 : 400, error.message);
  }
});

app.delete("/api/murph/:id", (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid Murph id");
  deleteMurph(id);
  res.json({ ok: true });
});

app.get("/api/settings", (_req, res) => {
  res.json(getSettings());
});

app.put("/api/settings", (req, res) => {
  for (const [key, value] of Object.entries(req.body || {})) {
    setSetting(key, value);
  }
  res.json(getSettings());
});

app.get("/api/export", (req, res) => {
  const format = String(req.query.format || "json");
  const kind = String(req.query.kind || "all");
  const workouts = listWorkouts({ status: "completed" });
  const injections = listInjections();
  const murphs = listMurph();

  if (format === "csv") {
    let body = "";
    let filename = "forge-log.csv";
    if (kind === "workouts") {
      body = workoutsCsv(workouts);
      filename = "workouts.csv";
    } else if (kind === "sets") {
      body = setsCsv(workouts);
      filename = "sets.csv";
    } else if (kind === "injections") {
      body = injectionsCsv(injections);
      filename = "injections.csv";
    } else if (kind === "murph") {
      body = murphCsv(murphs);
      filename = "murph.csv";
    } else {
      body = [
        "# Workouts",
        workoutsCsv(workouts).trimEnd(),
        "",
        "# Sets",
        setsCsv(workouts).trimEnd(),
        "",
        "# Injections",
        injectionsCsv(injections).trimEnd(),
        "",
        "# Murph",
        murphCsv(murphs).trimEnd(),
        "",
      ].join("\n");
      filename = "forge-log.csv";
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.send(body);
  }

  const payload = fullJson({
    workouts,
    injections,
    murphs,
    templates: listTemplates(),
    exercises: listExercises(),
    presets: listPresets(),
  });
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="forge-log.json"');
  res.send(payload);
});

if (existsSync(dist)) {
  app.use(express.static(dist));
  app.use((req, res, next) => {
    if (req.path.startsWith("/api/")) return next();
    res.sendFile(join(dist, "index.html"));
  });
}

app.listen(port, "0.0.0.0", () => {
  console.log(`Forge Log listening on http://0.0.0.0:${port}`);
});
