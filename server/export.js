function csvEscape(value) {
  if (value == null) return "";
  const text = String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

function toCsv(headers, rows) {
  const lines = [headers.join(",")];
  for (const row of rows) {
    lines.push(headers.map((header) => csvEscape(row[header])).join(","));
  }
  return `${lines.join("\n")}\n`;
}

function localParts(iso) {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) {
    return { date: "", day: "", time: "" };
  }
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const day = date.toLocaleDateString("en-US", { weekday: "long" });
  const time = date.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return { date: `${yyyy}-${mm}-${dd}`, day, time };
}

export function workoutsCsv(workouts) {
  const headers = [
    "Date",
    "Day",
    "Time",
    "Workout",
    "Started",
    "Completed",
    "Notes",
    "Exercise Count",
    "Set Count",
  ];
  const rows = workouts.map((workout) => {
    const stamp = workout.completed_at || workout.started_at;
    const parts = localParts(stamp);
    const setCount = workout.exercises.reduce(
      (sum, exercise) => sum + exercise.sets.length,
      0,
    );
    return {
      Date: parts.date,
      Day: parts.day,
      Time: parts.time,
      Workout: workout.name,
      Started: workout.started_at,
      Completed: workout.completed_at || "",
      Notes: workout.notes || "",
      "Exercise Count": workout.exercises.length,
      "Set Count": setCount,
    };
  });
  return toCsv(headers, rows);
}

export function setsCsv(workouts) {
  const headers = [
    "Date",
    "Day",
    "Time",
    "Workout",
    "Exercise",
    "Set",
    "Weight",
    "Reps",
    "Completed",
    "Exercise Notes",
    "Workout Notes",
  ];
  const rows = [];
  for (const workout of workouts) {
    const stamp = workout.completed_at || workout.started_at;
    const parts = localParts(stamp);
    for (const exercise of workout.exercises) {
      for (const set of exercise.sets) {
        rows.push({
          Date: parts.date,
          Day: parts.day,
          Time: parts.time,
          Workout: workout.name,
          Exercise: exercise.name,
          Set: set.set_number,
          Weight: set.weight ?? "",
          Reps: set.reps ?? "",
          Completed: set.completed ? "yes" : "no",
          "Exercise Notes": exercise.notes || "",
          "Workout Notes": workout.notes || "",
        });
      }
    }
  }
  return toCsv(headers, rows);
}

export function injectionsCsv(injections) {
  const headers = [
    "Date",
    "Day",
    "Time",
    "Substance",
    "Dose",
    "Unit",
    "Injection Type",
    "Notes",
  ];
  const rows = injections.map((injection) => {
    const parts = localParts(injection.injected_at);
    return {
      Date: parts.date,
      Day: parts.day,
      Time: parts.time,
      Substance: injection.substance,
      Dose: injection.dose,
      Unit: injection.unit,
      "Injection Type": injection.injection_type,
      Notes: injection.notes || "",
    };
  });
  return toCsv(headers, rows);
}

function formatMs(ms) {
  if (ms == null || ms === "") return "";
  const totalSeconds = Math.max(0, Math.round(Number(ms) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function murphCsv(murphs) {
  const headers = [
    "Date",
    "Day",
    "Time",
    "Total Time",
    "Mile 1",
    "Calisthenics",
    "Mile 2",
    "Vest lb",
    "Partition",
    "Rounds",
    "Pull-ups",
    "Push-ups",
    "Squats",
    "Pull-up Target",
    "Push-up Target",
    "Squat Target",
    "Notes",
    "Source",
  ];
  const rows = murphs.map((murph) => {
    const parts = localParts(murph.performed_at);
    return {
      Date: parts.date,
      Day: parts.day,
      Time: parts.time,
      "Total Time": formatMs(murph.total_ms),
      "Mile 1": formatMs(murph.mile1_ms),
      Calisthenics: formatMs(murph.calisthenics_ms),
      "Mile 2": formatMs(murph.mile2_ms),
      "Vest lb": murph.vest_lb,
      Partition: murph.partition,
      Rounds: murph.rounds_completed ?? "",
      "Pull-ups": murph.pullups,
      "Push-ups": murph.pushups,
      Squats: murph.squats,
      "Pull-up Target": murph.pullup_target,
      "Push-up Target": murph.pushup_target,
      "Squat Target": murph.squat_target,
      Notes: murph.notes || "",
      Source: murph.source,
    };
  });
  return toCsv(headers, rows);
}

export function fullJson({ workouts, injections, templates, exercises, presets, murphs }) {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      workouts,
      sets: workouts.flatMap((workout) =>
        workout.exercises.flatMap((exercise) =>
          exercise.sets.map((set) => ({
            workoutId: workout.id,
            workout: workout.name,
            date: workout.completed_at || workout.started_at,
            exercise: exercise.name,
            ...set,
          })),
        ),
      ),
      injections,
      murphs: murphs || [],
      templates,
      exercises,
      presets,
    },
    null,
    2,
  );
}
