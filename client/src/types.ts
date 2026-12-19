export type Tab = "workout" | "injections" | "history" | "templates";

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

export type Bootstrap = {
  exercises: Exercise[];
  templates: Template[];
  presets: Preset[];
  settings: Settings;
  draft: { payload: WorkoutDraft; updatedAt: string } | null;
  recentWorkouts: Workout[];
  lastInjection: Injection | null;
};
