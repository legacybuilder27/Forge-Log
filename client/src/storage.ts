import type { MurphLive, WorkoutDraft } from "./types";

const DRAFT_KEY = "forge-log-draft";
const REST_KEY = "forge-log-rest";
const MURPH_KEY = "forge-log-murph";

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

export function loadMurphLive(): MurphLive | null {
  try {
    const raw = localStorage.getItem(MURPH_KEY);
    return raw ? (JSON.parse(raw) as MurphLive) : null;
  } catch {
    return null;
  }
}

export function saveMurphLive(state: MurphLive | null) {
  if (!state) localStorage.removeItem(MURPH_KEY);
  else localStorage.setItem(MURPH_KEY, JSON.stringify(state));
}

export function formatDuration(ms: number | null | undefined) {
  if (ms == null || !Number.isFinite(ms)) return "—";
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function parseDuration(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(":").map((part) => Number(part));
  if (parts.some((part) => !Number.isFinite(part))) return null;
  if (parts.length === 1) return Math.round(parts[0] * 1000);
  if (parts.length === 2) return Math.round((parts[0] * 60 + parts[1]) * 1000);
  if (parts.length === 3) {
    return Math.round((parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000);
  }
  return null;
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
