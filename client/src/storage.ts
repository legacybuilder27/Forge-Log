import type { WorkoutDraft } from "./types";

const DRAFT_KEY = "forge-log-draft";
const REST_KEY = "forge-log-rest";

export function loadLocalDraft(): WorkoutDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? (JSON.parse(raw) as WorkoutDraft) : null;
  } catch {
    return null;
  }
}

export function saveLocalDraft(draft: WorkoutDraft | null) {
  if (!draft) localStorage.removeItem(DRAFT_KEY);
  else localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
}

export type RestState = {
  endsAt: number | null;
  remainingMs: number;
  running: boolean;
  durationMs: number;
};

export function loadRestState(): RestState | null {
  try {
    const raw = localStorage.getItem(REST_KEY);
    return raw ? (JSON.parse(raw) as RestState) : null;
  } catch {
    return null;
  }
}

export function saveRestState(state: RestState | null) {
  if (!state) localStorage.removeItem(REST_KEY);
  else localStorage.setItem(REST_KEY, JSON.stringify(state));
}

export function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function toLocalInputValue(iso?: string) {
  const date = iso ? new Date(iso) : new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromLocalInputValue(value: string) {
  return new Date(value).toISOString();
}

export function formatWhen(iso: string) {
  const date = new Date(iso);
  return date.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatDay(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}
