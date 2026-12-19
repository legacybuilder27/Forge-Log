import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import {
  formatDay,
  formatDuration,
  formatWhen,
  fromLocalInputValue,
  loadMurphLive,
  parseDuration,
  saveMurphLive,
  toLocalInputValue,
} from "./storage";
import type { MurphLive, MurphPartition, MurphPrs, MurphWorkout } from "./types";

const PARTITIONS: Array<{ id: MurphPartition; label: string; hint: string }> = [
  { id: "cindy", label: "20 Rounds", hint: "Cindy: 5 / 10 / 15" },
  { id: "tens", label: "10 Rounds", hint: "10 / 20 / 30" },
  { id: "straight", label: "Straight Through", hint: "Unpartitioned" },
  { id: "custom", label: "Custom / Half", hint: "Editable targets" },
];

function emptyLive(): MurphLive {
  return {
    accumulatedMs: 0,
    startedAt: null,
    running: false,
    phase: "idle",
    mile1Ms: null,
    calisthenicsMs: null,
    mile2Ms: null,
    phaseStartedElapsedMs: 0,
    partition: "cindy",
    rounds: 0,
    pullups: 0,
    pushups: 0,
    squats: 0,
    pullupTarget: 100,
    pushupTarget: 200,
    squatTarget: 300,
    vestMode: "none",
    vestLb: 0,
    notes: "",
    performedAt: new Date().toISOString(),
  };
}

function elapsedMs(live: MurphLive, now = Date.now()) {
  return live.accumulatedMs + (live.running && live.startedAt ? now - live.startedAt : 0);
}

function roundTargets(partition: MurphPartition) {
  if (partition === "cindy") return { rounds: 20, pull: 5, push: 10, squat: 15 };
  if (partition === "tens") return { rounds: 10, pull: 10, push: 20, squat: 30 };
  return null;
}

function partitionLabel(value: string) {
  return PARTITIONS.find((item) => item.id === value)?.label || value;
}

function vestLabel(lb: number) {
  if (!lb) return "No Vest";
  return `${lb} lb Vest`;
}

export default function MurphTab({ showToast }: { showToast: (message: string) => void }) {
  const [live, setLive] = useState<MurphLive>(() => loadMurphLive() || emptyLive());
  const [now, setNow] = useState(Date.now());
  const [mode, setMode] = useState<"live" | "manual">("live");
  const [logs, setLogs] = useState<MurphWorkout[]>([]);
  const [prs, setPrs] = useState<MurphPrs>({
    fastestOverall: null,
    fastestVest20: null,
    fastestUnvested: null,
  });
  const [editing, setEditing] = useState<MurphWorkout | null>(null);

  const refresh = async () => {
    const [nextLogs, nextPrs] = await Promise.all([api.murphs(), api.murphPrs()]);
    setLogs(nextLogs);
    setPrs(nextPrs);
  };

  useEffect(() => {
    refresh().catch(() => undefined);
  }, []);

  useEffect(() => {
    saveMurphLive(live.phase === "idle" && !live.running && live.accumulatedMs === 0 ? null : live);
  }, [live]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  const total = elapsedMs(live, now);
  const roundPlan = roundTargets(live.partition);
  const maxRounds = roundPlan?.rounds ?? 0;

  const update = (patch: Partial<MurphLive>) => setLive((current) => ({ ...current, ...patch }));

  const applyPartition = (partition: MurphPartition) => {
    if (partition === "custom") {
      update({
        partition,
        pullupTarget: live.pullupTarget || 50,
        pushupTarget: live.pushupTarget || 100,
        squatTarget: live.squatTarget || 150,
      });
      return;
    }
    update({
      partition,
      pullupTarget: 100,
      pushupTarget: 200,
      squatTarget: 300,
      rounds: partition === "straight" ? 0 : live.rounds,
    });
  };

  const setRounds = (rounds: number) => {
    const plan = roundTargets(live.partition);
    if (!plan) return;
    const next = Math.max(0, Math.min(plan.rounds, rounds));
    update({
      rounds: next,
      pullups: next * plan.pull,
      pushups: next * plan.push,
      squats: next * plan.squat,
    });
  };

  const start = () => {
    setLive((current) => ({
      ...current,
      running: true,
      startedAt: Date.now(),
      phase: current.phase === "idle" || current.phase === "done" ? "mile1" : current.phase,
      performedAt: current.phase === "idle" ? new Date().toISOString() : current.performedAt,
    }));
  };

  const pause = () => {
    setLive((current) => ({
      ...current,
      running: false,
      accumulatedMs: elapsedMs(current),
      startedAt: null,
    }));
  };

  const split = () => {
    setLive((current) => {
      const elapsed = elapsedMs(current);
      if (current.phase === "mile1") {
        return {
          ...current,
          mile1Ms: elapsed - current.phaseStartedElapsedMs,
          phase: "calisthenics",
          phaseStartedElapsedMs: elapsed,
        };
      }
      if (current.phase === "calisthenics") {
        return {
          ...current,
          calisthenicsMs: elapsed - current.phaseStartedElapsedMs,
          phase: "mile2",
          phaseStartedElapsedMs: elapsed,
        };
      }
      if (current.phase === "mile2") {
        return {
          ...current,
          mile2Ms: elapsed - current.phaseStartedElapsedMs,
          phase: "done",
          phaseStartedElapsedMs: elapsed,
          running: false,
          accumulatedMs: elapsed,
          startedAt: null,
        };
      }
      return current;
    });
  };

  const finish = async () => {
    const snapshot = { ...live, accumulatedMs: elapsedMs(live), running: false, startedAt: null };
    if (snapshot.phase === "mile1" && snapshot.mile1Ms == null) {
      snapshot.mile1Ms = snapshot.accumulatedMs - snapshot.phaseStartedElapsedMs;
    }
    if (snapshot.phase === "calisthenics" && snapshot.calisthenicsMs == null) {
      snapshot.calisthenicsMs = snapshot.accumulatedMs - snapshot.phaseStartedElapsedMs;
    }
    if (snapshot.phase === "mile2" && snapshot.mile2Ms == null) {
      snapshot.mile2Ms = snapshot.accumulatedMs - snapshot.phaseStartedElapsedMs;
    }
    try {
      await api.saveMurph({
        performedAt: snapshot.performedAt,
        totalMs: snapshot.accumulatedMs,
        mile1Ms: snapshot.mile1Ms,
        calisthenicsMs: snapshot.calisthenicsMs,
        mile2Ms: snapshot.mile2Ms,
        vestLb: snapshot.vestMode === "none" ? 0 : snapshot.vestMode === "20" ? 20 : snapshot.vestLb,
        partition: snapshot.partition,
        roundsCompleted: roundTargets(snapshot.partition) ? snapshot.rounds : null,
        pullups: snapshot.pullups,
        pushups: snapshot.pushups,
        squats: snapshot.squats,
        pullupTarget: snapshot.pullupTarget,
        pushupTarget: snapshot.pushupTarget,
        squatTarget: snapshot.squatTarget,
        notes: snapshot.notes,
        source: "live",
      });
      setLive(emptyLive());
      saveMurphLive(null);
      await refresh();
      showToast("Murph saved");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not save Murph");
    }
  };

  const phaseLabel = useMemo(() => {
    if (live.phase === "mile1") return "Mile 1 Run";
    if (live.phase === "calisthenics") return "100 Pull-ups / 200 Push-ups / 300 Air Squats";
    if (live.phase === "mile2") return "Mile 2 Run";
    if (live.phase === "done") return "Ready to save";
    return "Mile 1 → Calisthenics → Mile 2";
  }, [live.phase]);

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <h1>Murph</h1>
          <p>One-handed tracker for the full workout</p>
        </div>
      </header>

      <div className="pr-grid">
        <PrCard title="Fastest Overall" murph={prs.fastestOverall} />
        <PrCard title="Fastest 20 lb Vest" murph={prs.fastestVest20} />
        <PrCard title="Fastest Unvested" murph={prs.fastestUnvested} />
      </div>

      <div className="row" style={{ marginBottom: 12 }}>
        <button className={`chip ${mode === "live" ? "active" : ""}`} style={{ flex: 1 }} onClick={() => setMode("live")}>
          Live Murph
        </button>
        <button className={`chip ${mode === "manual" ? "active" : ""}`} style={{ flex: 1 }} onClick={() => setMode("manual")}>
          Manual Entry
        </button>
      </div>

      {mode === "live" ? (
        <>
          <section className="card murph-clock">
            <div className="muted">{phaseLabel}</div>
            <strong>{formatDuration(total)}</strong>
            <div className="split-row">
              <span>Mile 1 {formatDuration(live.mile1Ms)}</span>
              <span>Cals {formatDuration(live.calisthenicsMs)}</span>
              <span>Mile 2 {formatDuration(live.mile2Ms)}</span>
            </div>
            <div className="row">
              {live.running ? (
                <button className="btn secondary" style={{ flex: 1 }} onClick={pause}>Pause</button>
              ) : (
                <button className="btn" style={{ flex: 1 }} onClick={start}>
                  {live.phase === "idle" ? "Start" : "Resume"}
                </button>
              )}
              <button className="btn secondary" style={{ flex: 1 }} disabled={live.phase === "idle"} onClick={split}>
                Split
              </button>
            </div>
          </section>

          <section className="card stack">
            <h2>Partition</h2>
            <div className="wrap">
              {PARTITIONS.map((item) => (
                <button
                  key={item.id}
                  className={`chip ${live.partition === item.id ? "active" : ""}`}
                  onClick={() => applyPartition(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <p className="muted">{PARTITIONS.find((item) => item.id === live.partition)?.hint}</p>

            {roundPlan ? (
              <>
                <div className="rounds-count">{live.rounds} / {maxRounds}</div>
                <button className="btn block murph-round" onClick={() => setRounds(live.rounds + 1)}>
                  +1 Round
                </button>
                <button className="btn secondary block" onClick={() => setRounds(live.rounds - 1)}>
                  Undo -1
                </button>
              </>
            ) : null}

            {live.partition === "custom" && (
              <div className="stack">
                <button
                  className="btn secondary block"
                  onClick={() => update({ pullupTarget: 50, pushupTarget: 100, squatTarget: 150 })}
                >
                  Half Murph 50 / 100 / 150
                </button>
                <div className="row">
                  <label className="field" style={{ flex: 1 }}>
                    Pull-up target
                    <input
                      inputMode="numeric"
                      value={live.pullupTarget}
                      onChange={(event) => update({ pullupTarget: Number(event.target.value) || 0 })}
                    />
                  </label>
                  <label className="field" style={{ flex: 1 }}>
                    Push-up target
                    <input
                      inputMode="numeric"
                      value={live.pushupTarget}
                      onChange={(event) => update({ pushupTarget: Number(event.target.value) || 0 })}
                    />
                  </label>
                  <label className="field" style={{ flex: 1 }}>
                    Squat target
                    <input
                      inputMode="numeric"
                      value={live.squatTarget}
                      onChange={(event) => update({ squatTarget: Number(event.target.value) || 0 })}
                    />
                  </label>
                </div>
              </div>
            )}

            <ProgressRow
              label="Pull-ups"
              value={live.pullups}
              target={live.pullupTarget}
              editable={live.partition === "straight" || live.partition === "custom"}
              onChange={(pullups) => update({ pullups })}
            />
            <ProgressRow
              label="Push-ups"
              value={live.pushups}
              target={live.pushupTarget}
              editable={live.partition === "straight" || live.partition === "custom"}
              onChange={(pushups) => update({ pushups })}
            />
            <ProgressRow
              label="Air Squats"
              value={live.squats}
              target={live.squatTarget}
              editable={live.partition === "straight" || live.partition === "custom"}
              onChange={(squats) => update({ squats })}
            />
          </section>

          <section className="card stack">
            <h2>Vest</h2>
            <div className="wrap">
              <button className={`chip ${live.vestMode === "none" ? "active" : ""}`} onClick={() => update({ vestMode: "none", vestLb: 0 })}>
                No Vest
              </button>
              <button className={`chip ${live.vestMode === "20" ? "active" : ""}`} onClick={() => update({ vestMode: "20", vestLb: 20 })}>
                20 lb Vest
              </button>
              <button className={`chip ${live.vestMode === "custom" ? "active" : ""}`} onClick={() => update({ vestMode: "custom" })}>
                Custom
              </button>
            </div>
            {live.vestMode === "custom" && (
              <label className="field">
                Vest weight (lb)
                <input
                  inputMode="decimal"
                  value={live.vestLb}
                  onChange={(event) => update({ vestLb: Number(event.target.value) || 0 })}
                />
              </label>
            )}
            <label className="field">
              Notes
              <textarea
                value={live.notes}
                onChange={(event) => update({ notes: event.target.value })}
                placeholder="Strict vs kipping, weather, pacing"
              />
            </label>
            <button className="btn block" disabled={live.phase === "idle" || total <= 0} onClick={finish}>
              Finish & Save
            </button>
            <button
              className="btn danger block"
              onClick={() => {
                if (window.confirm("Discard this Murph? The live timer and progress will be lost.")) {
                  setLive(emptyLive());
                  saveMurphLive(null);
                }
              }}
            >
              Discard
            </button>
          </section>
        </>
      ) : (
        <ManualMurphForm
          onSaved={async () => {
            await refresh();
            showToast("Murph saved");
          }}
          showToast={showToast}
        />
      )}

      <section className="card stack">
        <h2>Export</h2>
        <div className="wrap">
          <button className="chip" onClick={() => { window.location.href = "/api/export?kind=murph&format=csv"; }}>
            Murph CSV
          </button>
          <button className="chip" onClick={() => { window.location.href = "/api/export?format=json"; }}>
            JSON
          </button>
        </div>
      </section>

      <section className="card">
        <h2>Murph history</h2>
        {logs.length === 0 && <p className="muted">No Murph workouts logged yet.</p>}
        {logs.map((murph) => (
          <div className="list-item" key={murph.id}>
            <div>
              <strong>{formatDuration(murph.total_ms)} · {vestLabel(murph.vest_lb)}</strong>
              <div className="muted">{formatWhen(murph.performed_at)} · {partitionLabel(murph.partition)}</div>
              <div className="muted">
                Mile 1 {formatDuration(murph.mile1_ms)} · Cals {formatDuration(murph.calisthenics_ms)} · Mile 2 {formatDuration(murph.mile2_ms)}
              </div>
              <div className="muted">
                {murph.pullups}/{murph.pullup_target} pull-ups · {murph.pushups}/{murph.pushup_target} push-ups · {murph.squats}/{murph.squat_target} squats
              </div>
              {murph.notes && <div className="muted">{murph.notes}</div>}
            </div>
            <div className="stack">
              <button className="chip" onClick={() => setEditing(murph)}>Edit</button>
              <button
                className="chip"
                onClick={async () => {
                  await api.deleteMurph(murph.id);
                  await refresh();
                  showToast("Murph deleted");
                }}
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </section>

      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="spread">
              <h2>Edit Murph</h2>
              <button className="btn ghost" onClick={() => setEditing(null)}>Close</button>
            </div>
            <ManualMurphForm
              initial={editing}
              onSaved={async () => {
                setEditing(null);
                await refresh();
                showToast("Murph updated");
              }}
              showToast={showToast}
            />
          </div>
        </div>
      )}
    </>
  );
}

function PrCard({ title, murph }: { title: string; murph: MurphWorkout | null }) {
  return (
    <div className="pr-card">
      <div className="muted">{title}</div>
      <strong>{murph ? formatDuration(murph.total_ms) : "—"}</strong>
      <div className="muted">{murph ? formatDay(murph.performed_at) : "No time yet"}</div>
    </div>
  );
}

function ProgressRow({
  label,
  value,
  target,
  editable,
  onChange,
}: {
  label: string;
  value: number;
  target: number;
  editable: boolean;
  onChange: (value: number) => void;
}) {
  const pct = target > 0 ? Math.min(100, Math.round((value / target) * 100)) : 0;
  return (
    <div className="progress-block">
      <div className="spread">
        <strong>{label}</strong>
        <span>{value} / {target}</span>
      </div>
      <div className="progress"><span style={{ width: `${pct}%` }} /></div>
      {editable && (
        <>
          <div className="wrap">
            {[5, 10, 25].map((step) => (
              <button key={step} className="chip" onClick={() => onChange(value + step)}>+{step}</button>
            ))}
            <button className="chip" onClick={() => onChange(Math.max(0, value - 5))}>-5</button>
          </div>
          <input
            inputMode="numeric"
            value={value}
            onChange={(event) => onChange(Math.max(0, Number(event.target.value) || 0))}
            aria-label={`${label} reps`}
          />
        </>
      )}
    </div>
  );
}

function ManualMurphForm({
  initial,
  onSaved,
  showToast,
}: {
  initial?: MurphWorkout;
  onSaved: () => Promise<void>;
  showToast: (message: string) => void;
}) {
  const [form, setForm] = useState({
    when: toLocalInputValue(initial?.performed_at),
    total: initial ? formatDuration(initial.total_ms) : "",
    mile1: initial?.mile1_ms != null ? formatDuration(initial.mile1_ms) : "",
    calisthenics: initial?.calisthenics_ms != null ? formatDuration(initial.calisthenics_ms) : "",
    mile2: initial?.mile2_ms != null ? formatDuration(initial.mile2_ms) : "",
    vestLb: String(initial?.vest_lb ?? 0),
    partition: (initial?.partition as MurphPartition) || "cindy",
    rounds: initial?.rounds_completed != null ? String(initial.rounds_completed) : "",
    pullups: String(initial?.pullups ?? 100),
    pushups: String(initial?.pushups ?? 200),
    squats: String(initial?.squats ?? 300),
    pullupTarget: String(initial?.pullup_target ?? 100),
    pushupTarget: String(initial?.pushup_target ?? 200),
    squatTarget: String(initial?.squat_target ?? 300),
    notes: initial?.notes || "",
  });

  const save = async () => {
    const totalMs = parseDuration(form.total);
    if (!totalMs) {
      showToast("Enter total time as m:ss or h:mm:ss");
      return;
    }
    const payload = {
      performedAt: fromLocalInputValue(form.when),
      totalMs,
      mile1Ms: parseDuration(form.mile1),
      calisthenicsMs: parseDuration(form.calisthenics),
      mile2Ms: parseDuration(form.mile2),
      vestLb: Number(form.vestLb) || 0,
      partition: form.partition,
      roundsCompleted: form.rounds === "" ? null : Number(form.rounds),
      pullups: Number(form.pullups) || 0,
      pushups: Number(form.pushups) || 0,
      squats: Number(form.squats) || 0,
      pullupTarget: Number(form.pullupTarget) || 100,
      pushupTarget: Number(form.pushupTarget) || 200,
      squatTarget: Number(form.squatTarget) || 300,
      notes: form.notes,
      source: initial?.source || "manual",
    };
    try {
      if (initial) await api.updateMurph(initial.id, payload);
      else await api.saveMurph(payload);
      await onSaved();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not save Murph");
    }
  };

  return (
    <section className={initial ? "stack" : "card stack"}>
      {!initial && <h2>Log a completed Murph</h2>}
      <label className="field">
        Date
        <input type="datetime-local" value={form.when} onChange={(event) => setForm({ ...form, when: event.target.value })} />
      </label>
      <label className="field">
        Total Time
        <input value={form.total} onChange={(event) => setForm({ ...form, total: event.target.value })} placeholder="42:15" />
      </label>
      <div className="row">
        <label className="field" style={{ flex: 1 }}>
          Mile 1
          <input value={form.mile1} onChange={(event) => setForm({ ...form, mile1: event.target.value })} placeholder="8:10" />
        </label>
        <label className="field" style={{ flex: 1 }}>
          Calisthenics
          <input value={form.calisthenics} onChange={(event) => setForm({ ...form, calisthenics: event.target.value })} placeholder="25:00" />
        </label>
        <label className="field" style={{ flex: 1 }}>
          Mile 2
          <input value={form.mile2} onChange={(event) => setForm({ ...form, mile2: event.target.value })} placeholder="9:05" />
        </label>
      </div>
      <label className="field">
        Vest weight (lb)
        <input inputMode="decimal" value={form.vestLb} onChange={(event) => setForm({ ...form, vestLb: event.target.value })} />
      </label>
      <label className="field">
        Partition strategy
        <select value={form.partition} onChange={(event) => setForm({ ...form, partition: event.target.value as MurphPartition })}>
          {PARTITIONS.map((item) => (
            <option key={item.id} value={item.id}>{item.label} · {item.hint}</option>
          ))}
        </select>
      </label>
      <label className="field">
        Rounds completed
        <input inputMode="numeric" value={form.rounds} onChange={(event) => setForm({ ...form, rounds: event.target.value })} />
      </label>
      <div className="row">
        <label className="field" style={{ flex: 1 }}>
          Pull-ups
          <input inputMode="numeric" value={form.pullups} onChange={(event) => setForm({ ...form, pullups: event.target.value })} />
        </label>
        <label className="field" style={{ flex: 1 }}>
          Push-ups
          <input inputMode="numeric" value={form.pushups} onChange={(event) => setForm({ ...form, pushups: event.target.value })} />
        </label>
        <label className="field" style={{ flex: 1 }}>
          Squats
          <input inputMode="numeric" value={form.squats} onChange={(event) => setForm({ ...form, squats: event.target.value })} />
        </label>
      </div>
      <label className="field">
        Notes
        <textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
      </label>
      <button className="btn block" onClick={save}>{initial ? "Save changes" : "Save Murph"}</button>
    </section>
  );
}
