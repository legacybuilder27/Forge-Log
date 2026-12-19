import express from "express";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  clearDraft,
  createInjection,
  createPreset,
  createTemplate,
  deleteExercise,
  deleteInjection,
  deleteMurph,
  deletePreset,
  deleteTemplate,
  deleteWorkout,
  ensureDbReady,
  ensureExercise,
  exerciseHistory,
  exerciseUsedInTemplates,
  getDraft,
  getExercise,
  getInjection,
  getMurph,
  getPreset,
  getSettings,
  getTemplate,
  getWorkout,
  listExercises,
  listInjections,
  listMurph,
  listPresets,
  listTemplates,
  listWorkouts,
  murphPrs,
  previousSetsForExercise,
  renameExercise,
  reorderTemplates,
  repeatDayInjections,
  repeatLastInjection,
  saveDraft,
  saveMurph,
  saveWorkout,
  setSetting,
  updateInjection,
  updatePreset,
  updateTemplate,
} from "./db.js";
import {
  clearSessionCookie,
  createSessionCookie,
  isUnlocked,
  pinEnabled,
  pinsMatch,
  requireUnlock,
} from "./auth.js";
import { fullJson, injectionsCsv, murphCsv, setsCsv, workoutsCsv } from "./export.js";

const app = express();
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");

const parseJson = express.json({ limit: "2mb" });
app.use((req, res, next) => {
  // Vercel may already parse JSON onto req.body before Express runs.
  if (req.body !== undefined) return next();
  parseJson(req, res, next);
});

app.use(async (req, res, next) => {
  try {
    if (req.path.startsWith("/api/")) await ensureDbReady();
    next();
  } catch (error) {
    next(error);
  }
});

app.use(requireUnlock);

function sendError(res, status, message) {
  res.status(status).json({ error: message });
}

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/auth/status", (req, res) => {
  res.json({
    pinRequired: pinEnabled(),
    unlocked: isUnlocked(req),
  });
});

app.post("/api/auth/unlock", (req, res) => {
  if (!pinEnabled()) {
    return res.json({ pinRequired: false, unlocked: true });
  }
  if (!pinsMatch(req.body?.pin)) {
    return sendError(res, 401, "Incorrect PIN");
  }
  res.setHeader("Set-Cookie", createSessionCookie());
  res.json({ pinRequired: true, unlocked: true });
});

app.post("/api/auth/lock", (_req, res) => {
  res.setHeader("Set-Cookie", clearSessionCookie());
  res.json({ pinRequired: pinEnabled(), unlocked: !pinEnabled() });
});

app.get("/api/bootstrap", asyncHandler(async (_req, res) => {
  res.json({
    exercises: await listExercises(),
    templates: await listTemplates(),
    presets: await listPresets(),
    settings: await getSettings(),
    draft: await getDraft(),
    recentWorkouts: (await listWorkouts({ status: "completed" })).slice(0, 8),
    lastInjection: (await listInjections())[0] || null,
  });
}));

app.get("/api/exercises", asyncHandler(async (_req, res) => {
  res.json(await listExercises());
}));

app.post("/api/exercises", asyncHandler(async (req, res) => {
  try {
    res.status(201).json(await ensureExercise(req.body?.name));
  } catch (error) {
    sendError(res, 400, error.message);
  }
}));

app.patch("/api/exercises/:id", asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const name = String(req.body?.name || "").trim();
  if (!id) return sendError(res, 400, "Invalid exercise id");
  if (!name) return sendError(res, 400, "Exercise name is required");
  const current = await getExercise(id);
  if (!current) return sendError(res, 404, "Exercise not found");
  try {
    res.json(await renameExercise(id, name));
  } catch {
    sendError(res, 400, "An exercise with that name already exists");
  }
}));

app.delete("/api/exercises/:id", asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid exercise id");
  if (await exerciseUsedInTemplates(id)) {
    return sendError(res, 400, "Remove this exercise from templates before deleting it");
  }
  await deleteExercise(id);
  res.json({ ok: true });
}));

app.get("/api/exercises/:id/previous", asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid exercise id");
  const exclude = parseId(req.query.excludeWorkoutId);
  res.json(await previousSetsForExercise(id, exclude));
}));

app.get("/api/exercises/:id/history", asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid exercise id");
  const history = await exerciseHistory(id);
  if (!history) return sendError(res, 404, "Exercise not found");
  res.json(history);
}));

app.get("/api/templates", asyncHandler(async (_req, res) => {
  res.json(await listTemplates());
}));

app.post("/api/templates", asyncHandler(async (req, res) => {
  const name = String(req.body?.name || "").trim();
  if (!name) return sendError(res, 400, "Template name is required");
  const exercises = Array.isArray(req.body?.exercises) ? req.body.exercises : [];
  res.status(201).json(await createTemplate(name, exercises));
}));

app.patch("/api/templates/:id", asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid template id");
  const current = await getTemplate(id);
  if (!current) return sendError(res, 404, "Template not found");
  try {
    res.json(await updateTemplate(id, req.body || {}));
  } catch (error) {
    sendError(res, 400, error.message);
  }
}));

app.put("/api/templates/reorder", asyncHandler(async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : [];
  res.json(await reorderTemplates(ids));
}));

app.delete("/api/templates/:id", asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid template id");
  await deleteTemplate(id);
  res.json({ ok: true });
}));

app.get("/api/workouts", asyncHandler(async (req, res) => {
  const status = req.query.status ? String(req.query.status) : "completed";
  res.json(await listWorkouts({ status }));
}));

app.get("/api/workouts/:id", asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid workout id");
  const workout = await getWorkout(id);
  if (!workout) return sendError(res, 404, "Workout not found");
  res.json(workout);
}));

app.post("/api/workouts", asyncHandler(async (req, res) => {
  try {
    const workout = await saveWorkout(req.body || {});
    if ((req.body?.status || "completed") === "completed") await clearDraft();
    res.status(201).json(workout);
  } catch (error) {
    sendError(res, 400, error.message);
  }
}));

app.patch("/api/workouts/:id", asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid workout id");
  try {
    res.json(await saveWorkout(req.body || {}, id));
  } catch (error) {
    sendError(res, error.message === "Workout not found" ? 404 : 400, error.message);
  }
}));

app.delete("/api/workouts/:id", asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid workout id");
  await deleteWorkout(id);
  res.json({ ok: true });
}));

app.get("/api/presets", asyncHandler(async (_req, res) => {
  res.json(await listPresets());
}));

app.post("/api/presets", asyncHandler(async (req, res) => {
  const name = String(req.body?.name || "").trim();
  const defaultUnit = String(req.body?.default_unit || req.body?.defaultUnit || "mg");
  if (!name) return sendError(res, 400, "Substance name is required");
  try {
    res.status(201).json(await createPreset(name, defaultUnit));
  } catch {
    sendError(res, 400, "That substance preset already exists");
  }
}));

app.patch("/api/presets/:id", asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid preset id");
  const current = await getPreset(id);
  if (!current) return sendError(res, 404, "Preset not found");
  const name = req.body?.name != null ? String(req.body.name).trim() : current.name;
  const defaultUnit =
    req.body?.default_unit || req.body?.defaultUnit || current.default_unit;
  if (!name) return sendError(res, 400, "Substance name is required");
  try {
    res.json(await updatePreset(id, name, defaultUnit));
  } catch {
    sendError(res, 400, "That substance preset already exists");
  }
}));

app.delete("/api/presets/:id", asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid preset id");
  await deletePreset(id);
  res.json({ ok: true });
}));

app.get("/api/injections", asyncHandler(async (_req, res) => {
  res.json(await listInjections());
}));

app.post("/api/injections", asyncHandler(async (req, res) => {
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
  res.status(201).json(
    await createInjection({ injectedAt, substance, dose, unit, injectionType, notes }),
  );
}));

app.patch("/api/injections/:id", asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid injection id");
  const current = await getInjection(id);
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
  res.json(
    await updateInjection(id, {
      injectedAt,
      substance,
      dose,
      unit,
      injectionType,
      notes,
    }),
  );
}));

app.delete("/api/injections/:id", asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid injection id");
  await deleteInjection(id);
  res.json({ ok: true });
}));

app.post("/api/injections/repeat-last", asyncHandler(async (_req, res) => {
  try {
    res.status(201).json(await repeatLastInjection());
  } catch (error) {
    sendError(res, 400, error.message);
  }
}));

app.post("/api/injections/repeat-day", asyncHandler(async (_req, res) => {
  try {
    res.status(201).json(await repeatDayInjections());
  } catch (error) {
    sendError(res, 400, error.message);
  }
}));

app.get("/api/draft", asyncHandler(async (_req, res) => {
  res.json(await getDraft());
}));

app.put("/api/draft", asyncHandler(async (req, res) => {
  if (!req.body || typeof req.body !== "object") {
    return sendError(res, 400, "Draft payload is required");
  }
  res.json(await saveDraft(req.body));
}));

app.delete("/api/draft", asyncHandler(async (_req, res) => {
  await clearDraft();
  res.json({ ok: true });
}));

app.get("/api/murph", asyncHandler(async (_req, res) => {
  res.json(await listMurph());
}));

app.get("/api/murph/prs", asyncHandler(async (_req, res) => {
  res.json(await murphPrs());
}));

app.get("/api/murph/:id", asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid Murph id");
  const murph = await getMurph(id);
  if (!murph) return sendError(res, 404, "Murph workout not found");
  res.json(murph);
}));

app.post("/api/murph", asyncHandler(async (req, res) => {
  try {
    res.status(201).json(await saveMurph(req.body || {}));
  } catch (error) {
    sendError(res, 400, error.message);
  }
}));

app.patch("/api/murph/:id", asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid Murph id");
  try {
    res.json(await saveMurph(req.body || {}, id));
  } catch (error) {
    sendError(res, error.message === "Murph workout not found" ? 404 : 400, error.message);
  }
}));

app.delete("/api/murph/:id", asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return sendError(res, 400, "Invalid Murph id");
  await deleteMurph(id);
  res.json({ ok: true });
}));

app.get("/api/settings", asyncHandler(async (_req, res) => {
  res.json(await getSettings());
}));

app.put("/api/settings", asyncHandler(async (req, res) => {
  for (const [key, value] of Object.entries(req.body || {})) {
    await setSetting(key, value);
  }
  res.json(await getSettings());
}));

app.get("/api/export", asyncHandler(async (req, res) => {
  const format = String(req.query.format || "json");
  const kind = String(req.query.kind || "all");
  const workouts = await listWorkouts({ status: "completed" });
  const injections = await listInjections();
  const murphs = await listMurph();

  if (format === "csv") {
    let body = "";
    let filename = "lincoln-log.csv";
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
      filename = "lincoln-log.csv";
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.send(body);
  }

  const payload = fullJson({
    workouts,
    injections,
    murphs,
    templates: await listTemplates(),
    exercises: await listExercises(),
    presets: await listPresets(),
  });
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="lincoln-log.json"');
  res.send(payload);
}));

if (existsSync(dist)) {
  app.use(express.static(dist));
  app.use((req, res, next) => {
    if (req.path.startsWith("/api/")) return next();
    res.sendFile(join(dist, "index.html"));
  });
}

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: "Server error" });
});

export default app;
