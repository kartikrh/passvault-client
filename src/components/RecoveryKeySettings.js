"use client";

import { useState } from "react";
import { Alert, Badge, FormGroup, Label } from "reactstrap";
import PasswordInput from "@/components/PasswordInput";
import OtpDigitInput from "@/components/OtpDigitInput";
import RecoveryKeyDisplay from "@/components/RecoveryKeyDisplay";
import { createRecoveryKey, ensureVaultUnlocked, isVaultUnlocked } from "@/lib/vaultKey";

const CODE_LENGTH = 6;
const EMPTY_DIGITS = Array(CODE_LENGTH).fill("");

// Profile > Vault security, once a vault key exists: create (or replace) the
// recovery key. Making one needs the vault key itself, so a tab that hasn't
// unlocked the vault asks for the vault password first; a 2FA code is asked
// when 2FA is on (PassVaultapi's setRecoveryKeyService checks it).
export default function RecoveryKeySettings({ hasRecoveryKey, otpEnabled, onChanged }) {
  const [mode, setMode] = useState("idle"); // "idle" | "form" | "show"
  const [vaultPassword, setVaultPassword] = useState("");
  const [digits, setDigits] = useState(EMPTY_DIGITS);
  const [newKey, setNewKey] = useState(null);
  const [error, setError] = useState(null);
  const [working, setWorking] = useState(false);
  const needsVaultPassword = !isVaultUnlocked();

  const reset = () => {
    setMode("idle");
    setVaultPassword("");
    setDigits(EMPTY_DIGITS);
    setError(null);
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setError(null);
    const code = digits.join("");
    if (otpEnabled && code.length !== CODE_LENGTH) {
      setError("Enter the 6-digit code from your authenticator app.");
      return;
    }
    setWorking(true);
    try {
      if (needsVaultPassword) await ensureVaultUnlocked(vaultPassword);
      const recoveryKey = await createRecoveryKey({ code: otpEnabled ? code : undefined });
      setNewKey(recoveryKey);
      setMode("show");
    } catch (err) {
      setError(err?.message || "Could not create a recovery key.");
      setDigits(EMPTY_DIGITS);
    } finally {
      setWorking(false);
    }
  };

  if (mode === "show" && newKey) {
    return (
      <div className="mt-3">
        <div className="fw-semibold mb-2">Your new recovery key</div>
        <RecoveryKeyDisplay
          recoveryKey={newKey}
          doneLabel="Done"
          onDone={() => {
            setNewKey(null);
            reset();
            onChanged?.();
          }}
        />
      </div>
    );
  }

  return (
    <div className="mt-3 pt-3 border-top">
      <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-2">
        <div className="fw-semibold">Recovery key</div>
        {hasRecoveryKey ? (
          <Badge color="success">
            <i className="bx bx-check me-1" />
            Created
          </Badge>
        ) : (
          <Badge color="warning">Not created</Badge>
        )}
      </div>

      {hasRecoveryKey ? (
        <p className="text-muted small">
          Opens your vault if you forget your vault password. Lost it? Create a new one -- the old key stops
          working.
        </p>
      ) : (
        <Alert color="warning" className="py-2 px-3 small">
          You don&apos;t have a recovery key yet. Without one, a forgotten vault password means resetting your
          vault and losing everything in it.
        </Alert>
      )}

      {mode === "idle" ? (
        <button type="button" className="btn btn-outline-primary btn-sm" onClick={() => setMode("form")}>
          {hasRecoveryKey ? "Create a new recovery key" : "Create recovery key"}
        </button>
      ) : (
        <form onSubmit={handleCreate}>
          {error ? (
            <Alert color="danger" className="py-2 px-3">
              {error}
            </Alert>
          ) : null}

          {needsVaultPassword ? (
            <FormGroup>
              <Label className="form-label">Vault password</Label>
              <PasswordInput
                value={vaultPassword}
                onChange={(e) => setVaultPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </FormGroup>
          ) : null}

          {otpEnabled ? (
            <FormGroup>
              <Label className="form-label">Code from your authenticator app</Label>
              <div className="d-flex">
                <OtpDigitInput
                  digits={digits}
                  onDigitsChange={setDigits}
                  disabled={working}
                  onComplete={() => {}}
                />
              </div>
            </FormGroup>
          ) : null}

          <div className="d-flex gap-2">
            <button type="submit" className="btn btn-primary btn-sm" disabled={working}>
              {working ? "Creating..." : "Create"}
            </button>
            <button type="button" className="btn btn-light btn-sm" onClick={reset} disabled={working}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
