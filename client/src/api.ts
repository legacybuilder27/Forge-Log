async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(options?.headers || {}) },
    ...options,
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = await response.json();
      if (body?.error) message = body.error;
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const api = {
  authStatus: () =>
    request<{ pinRequired: boolean; unlocked: boolean }>("/api/auth/status"),
  unlock: (pin: string) =>
    request<{ pinRequired: boolean; unlocked: boolean }>("/api/auth/unlock", {
      method: "POST",
      body: JSON.stringify({ pin }),
    }),
  lock: () =>
    request<{ pinRequired: boolean; unlocked: boolean }>("/api/auth/lock", {
      method: "POST",
    }),
  bootstrap: () => request<import("./types").Bootstrap>("/api/bootstrap"),
  exercises: () => request<import("./types").Exercise[]>("/api/exercises"),
  createExercise: (name: string) =>
    request<import("./types").Exercise>("/api/exercises", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  renameExercise: (id: number, name: string) =>
    request(`/api/exercises/${id}`, { method: "PATCH", body: JSON.stringify({ name }) }),
  deleteExercise: (id: number) =>
    request(`/api/exercises/${id}`, { method: "DELETE" }),
  previousSets: (id: number, excludeWorkoutId?: number | null) =>
    request<import("./types").LoggedSet[]>(
      `/api/exercises/${id}/previous${excludeWorkoutId ? `?excludeWorkoutId=${excludeWorkoutId}` : ""}`,
    ),
  exerciseHistory: (id: number) => request<any>(`/api/exercises/${id}/history`),
  templates: () => request<import("./types").Template[]>("/api/templates"),
  createTemplate: (payload: unknown) =>
    request("/api/templates", { method: "POST", body: JSON.stringify(payload) }),
  updateTemplate: (id: number, payload: unknown) =>
    request(`/api/templates/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  reorderTemplates: (ids: number[]) =>
    request("/api/templates/reorder", { method: "PUT", body: JSON.stringify({ ids }) }),
  deleteTemplate: (id: number) =>
    request(`/api/templates/${id}`, { method: "DELETE" }),
  workouts: () => request<import("./types").Workout[]>("/api/workouts"),
  workout: (id: number) => request<import("./types").Workout>(`/api/workouts/${id}`),
  saveWorkout: (payload: unknown) =>
    request<import("./types").Workout>("/api/workouts", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateWorkout: (id: number, payload: unknown) =>
    request<import("./types").Workout>(`/api/workouts/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteWorkout: (id: number) =>
    request(`/api/workouts/${id}`, { method: "DELETE" }),
  presets: () => request<import("./types").Preset[]>("/api/presets"),
  createPreset: (payload: unknown) =>
    request("/api/presets", { method: "POST", body: JSON.stringify(payload) }),
  updatePreset: (id: number, payload: unknown) =>
    request(`/api/presets/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deletePreset: (id: number) => request(`/api/presets/${id}`, { method: "DELETE" }),
  injections: () => request<import("./types").Injection[]>("/api/injections"),
  createInjection: (payload: unknown) =>
    request("/api/injections", { method: "POST", body: JSON.stringify(payload) }),
  updateInjection: (id: number, payload: unknown) =>
    request(`/api/injections/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteInjection: (id: number) =>
    request(`/api/injections/${id}`, { method: "DELETE" }),
  repeatLast: () => request("/api/injections/repeat-last", { method: "POST" }),
  repeatDay: () => request("/api/injections/repeat-day", { method: "POST" }),
  saveDraft: (payload: unknown) =>
    request("/api/draft", { method: "PUT", body: JSON.stringify(payload) }),
  clearDraft: () => request("/api/draft", { method: "DELETE" }),
  saveSettings: (payload: unknown) =>
    request<import("./types").Settings>("/api/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  murphs: () => request<import("./types").MurphWorkout[]>("/api/murph"),
  murphPrs: () => request<import("./types").MurphPrs>("/api/murph/prs"),
  saveMurph: (payload: unknown) =>
    request<import("./types").MurphWorkout>("/api/murph", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateMurph: (id: number, payload: unknown) =>
    request<import("./types").MurphWorkout>(`/api/murph/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteMurph: (id: number) => request(`/api/murph/${id}`, { method: "DELETE" }),
};
