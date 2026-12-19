export type Tab = "workout" | "murph" | "injections" | "history" | "templates";

export type Exercise = {
  id: number;
  name: string;
  created_at: string;
};

export type TemplateExercise = {
  id: number;
  exerciseId: number;
  name: string;
  sortOrder: number;
};

export type Template = {
  id: number;
  name: string;
  sort_order: number;
  exercises: TemplateExercise[];
};

export type LoggedSet = {
  id?: number;
  set_number?: number;
  weight: number | null;
  reps: number | null;
  completed: boolean;
};

export type WorkoutExercise = {
  id?: number;
  exercise_id?: number | null;
  exerciseId?: number | null;
  name: string;
  notes: string;
  sets: LoggedSet[];
};

export type Workout = {
  id: number;
  name: string;
  started_at: string;
  completed_at: string | null;
  notes: string;
  status: string;
  exercises: WorkoutExercise[];
};

export type DraftSet = {
  key: string;
  weight: string;
  reps: string;
  completed: boolean;
};

export type DraftExercise = {
  key: string;
  exerciseId: number | null;
  name: string;
  notes: string;
  previous: LoggedSet[];
  sets: DraftSet[];
};

export type WorkoutDraft = {
  localId: string;
  editingWorkoutId: number | null;
  name: string;
  startedAt: string;
  notes: string;
  exercises: DraftExercise[];
};

export type Preset = {
  id: number;
  name: string;
  default_unit: string;
  sort_order: number;
};

export type Injection = {
  id: number;
  injected_at: string;
  substance: string;
  dose: number;
  unit: string;
  injection_type: string;
  notes: string;
};

export type Settings = {
  restAutoStart?: string;
  weightUnit?: string;
};

export type MurphPartition = "cindy" | "tens" | "straight" | "custom";

export type MurphWorkout = {
  id: number;
  performed_at: string;
  total_ms: number;
  mile1_ms: number | null;
  calisthenics_ms: number | null;
  mile2_ms: number | null;
  vest_lb: number;
  partition: string;
  rounds_completed: number | null;
  pullups: number;
  pushups: number;
  squats: number;
  pullup_target: number;
  pushup_target: number;
  squat_target: number;
  notes: string;
  source: string;
};

export type MurphPrs = {
  fastestOverall: MurphWorkout | null;
  fastestVest20: MurphWorkout | null;
  fastestUnvested: MurphWorkout | null;
};

export type MurphPhase = "idle" | "mile1" | "calisthenics" | "mile2" | "done";

export type MurphLive = {
  accumulatedMs: number;
  startedAt: number | null;
  running: boolean;
  phase: MurphPhase;
  mile1Ms: number | null;
  calisthenicsMs: number | null;
  mile2Ms: number | null;
  phaseStartedElapsedMs: number;
  partition: MurphPartition;
  rounds: number;
  pullups: number;
  pushups: number;
  squats: number;
  pullupTarget: number;
  pushupTarget: number;
  squatTarget: number;
  vestMode: "none" | "20" | "custom";
  vestLb: number;
  notes: string;
  performedAt: string;
};

export type Bootstrap = {
  exercises: Exercise[];
  templates: Template[];
  presets: Preset[];
  settings: Settings;
  draft: { payload: WorkoutDraft; updatedAt: string } | null;
  recentWorkouts: Workout[];
  lastInjection: Injection | null;
};
