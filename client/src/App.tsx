import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import MurphTab from "./MurphTab";
import PinLock from "./PinLock";
import {
  formatDay,
  formatWhen,
  fromLocalInputValue,
  loadLocalDraft,
  loadRestState,
  saveLocalDraft,
  saveRestState,
  toLocalInputValue,
  uid,
  type RestState,
} from "./storage";
import type {
  Bootstrap,
  DraftExercise,
  Exercise,
  Injection,
  Preset,
  Tab,
  Template,
  Workout,
  WorkoutDraft,
} from "./types";

const UNITS = ["mg", "mcg", "IU", "mL"];
const INJECTION_TYPES = ["Intramuscular", "Subcutaneous", "Intravenous"];
const REST_PRESETS = [
  { label: "60s", ms: 60_000 },
  { label: "90s", ms: 90_000 },
  { label: "2m", ms: 120_000 },
  { label: "3m", ms: 180_000 },
];

function emptySet() {
  return { key: uid(), weight: "", reps: "", completed: false };
}

function draftFromWorkout(workout: Workout, previousMap: Record<number, DraftExercise["previous"]>, editing = false): WorkoutDraft {
  return {
    localId: uid(),
    editingWorkoutId: editing ? workout.id : null,
    name: workout.name,
    startedAt: editing ? workout.started_at : new Date().toISOString(),
    notes: workout.notes || "",
    exercises: workout.exercises.map((exercise) => {
      const exerciseId = exercise.exercise_id ?? exercise.exerciseId ?? null;
      return {
        key: uid(),
        exerciseId,
        name: exercise.name,
        notes: exercise.notes || "",
        previous: exerciseId ? previousMap[exerciseId] || [] : [],
        sets: (exercise.sets.length ? exercise.sets : [emptySet(), emptySet(), emptySet()]).map((set) => ({
          key: uid(),
          weight: set.weight == null ? "" : String(set.weight),
          reps: set.reps == null ? "" : String(set.reps),
          completed: editing ? Boolean(set.completed) : false,
        })),
      };
    }),
  };
}

export default function App() {
  const [tab, setTab] = useState<Tab>("workout");
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [draft, setDraft] = useState<WorkoutDraft | null>(null);
  const [sessionOpen, setSessionOpen] = useState(false);
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [injections, setInjections] = useState<Injection[]>([]);
  const [authReady, setAuthReady] = useState(false);
  const [pinRequired, setPinRequired] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const saveTimer = useRef<number | null>(null);

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 1800);
  };

  const refresh = async () => {
    const data = await api.bootstrap();
    setBoot(data);
    setWorkouts(await api.workouts());
    setInjections(await api.injections());
    return data;
  };

  const loadApp = async () => {
    const data = await refresh();
    const local = loadLocalDraft();
    const remote = data.draft?.payload || null;
    const restored = local || remote;
    setDraft(restored);
    setSessionOpen(Boolean(restored));
  };

  useEffect(() => {
    (async () => {
      try {
        const status = await api.authStatus();
        setPinRequired(status.pinRequired);
        setUnlocked(status.unlocked);
        setAuthReady(true);
        if (status.unlocked) await loadApp();
      } catch (err) {
        setAuthReady(true);
        setError(err instanceof Error ? err.message : "Failed to load");
      }
    })();
  }, []);

  useEffect(() => {
    saveLocalDraft(draft);
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    if (!authReady || !unlocked) return;
    if (!draft) {
      api.clearDraft().catch(() => undefined);
      return;
    }
    saveTimer.current = window.setTimeout(() => {
      api.saveDraft(draft).catch(() => undefined);
    }, 250);
  }, [draft, authReady, unlocked]);

  const previousFor = async (exerciseIds: Array<number | null>, excludeWorkoutId?: number | null) => {
    const map: Record<number, DraftExercise["previous"]> = {};
    await Promise.all(
      exerciseIds.filter(Boolean).map(async (id) => {
        map[id as number] = await api.previousSets(id as number, excludeWorkoutId);
      }),
    );
    return map;
  };

  const startTemplate = async (template: Template) => {
    const previous = await previousFor(template.exercises.map((item) => item.exerciseId));
    setDraft({
      localId: uid(),
      editingWorkoutId: null,
      name: template.name,
      startedAt: new Date().toISOString(),
      notes: "",
      exercises: template.exercises.map((item) => ({
        key: uid(),
        exerciseId: item.exerciseId,
        name: item.name,
        notes: "",
        previous: previous[item.exerciseId] || [],
        sets: (previous[item.exerciseId] || []).length
          ? previous[item.exerciseId].map((set) => ({
              key: uid(),
              weight: set.weight == null ? "" : String(set.weight),
              reps: set.reps == null ? "" : String(set.reps),
              completed: false,
            }))
          : [emptySet(), emptySet(), emptySet()],
      })),
    });
    setSessionOpen(true);
    setTab("workout");
  };

  const startBlank = () => {
    setDraft({
      localId: uid(),
      editingWorkoutId: null,
      name: "Blank Workout",
      startedAt: new Date().toISOString(),
      notes: "",
      exercises: [],
    });
    setSessionOpen(true);
    setTab("workout");
  };

  const doAgain = async (workout: Workout) => {
    const previous = await previousFor(
      workout.exercises.map((item) => item.exercise_id ?? item.exerciseId ?? null),
    );
    setDraft(draftFromWorkout(workout, previous, false));
    setSessionOpen(true);
    setTab("workout");
  };

  const editWorkout = async (workout: Workout) => {
    const previous = await previousFor(
      workout.exercises.map((item) => item.exercise_id ?? item.exerciseId ?? null),
      workout.id,
    );
    setDraft(draftFromWorkout(workout, previous, true));
    setSessionOpen(true);
    setTab("workout");
  };

  if (!authReady) {
    return (
      <div className="app">
        <div className="card">Loading…</div>
      </div>
    );
  }

  if (pinRequired && !unlocked) {
    return (
      <PinLock
        onUnlocked={async () => {
          setUnlocked(true);
          setError("");
          try {
            await loadApp();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to load");
          }
        }}
      />
    );
  }

  if (error) {
    return (
      <div className="app">
        <div className="card">
          <h2>Could not load Lincoln Log</h2>
          <p className="muted">{error}</p>
        </div>
      </div>
    );
  }

  if (!boot) {
    return (
      <div className="app">
        <div className="card">Loading…</div>
      </div>
    );
  }

  return (
    <div className="app">
      {pinRequired && (
        <button
          className="btn ghost lock-btn"
          onClick={async () => {
            await api.lock();
            setUnlocked(false);
            setBoot(null);
          }}
        >
          Lock
        </button>
      )}
      {tab === "workout" && (
        draft && sessionOpen ? (
          <ActiveWorkout
            draft={draft}
            setDraft={setDraft}
            exercises={boot.exercises}
            settings={boot.settings}
            onSettings={async (settings) => {
              const next = await api.saveSettings(settings);
              setBoot({ ...boot, settings: next });
            }}
            onLibraryChange={async () => {
              const data = await refresh();
              setBoot(data);
            }}
            onFinished={async () => {
              setDraft(null);
              setSessionOpen(false);
              await refresh();
              showToast("Workout saved");
              setTab("history");
            }}
            onClose={() => setSessionOpen(false)}
            onDiscard={() => {
              setDraft(null);
              setSessionOpen(false);
            }}
          />
        ) : (
          <WorkoutHome
            templates={boot.templates}
            recent={boot.recentWorkouts}
            draft={draft}
            onStartTemplate={startTemplate}
            onBlank={startBlank}
            onDoAgain={doAgain}
            onResume={() => setSessionOpen(true)}
          />
        )
      )}
      {tab === "murph" && <MurphTab showToast={showToast} />}
      {tab === "injections" && (
        <InjectionsTab
          presets={boot.presets}
          injections={injections}
          onChange={async () => {
            setInjections(await api.injections());
            const data = await api.bootstrap();
            setBoot(data);
          }}
          showToast={showToast}
        />
      )}
      {tab === "history" && (
        <HistoryTab
          workouts={workouts}
          exercises={boot.exercises}
          onDoAgain={doAgain}
          onEdit={editWorkout}
          onChange={refresh}
          showToast={showToast}
        />
      )}
      {tab === "templates" && (
        <TemplatesTab
          templates={boot.templates}
          exercises={boot.exercises}
          onChange={async () => {
            const data = await refresh();
            setBoot(data);
          }}
          showToast={showToast}
        />
      )}

      <nav className="nav">
        {([
          ["workout", "Workout"],
          ["murph", "Murph"],
          ["injections", "Injections"],
          ["history", "History"],
          ["templates", "Templates"],
        ] as Array<[Tab, string]>).map(([id, label]) => (
          <button
            key={id}
            className={`tab ${tab === id ? "active" : ""}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function WorkoutHome({
  templates,
  recent,
  draft,
  onStartTemplate,
  onBlank,
  onDoAgain,
  onResume,
}: {
  templates: Template[];
  recent: Workout[];
  draft: WorkoutDraft | null;
  onStartTemplate: (template: Template) => void;
  onBlank: () => void;
  onDoAgain: (workout: Workout) => void;
  onResume: () => void;
}) {
  return (
    <>
      <header className="topbar">
        <div className="brand">
          <h1>Lincoln Log</h1>
          <p>Tap a template and start lifting</p>
        </div>
      </header>
      {draft && (
        <button className="btn block" style={{ marginBottom: 12 }} onClick={onResume}>
          Resume {draft.name}
        </button>
      )}
      <div className="template-grid">
        {templates.map((template) => (
          <button key={template.id} className="template-card" onClick={() => onStartTemplate(template)}>
            <strong>{template.name}</strong>
            <span>{template.exercises.map((item) => item.name).join(" · ")}</span>
          </button>
        ))}
      </div>
      <button className="btn secondary block" style={{ margin: "12px 0" }} onClick={onBlank}>
        Start Blank Workout
      </button>
      <section className="card">
        <h2>Recent</h2>
        {recent.length === 0 && <p className="muted">No completed workouts yet.</p>}
        {recent.map((workout) => (
          <div className="list-item" key={workout.id}>
            <div>
              <strong>{workout.name}</strong>
              <div className="muted">{formatWhen(workout.completed_at || workout.started_at)}</div>
            </div>
            <button className="chip" onClick={() => onDoAgain(workout)}>Do Again</button>
          </div>
        ))}
      </section>
    </>
  );
}

function ActiveWorkout({
  draft,
  setDraft,
  exercises,
  settings,
  onSettings,
  onLibraryChange,
  onFinished,
  onClose,
  onDiscard,
}: {
  draft: WorkoutDraft;
  setDraft: (draft: WorkoutDraft | null) => void;
  exercises: Exercise[];
  settings: Bootstrap["settings"];
  onSettings: (settings: Record<string, string>) => Promise<void>;
  onLibraryChange: () => Promise<void>;
  onFinished: () => Promise<void>;
  onClose: () => void;
  onDiscard: () => void;
}) {
  const [picker, setPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const autoStart = settings.restAutoStart !== "false";
  const unit = settings.weightUnit || "lb";
  const rest = useRestTimer();

  const update = (patch: Partial<WorkoutDraft>) => setDraft({ ...draft, ...patch });
  const updateExercise = (key: string, patch: Partial<DraftExercise>) => {
    update({
      exercises: draft.exercises.map((exercise) =>
        exercise.key === key ? { ...exercise, ...patch } : exercise,
      ),
    });
  };

  const moveExercise = (index: number, direction: number) => {
    const next = [...draft.exercises];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    update({ exercises: next });
  };

  const addExercise = async (exercise: Exercise) => {
    const previous = await api.previousSets(exercise.id, draft.editingWorkoutId);
    update({
      exercises: [
        ...draft.exercises,
        {
          key: uid(),
          exerciseId: exercise.id,
          name: exercise.name,
          notes: "",
          previous,
          sets: previous.length
            ? previous.map((set) => ({
                key: uid(),
                weight: set.weight == null ? "" : String(set.weight),
                reps: set.reps == null ? "" : String(set.reps),
                completed: false,
              }))
            : [emptySet(), emptySet(), emptySet()],
        },
      ],
    });
    setPicker(false);
  };

  const finish = async () => {
    setSaving(true);
    try {
      const payload = {
        name: draft.name,
        startedAt: draft.startedAt,
        completedAt: draft.editingWorkoutId ? undefined : new Date().toISOString(),
        notes: draft.notes,
        status: "completed",
        exercises: draft.exercises.map((exercise) => ({
          exerciseId: exercise.exerciseId,
          name: exercise.name,
          notes: exercise.notes,
          sets: exercise.sets.map((set) => ({
            weight: set.weight,
            reps: set.reps,
            completed: set.completed,
          })),
        })),
      };
      if (draft.editingWorkoutId) {
        const existing = await api.workout(draft.editingWorkoutId);
        await api.updateWorkout(draft.editingWorkoutId, {
          ...payload,
          completedAt: existing.completed_at,
          startedAt: existing.started_at,
        });
      } else {
        await api.saveWorkout(payload);
      }
      await onFinished();
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <h1>{draft.editingWorkoutId ? "Edit Workout" : "Active Workout"}</h1>
          <p>{formatWhen(draft.startedAt)}</p>
        </div>
        <button className="btn ghost" onClick={onClose}>Close</button>
      </header>

      <RestBar rest={rest} autoStart={autoStart} onAutoStart={(value) => onSettings({ restAutoStart: String(value) })} />

      <div className="card stack">
        <label className="field">
          Workout name
          <input value={draft.name} onChange={(event) => update({ name: event.target.value })} />
        </label>
        <label className="field">
          Workout notes
          <textarea value={draft.notes} onChange={(event) => update({ notes: event.target.value })} />
        </label>
      </div>

      {draft.exercises.map((exercise, index) => (
        <section className="exercise" key={exercise.key}>
          <div className="spread">
            <h3>{exercise.name}</h3>
            <div className="row">
              <button className="mini" onClick={() => moveExercise(index, -1)}>↑</button>
              <button className="mini" onClick={() => moveExercise(index, 1)}>↓</button>
              <button
                className="mini"
                onClick={() => update({ exercises: draft.exercises.filter((item) => item.key !== exercise.key) })}
              >
                ✕
              </button>
            </div>
          </div>
          <div className="prev">
            {exercise.previous.length
              ? `Last: ${exercise.previous.map((set) => `${set.weight ?? "–"}×${set.reps ?? "–"}`).join(", ")}`
              : "Last: no previous sets"}
          </div>
          {exercise.sets.map((set, setIndex) => (
            <div className="set-row" key={set.key}>
              <div className="set-head">
                <div className="set-index">Set {setIndex + 1}</div>
                <button
                  className={`check ${set.completed ? "on" : ""}`}
                  onClick={() => {
                    const completed = !set.completed;
                    updateExercise(exercise.key, {
                      sets: exercise.sets.map((item) => (item.key === set.key ? { ...item, completed } : item)),
                    });
                    if (completed) {
                      navigator.vibrate?.(30);
                      if (autoStart) rest.start(rest.durationMs || 90_000);
                    }
                  }}
                >
                  {set.completed ? "✓" : "○"}
                </button>
              </div>
              <div className="set-fields">
                <div className="set-label">Weight ({unit})</div>
                <WeightStepper
                  value={set.weight}
                  onChange={(weight) =>
                    updateExercise(exercise.key, {
                      sets: exercise.sets.map((item) => (item.key === set.key ? { ...item, weight } : item)),
                    })
                  }
                />
                <div className="set-label">Reps</div>
                <RepStepper
                  value={set.reps}
                  onChange={(reps) =>
                    updateExercise(exercise.key, {
                      sets: exercise.sets.map((item) => (item.key === set.key ? { ...item, reps } : item)),
                    })
                  }
                />
              </div>
            </div>
          ))}
          <div className="row">
            <button
              className="btn secondary"
              onClick={() => updateExercise(exercise.key, { sets: [...exercise.sets, emptySet()] })}
            >
              Add set
            </button>
            <button
              className="btn ghost"
              disabled={exercise.sets.length === 0}
              onClick={() => updateExercise(exercise.key, { sets: exercise.sets.slice(0, -1) })}
            >
              Delete set
            </button>
          </div>
          <label className="field" style={{ marginTop: 8 }}>
            Exercise notes
            <input
              value={exercise.notes}
              onChange={(event) => updateExercise(exercise.key, { notes: event.target.value })}
            />
          </label>
        </section>
      ))}

      <button className="btn secondary block" onClick={() => setPicker(true)}>Add exercise</button>
      <div className="stack" style={{ marginTop: 12 }}>
        <button className="btn block" disabled={saving} onClick={finish}>
          {draft.editingWorkoutId ? "Save changes" : "Finish workout"}
        </button>
        <button
          className="btn danger block"
          onClick={() => {
            if (window.confirm("Discard this session? Logged sets in the draft will be lost.")) onDiscard();
          }}
        >
          Discard session
        </button>
      </div>

      {picker && (
        <ExercisePicker
          exercises={exercises}
          onClose={() => setPicker(false)}
          onPick={addExercise}
          onCreate={async (name) => {
            const created = await api.createExercise(name);
            await onLibraryChange();
            await addExercise(created);
          }}
        />
      )}
    </>
  );
}

function applyDelta(value: string, delta: number) {
  const numeric = Number(value || 0);
  return String(Math.max(0, Math.round((numeric + delta) * 10) / 10));
}

function WeightStepper({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="weight-stepper">
      <button type="button" onClick={() => onChange(applyDelta(value, -5))}>-5</button>
      <button type="button" onClick={() => onChange(applyDelta(value, -2.5))}>-2.5</button>
      <input
        inputMode="decimal"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label="weight"
      />
      <button type="button" onClick={() => onChange(applyDelta(value, 2.5))}>+2.5</button>
      <button type="button" onClick={() => onChange(applyDelta(value, 5))}>+5</button>
    </div>
  );
}

function RepStepper({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="reps-stepper">
      <button type="button" onClick={() => onChange(applyDelta(value, -1))}>-1</button>
      <input
        inputMode="numeric"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label="reps"
      />
      <button type="button" onClick={() => onChange(applyDelta(value, 1))}>+1</button>
    </div>
  );
}

function useRestTimer() {
  const [state, setState] = useState<RestState>(() => loadRestState() || {
    endsAt: null,
    remainingMs: 90_000,
    running: false,
    durationMs: 90_000,
  });
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    saveRestState(state);
  }, [state]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  const remainingMs = state.running && state.endsAt ? Math.max(0, state.endsAt - now) : state.remainingMs;
  const done = remainingMs === 0 && (state.running || state.remainingMs === 0) && state.durationMs > 0 && !state.running
    ? state.remainingMs === 0 && state.endsAt != null
    : remainingMs === 0 && state.running;

  useEffect(() => {
    if (state.running && remainingMs === 0) {
      setState((current) => ({ ...current, running: false, remainingMs: 0, endsAt: current.endsAt }));
      navigator.vibrate?.([80, 40, 80]);
    }
  }, [remainingMs, state.running]);

  return {
    remainingMs,
    durationMs: state.durationMs,
    running: state.running,
    done: remainingMs === 0 && state.endsAt != null,
    start(ms: number) {
      setState({ endsAt: Date.now() + ms, remainingMs: ms, running: true, durationMs: ms });
    },
    pause() {
      setState((current) => ({
        ...current,
        running: false,
        remainingMs: current.endsAt ? Math.max(0, current.endsAt - Date.now()) : current.remainingMs,
        endsAt: current.endsAt,
      }));
    },
    resume() {
      setState((current) => ({
        ...current,
        running: true,
        endsAt: Date.now() + current.remainingMs,
      }));
    },
    reset() {
      setState((current) => ({
        endsAt: null,
        remainingMs: current.durationMs,
        running: false,
        durationMs: current.durationMs,
      }));
    },
    add(ms: number) {
      setState((current) => {
        const remaining = current.running && current.endsAt
          ? Math.max(0, current.endsAt - Date.now()) + ms
          : current.remainingMs + ms;
        return {
          ...current,
          remainingMs: remaining,
          endsAt: current.running ? Date.now() + remaining : current.endsAt,
        };
      });
    },
  };
}

function RestBar({
  rest,
  autoStart,
  onAutoStart,
}: {
  rest: ReturnType<typeof useRestTimer>;
  autoStart: boolean;
  onAutoStart: (value: boolean) => void;
}) {
  const seconds = Math.ceil(rest.remainingMs / 1000);
  const label = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <div className={`timer ${rest.done ? "done" : ""}`}>
      <div className="spread">
        <strong>{label}</strong>
        <label className="row muted">
          <input
            type="checkbox"
            checked={autoStart}
            onChange={(event) => onAutoStart(event.target.checked)}
            style={{ width: 22, minHeight: 22 }}
          />
          Auto
        </label>
      </div>
      <div className="wrap" style={{ marginTop: 8 }}>
        {REST_PRESETS.map((preset) => (
          <button key={preset.label} className="chip" onClick={() => rest.start(preset.ms)}>
            {preset.label}
          </button>
        ))}
        {rest.running ? (
          <button className="chip" onClick={rest.pause}>Pause</button>
        ) : (
          <button className="chip" onClick={rest.resume}>Resume</button>
        )}
        <button className="chip" onClick={rest.reset}>Reset</button>
        <button className="chip" onClick={() => rest.add(15_000)}>+15s</button>
      </div>
    </div>
  );
}

function ExercisePicker({
  exercises,
  onClose,
  onPick,
  onCreate,
}: {
  exercises: Exercise[];
  onClose: () => void;
  onPick: (exercise: Exercise) => void;
  onCreate: (name: string) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const filtered = exercises.filter((exercise) =>
    exercise.name.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal stack" onClick={(event) => event.stopPropagation()}>
        <div className="spread">
          <h2>Add exercise</h2>
          <button className="btn ghost" onClick={onClose}>Close</button>
        </div>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search or create" />
        {query.trim() && !filtered.some((item) => item.name.toLowerCase() === query.trim().toLowerCase()) && (
          <button className="btn" onClick={() => onCreate(query.trim())}>Create “{query.trim()}”</button>
        )}
        {filtered.map((exercise) => (
          <button key={exercise.id} className="btn secondary block" onClick={() => onPick(exercise)}>
            {exercise.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function InjectionsTab({
  presets,
  injections,
  onChange,
  showToast,
}: {
  presets: Preset[];
  injections: Injection[];
  onChange: () => Promise<void>;
  showToast: (message: string) => void;
}) {
  const defaultPreset = presets[0];
  const [form, setForm] = useState({
    when: toLocalInputValue(),
    substance: defaultPreset?.name || "Testosterone",
    custom: "",
    dose: "",
    unit: defaultPreset?.default_unit || "mg",
    injectionType: "Intramuscular",
    notes: "",
  });
  const [editing, setEditing] = useState<Injection | null>(null);
  const [manage, setManage] = useState(false);

  const substance = form.substance === "__custom" ? form.custom.trim() : form.substance;

  const save = async () => {
    try {
      const payload = {
        injectedAt: fromLocalInputValue(form.when),
        substance,
        dose: Number(form.dose),
        unit: form.unit,
        injectionType: form.injectionType,
        notes: form.notes,
      };
      if (editing) await api.updateInjection(editing.id, payload);
      else await api.createInjection(payload);
      setEditing(null);
      setForm({ ...form, dose: "", notes: "", when: toLocalInputValue() });
      await onChange();
      showToast(editing ? "Injection updated" : "Injection saved");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not save injection");
    }
  };

  const startEdit = (injection: Injection) => {
    setEditing(injection);
    const known = presets.some((preset) => preset.name === injection.substance);
    setForm({
      when: toLocalInputValue(injection.injected_at),
      substance: known ? injection.substance : "__custom",
      custom: known ? "" : injection.substance,
      dose: String(injection.dose),
      unit: injection.unit,
      injectionType: injection.injection_type,
      notes: injection.notes || "",
    });
  };

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <h1>Injections</h1>
          <p>Fast log, then back to your day</p>
        </div>
      </header>
      <div className="row" style={{ marginBottom: 12 }}>
        <button
          className="btn secondary"
          style={{ flex: 1 }}
          onClick={async () => {
            try {
              await api.repeatLast();
              await onChange();
              showToast("Repeated last dose");
            } catch (error) {
              showToast(error instanceof Error ? error.message : "Nothing to repeat");
            }
          }}
        >
          Repeat Last
        </button>
        <button
          className="btn secondary"
          style={{ flex: 1 }}
          onClick={async () => {
            try {
              await api.repeatDay();
              await onChange();
              showToast("Repeated last day");
            } catch (error) {
              showToast(error instanceof Error ? error.message : "Nothing to repeat");
            }
          }}
        >
          Repeat Day
        </button>
      </div>
      <section className="card stack">
        <label className="field">
          Date & Time
          <input
            type="datetime-local"
            value={form.when}
            onChange={(event) => setForm({ ...form, when: event.target.value })}
          />
        </label>
        <label className="field">
          Substance
          <select
            value={form.substance}
            onChange={(event) => {
              const preset = presets.find((item) => item.name === event.target.value);
              setForm({
                ...form,
                substance: event.target.value,
                unit: preset?.default_unit || form.unit,
              });
            }}
          >
            {presets.map((preset) => (
              <option key={preset.id} value={preset.name}>{preset.name}</option>
            ))}
            <option value="__custom">Custom substance</option>
          </select>
        </label>
        {form.substance === "__custom" && (
          <input
            value={form.custom}
            onChange={(event) => setForm({ ...form, custom: event.target.value })}
            placeholder="Custom substance"
          />
        )}
        <div className="row">
          <label className="field" style={{ flex: 1 }}>
            Dose
            <input
              inputMode="decimal"
              value={form.dose}
              onChange={(event) => setForm({ ...form, dose: event.target.value })}
            />
          </label>
          <label className="field" style={{ width: 120 }}>
            Unit
            <select value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })}>
              {UNITS.map((unit) => <option key={unit}>{unit}</option>)}
            </select>
          </label>
        </div>
        <label className="field">
          Injection Type
          <select
            value={form.injectionType}
            onChange={(event) => setForm({ ...form, injectionType: event.target.value })}
          >
            {INJECTION_TYPES.map((type) => <option key={type}>{type}</option>)}
          </select>
        </label>
        <label className="field">
          Notes
          <textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
        </label>
        <button className="btn block" onClick={save}>{editing ? "Update injection" : "Save"}</button>
        {editing && (
          <button className="btn ghost block" onClick={() => setEditing(null)}>Cancel edit</button>
        )}
        <button className="btn ghost block" onClick={() => setManage(true)}>Edit substance presets</button>
      </section>
      <section className="card">
        <h2>Log</h2>
        {injections.length === 0 && <p className="muted">No injections logged yet.</p>}
        {injections.map((injection) => (
          <div className="list-item" key={injection.id}>
            <div>
              <strong>{injection.substance} · {injection.dose} {injection.unit}</strong>
              <div className="muted">{formatWhen(injection.injected_at)} · {injection.injection_type}</div>
              {injection.notes && <div className="muted">{injection.notes}</div>}
            </div>
            <div className="stack">
              <button className="chip" onClick={() => startEdit(injection)}>Edit</button>
              <button
                className="chip"
                onClick={async () => {
                  await api.deleteInjection(injection.id);
                  await onChange();
                }}
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </section>
      {manage && (
        <PresetManager
          presets={presets}
          onClose={() => setManage(false)}
          onChange={onChange}
        />
      )}
    </>
  );
}

function PresetManager({
  presets,
  onClose,
  onChange,
}: {
  presets: Preset[];
  onClose: () => void;
  onChange: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("mg");
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal stack" onClick={(event) => event.stopPropagation()}>
        <div className="spread">
          <h2>Substance presets</h2>
          <button className="btn ghost" onClick={onClose}>Close</button>
        </div>
        {presets.map((preset) => (
          <div className="row" key={preset.id}>
            <input
              defaultValue={preset.name}
              onBlur={async (event) => {
                await api.updatePreset(preset.id, { name: event.target.value, defaultUnit: preset.default_unit });
                await onChange();
              }}
            />
            <select
              value={preset.default_unit}
              onChange={async (event) => {
                await api.updatePreset(preset.id, { name: preset.name, defaultUnit: event.target.value });
                await onChange();
              }}
            >
              {UNITS.map((item) => <option key={item}>{item}</option>)}
            </select>
            <button
              className="icon-btn"
              onClick={async () => {
                await api.deletePreset(preset.id);
                await onChange();
              }}
            >
              ✕
            </button>
          </div>
        ))}
        <div className="row">
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="New preset" />
          <select value={unit} onChange={(event) => setUnit(event.target.value)}>
            {UNITS.map((item) => <option key={item}>{item}</option>)}
          </select>
        </div>
        <button
          className="btn"
          onClick={async () => {
            if (!name.trim()) return;
            await api.createPreset({ name: name.trim(), defaultUnit: unit });
            setName("");
            await onChange();
          }}
        >
          Add preset
        </button>
      </div>
    </div>
  );
}

function HistoryTab({
  workouts,
  exercises,
  onDoAgain,
  onEdit,
  onChange,
  showToast,
}: {
  workouts: Workout[];
  exercises: Exercise[];
  onDoAgain: (workout: Workout) => void;
  onEdit: (workout: Workout) => void;
  onChange: () => Promise<unknown>;
  showToast: (message: string) => void;
}) {
  const [openId, setOpenId] = useState<number | null>(null);
  const [exerciseId, setExerciseId] = useState<number | "">("");
  const [history, setHistory] = useState<any>(null);
  const open = workouts.find((workout) => workout.id === openId) || null;

  useEffect(() => {
    if (!exerciseId) {
      setHistory(null);
      return;
    }
    api.exerciseHistory(Number(exerciseId)).then(setHistory).catch(() => setHistory(null));
  }, [exerciseId, workouts]);

  const download = (kind: string, format: string) => {
    window.location.href = `/api/export?kind=${kind}&format=${format}`;
  };

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <h1>History</h1>
          <p>Review, repeat, or export</p>
        </div>
      </header>
      <section className="card stack">
        <h2>Export</h2>
        <div className="wrap">
          <button className="chip" onClick={() => download("workouts", "csv")}>Workouts CSV</button>
          <button className="chip" onClick={() => download("sets", "csv")}>Sets CSV</button>
          <button className="chip" onClick={() => download("injections", "csv")}>Injections CSV</button>
          <button className="chip" onClick={() => download("murph", "csv")}>Murph CSV</button>
          <button className="chip" onClick={() => download("all", "json")}>JSON</button>
        </div>
      </section>
      <section className="card">
        <h2>Completed workouts</h2>
        {workouts.length === 0 && <p className="muted">Finish a workout to see it here.</p>}
        {workouts.map((workout) => (
          <div className="list-item" key={workout.id}>
            <button className="btn ghost" style={{ flex: 1, justifyContent: "flex-start" }} onClick={() => setOpenId(workout.id)}>
              <span>
                <strong>{workout.name}</strong>
                <div className="muted">{formatDay(workout.completed_at || workout.started_at)}</div>
              </span>
            </button>
            <button className="chip" onClick={() => onDoAgain(workout)}>Do Again</button>
          </div>
        ))}
      </section>
      <section className="card stack">
        <h2>Exercise history</h2>
        <select value={exerciseId} onChange={(event) => setExerciseId(event.target.value ? Number(event.target.value) : "")}>
          <option value="">Choose exercise</option>
          {exercises.map((exercise) => (
            <option key={exercise.id} value={exercise.id}>{exercise.name}</option>
          ))}
        </select>
        {history && (
          <>
            <div>
              <strong>Top sets</strong>
              {history.topSets.length === 0 && <p className="muted">No completed sets yet.</p>}
              {history.topSets.slice(0, 5).map((set: any, index: number) => (
                <div key={index} className="muted">{set.weight} × {set.reps} · {formatDay(set.date)}</div>
              ))}
            </div>
            <div>
              <strong>Recent sessions</strong>
              {history.sessions.slice(0, 8).map((session: any) => (
                <div key={session.workoutId} className="muted">
                  {formatDay(session.date)} · {session.sets.map((set: any) => `${set.weight ?? "–"}×${set.reps ?? "–"}`).join(", ")}
                </div>
              ))}
            </div>
          </>
        )}
      </section>
      {open && (
        <div className="modal-backdrop" onClick={() => setOpenId(null)}>
          <div className="modal stack" onClick={(event) => event.stopPropagation()}>
            <div className="spread">
              <h2>{open.name}</h2>
              <button className="btn ghost" onClick={() => setOpenId(null)}>Close</button>
            </div>
            <p className="muted">{formatWhen(open.completed_at || open.started_at)}</p>
            {open.notes && <p>{open.notes}</p>}
            {open.exercises.map((exercise) => (
              <div key={exercise.id}>
                <strong>{exercise.name}</strong>
                {exercise.notes && <div className="muted">{exercise.notes}</div>}
                <div className="muted">
                  {exercise.sets.map((set) => `${set.weight ?? "–"}×${set.reps ?? "–"}${set.completed ? "" : " (open)"}`).join(" · ")}
                </div>
              </div>
            ))}
            <button className="btn" onClick={() => { onDoAgain(open); setOpenId(null); }}>Do Again</button>
            <button className="btn secondary" onClick={() => { onEdit(open); setOpenId(null); }}>Edit</button>
            <button
              className="btn danger"
              onClick={async () => {
                await api.deleteWorkout(open.id);
                setOpenId(null);
                await onChange();
                showToast("Workout deleted");
              }}
            >
              Delete
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function TemplatesTab({
  templates,
  exercises,
  onChange,
  showToast,
}: {
  templates: Template[];
  exercises: Exercise[];
  onChange: () => Promise<void>;
  showToast: (message: string) => void;
}) {
  const [editing, setEditing] = useState<Template | null>(null);
  const [newTemplate, setNewTemplate] = useState("");
  const [newExercise, setNewExercise] = useState("");

  const moveTemplate = async (index: number, direction: number) => {
    const ids = templates.map((template) => template.id);
    const target = index + direction;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    await api.reorderTemplates(ids);
    await onChange();
  };

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <h1>Templates</h1>
          <p>Edit the plan you tap at the gym</p>
        </div>
      </header>
      <section className="card stack">
        <h2>Workout templates</h2>
        {templates.map((template, index) => (
          <div className="list-item" key={template.id}>
            <div>
              <strong>{template.name}</strong>
              <div className="muted">{template.exercises.map((item) => item.name).join(" · ")}</div>
            </div>
            <div className="stack">
              <button className="chip" onClick={() => setEditing(template)}>Edit</button>
              <div className="row">
                <button className="mini" onClick={() => moveTemplate(index, -1)}>↑</button>
                <button className="mini" onClick={() => moveTemplate(index, 1)}>↓</button>
              </div>
            </div>
          </div>
        ))}
        <div className="row">
          <input value={newTemplate} onChange={(event) => setNewTemplate(event.target.value)} placeholder="New template name" />
          <button
            className="btn"
            onClick={async () => {
              if (!newTemplate.trim()) return;
              await api.createTemplate({ name: newTemplate.trim(), exercises: [] });
              setNewTemplate("");
              await onChange();
            }}
          >
            Add
          </button>
        </div>
      </section>
      <section className="card stack">
        <h2>Exercise library</h2>
        {exercises.map((exercise) => (
          <div className="row" key={exercise.id}>
            <input
              defaultValue={exercise.name}
              onBlur={async (event) => {
                if (event.target.value.trim() && event.target.value !== exercise.name) {
                  await api.renameExercise(exercise.id, event.target.value.trim());
                  await onChange();
                }
              }}
            />
            <button
              className="icon-btn"
              onClick={async () => {
                try {
                  await api.deleteExercise(exercise.id);
                  await onChange();
                } catch (error) {
                  showToast(error instanceof Error ? error.message : "Could not delete");
                }
              }}
            >
              ✕
            </button>
          </div>
        ))}
        <div className="row">
          <input value={newExercise} onChange={(event) => setNewExercise(event.target.value)} placeholder="New exercise" />
          <button
            className="btn"
            onClick={async () => {
              if (!newExercise.trim()) return;
              await api.createExercise(newExercise.trim());
              setNewExercise("");
              await onChange();
            }}
          >
            Add
          </button>
        </div>
      </section>
      {editing && (
        <TemplateEditor
          template={editing}
          exercises={exercises}
          onClose={() => setEditing(null)}
          onSave={async (payload) => {
            await api.updateTemplate(editing.id, payload);
            setEditing(null);
            await onChange();
            showToast("Template saved");
          }}
          onDelete={async () => {
            await api.deleteTemplate(editing.id);
            setEditing(null);
            await onChange();
          }}
        />
      )}
    </>
  );
}

function TemplateEditor({
  template,
  exercises,
  onClose,
  onSave,
  onDelete,
}: {
  template: Template;
  exercises: Exercise[];
  onClose: () => void;
  onSave: (payload: unknown) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [name, setName] = useState(template.name);
  const [items, setItems] = useState(template.exercises);
  const [pick, setPick] = useState(exercises[0]?.id || 0);

  const move = (index: number, direction: number) => {
    const next = [...items];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setItems(next);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal stack" onClick={(event) => event.stopPropagation()}>
        <div className="spread">
          <h2>Edit template</h2>
          <button className="btn ghost" onClick={onClose}>Close</button>
        </div>
        <input value={name} onChange={(event) => setName(event.target.value)} />
        {items.map((item, index) => (
          <div className="spread" key={`${item.exerciseId}-${index}`}>
            <span>{item.name}</span>
            <div className="row">
              <button className="mini" onClick={() => move(index, -1)}>↑</button>
              <button className="mini" onClick={() => move(index, 1)}>↓</button>
              <button className="mini" onClick={() => setItems(items.filter((_, itemIndex) => itemIndex !== index))}>✕</button>
            </div>
          </div>
        ))}
        <div className="row">
          <select value={pick} onChange={(event) => setPick(Number(event.target.value))}>
            {exercises.map((exercise) => (
              <option key={exercise.id} value={exercise.id}>{exercise.name}</option>
            ))}
          </select>
          <button
            className="btn secondary"
            onClick={() => {
              const exercise = exercises.find((item) => item.id === pick);
              if (!exercise) return;
              setItems([...items, { id: 0, exerciseId: exercise.id, name: exercise.name, sortOrder: items.length }]);
            }}
          >
            Add
          </button>
        </div>
        <button
          className="btn"
          onClick={() => onSave({ name, exercises: items.map((item) => ({ exerciseId: item.exerciseId, name: item.name })) })}
        >
          Save template
        </button>
        <button className="btn danger" onClick={onDelete}>Delete template</button>
      </div>
    </div>
  );
}
