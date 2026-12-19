import { useState } from "react";
import { api } from "./api";

export default function PinLock({ onUnlocked }: { onUnlocked: () => void }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (value = pin) => {
    if (!value) return;
    setBusy(true);
    setError("");
    try {
      await api.unlock(value);
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Incorrect PIN");
      setPin("");
    } finally {
      setBusy(false);
    }
  };

  const press = (digit: string) => {
    const next = `${pin}${digit}`.slice(0, 12);
    setPin(next);
  };

  return (
    <div className="app pin-screen">
      <div className="card stack pin-card">
        <h1>Lincoln Log</h1>
        <p className="muted">Enter your PIN to unlock</p>
        <div className="pin-dots" aria-label="PIN entry">
          {Array.from({ length: Math.max(4, pin.length) }).map((_, index) => (
            <span key={index} className={index < pin.length ? "on" : ""} />
          ))}
        </div>
        {error && <p className="pin-error">{error}</p>}
        <div className="pin-pad">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map((key) =>
            key ? (
              <button
                key={key}
                className="btn secondary"
                onClick={() => (key === "⌫" ? setPin(pin.slice(0, -1)) : press(key))}
              >
                {key}
              </button>
            ) : (
              <span key="blank" />
            ),
          )}
        </div>
        <button className="btn block" disabled={busy || !pin} onClick={() => submit()}>
          Unlock
        </button>
      </div>
    </div>
  );
}
