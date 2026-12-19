"use client";

import { useState } from "react";
import { Alert, FormGroup, Input, Label, Modal, ModalBody, ModalHeader } from "reactstrap";
import PasswordInput from "@/components/PasswordInput";
import PasswordStrengthMeter from "@/components/PasswordStrengthMeter";
import OtpDigitInput from "@/components/OtpDigitInput";
import RecoveryKeyDisplay from "@/components/RecoveryKeyDisplay";
import { isPasswordStrongEnough } from "@/utils/passwordStrength";
import { recoverVaultWithRecoveryKey, resetVault } from "@/lib/vaultKey";

const CODE_LENGTH = 6;
const EMPTY_DIGITS = Array(CODE_LENGTH).fill("");
const RESET_WORD = "RESET";

const driveHint = (err) =>
  err?.code === "DRIVE_NOT_CONNECTED" || err?.code === "DRIVE_REAUTH_REQUIRED"
    ? " Reconnect Google Drive on your Profile page, then try again."
    : "";

// Opened from VaultUnlockForm's "Forgot vault password?". Two ways out:
//   * recovery key -> choose a new vault password, keep everything
//     (lib/vaultKey.js recoverVaultWithRecoveryKey), then show the NEW
//     recovery key, since the old one stops working;
//   * reset -> erase the vault and start over (lib/vaultKey.js resetVault),
//     confirmed with "RESET" plus a 2FA code (2FA on) or the account
//     password (2FA off, account has a password).
export default function VaultRecoveryModal({ isOpen, onClose, otpEnabled, hasPassword, onRecovered, onReset }) {
  const [mode, setMode] = useState("choose"); // "choose" | "recover" | "showKey" | "reset"
  const [recoveryKey, setRecoveryKey] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [newRecoveryKey, setNewRecoveryKey] = useState(null);
  const [confirmation, setConfirmation] = useState("");
  const [accountPassword, setAccountPassword] = useState("");
  const [digits, setDigits] = useState(EMPTY_DIGITS);
  const [error, setError] = useState(null);
  const [working, setWorking] = useState(false);

  const clearForm = () => {
    setRecoveryKey("");
    setNewPassword("");
    setConfirmPassword("");
    setConfirmation("");
    setAccountPassword("");
    setDigits(EMPTY_DIGITS);
    setError(null);
  };

  const close = () => {
    if (working) return;
    // Never close away a recovery key the user hasn't confirmed saving.
    if (mode === "showKey") return;
    clearForm();
    setMode("choose");
    onClose();
  };

  const goTo = (next) => {
    clearForm();
    setMode(next);
  };

  const handleRecover = async (e) => {
    e.preventDefault();
    setError(null);
    if (!isPasswordStrongEnough(newPassword)) {
      setError("Please choose a stronger vault password (see the strength meter).");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New vault password and confirmation do not match.");
      return;
    }
    setWorking(true);
    try {
      const key = await recoverVaultWithRecoveryKey({ recoveryKey, newVaultPassword: newPassword });
      clearForm();
      setNewRecoveryKey(key);
      setMode("showKey");
    } catch (err) {
      setError((err?.message || "Could not recover your vault.") + driveHint(err));
    } finally {
      setWorking(false);
    }
  };

  const handleRecoveredDone = () => {
    setNewRecoveryKey(null);
    setMode("choose");
    onRecovered();
  };

  const handleReset = async (e) => {
    e.preventDefault();
    setError(null);
    const code = digits.join("");
    if (confirmation.trim().toUpperCase() !== RESET_WORD) {
      setError(`Type ${RESET_WORD} to confirm.`);
      return;
    }
    if (otpEnabled && code.length !== CODE_LENGTH) {
      setError("Enter the 6-digit code from your authenticator app.");
      return;
    }
    setWorking(true);
    try {
      await resetVault({
        confirmation: RESET_WORD,
        code: otpEnabled ? code : undefined,
        password: !otpEnabled && hasPassword ? accountPassword : undefined,
      });
      clearForm();
      setMode("choose");
      onReset();
    } catch (err) {
      setError((err?.message || "Could not reset your vault.") + driveHint(err));
      setDigits(EMPTY_DIGITS);
    } finally {
      setWorking(false);
    }
  };

  const errorAlert = error ? (
    <Alert color="danger" className="py-2 px-3">
      {error}
    </Alert>
  ) : null;

  return (
    <Modal isOpen={isOpen} toggle={close} centered backdrop={mode === "showKey" ? "static" : true}>
      <ModalHeader toggle={mode === "showKey" ? undefined : close}>
        {mode === "recover"
          ? "Use your recovery key"
          : mode === "showKey"
            ? "Vault recovered"
            : mode === "reset"
              ? "Reset your vault"
              : "Forgot your vault password?"}
      </ModalHeader>
      <ModalBody>
        {mode === "choose" ? (
          <>
            <p className="text-muted small">
              PassVault never sees your vault password, so it can&apos;t be emailed or reset for you. Choose how to
              get back in:
            </p>
            <button
              type="button"
              className="btn btn-primary w-100 mb-2 text-start"
              onClick={() => goTo("recover")}
            >
              <i className="bx bx-key me-2" />
              I have my recovery key
              <div className="small opacity-75">Set a new vault password and keep all your data.</div>
            </button>
            <button
              type="button"
              className="btn btn-outline-danger w-100 text-start"
              onClick={() => goTo("reset")}
            >
              <i className="bx bx-reset me-2" />
              I don&apos;t have a recovery key
              <div className="small opacity-75">Reset the vault and start over. Saved data is erased.</div>
            </button>
          </>
        ) : null}

        {mode === "recover" ? (
          <form onSubmit={handleRecover}>
            {errorAlert}
            <FormGroup>
              <Label className="form-label">Recovery key</Label>
              <Input
                value={recoveryKey}
                onChange={(e) => setRecoveryKey(e.target.value)}
                placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                className="font-monospace"
                autoComplete="off"
                spellCheck={false}
                autoFocus
                required
              />
            </FormGroup>
            <FormGroup>
              <Label className="form-label">New vault password</Label>
              <PasswordInput
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
              <PasswordStrengthMeter password={newPassword} />
            </FormGroup>
            <FormGroup>
              <Label className="form-label">Confirm new vault password</Label>
              <PasswordInput
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
            </FormGroup>
            <p className="text-muted small">
              Your vault is re-encrypted with the new password on this device. Keep this tab open until it
              finishes.
            </p>
            <div className="d-flex gap-2">
              <button type="submit" className="btn btn-primary btn-sm" disabled={working}>
                {working ? "Recovering..." : "Recover vault"}
              </button>
              <button type="button" className="btn btn-light btn-sm" onClick={() => goTo("choose")} disabled={working}>
                Back
              </button>
            </div>
          </form>
        ) : null}

        {mode === "showKey" && newRecoveryKey ? (
          <>
            <Alert color="success" className="py-2 px-3 small">
              Your vault password has been changed and your vault is unlocked. Your old recovery key no longer
              works -- here is your new one.
            </Alert>
            <RecoveryKeyDisplay recoveryKey={newRecoveryKey} onDone={handleRecoveredDone} doneLabel="Open my vault" />
          </>
        ) : null}

        {mode === "reset" ? (
          <form onSubmit={handleReset}>
            {errorAlert}
            <Alert color="danger" className="py-2 px-3 small">
              <strong>This permanently erases every saved account and note</strong> (the encrypted files are
              deleted from your Google Drive too). It can&apos;t be undone. Afterwards you&apos;ll choose a new vault
              password and start with an empty vault.
            </Alert>
            <FormGroup>
              <Label className="form-label">
                Type <strong>{RESET_WORD}</strong> to confirm
              </Label>
              <Input
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                autoComplete="off"
                required
              />
            </FormGroup>
            {otpEnabled ? (
              <FormGroup>
                <Label className="form-label">Code from your authenticator app</Label>
                <div className="d-flex">
                  <OtpDigitInput digits={digits} onDigitsChange={setDigits} disabled={working} onComplete={() => {}} />
                </div>
              </FormGroup>
            ) : hasPassword ? (
              <FormGroup>
                <Label className="form-label">Account password</Label>
                <PasswordInput
                  value={accountPassword}
                  onChange={(e) => setAccountPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
                <div className="form-text">The password you sign in to PassVault with -- not the vault password.</div>
              </FormGroup>
            ) : null}
            <div className="d-flex gap-2">
              <button type="submit" className="btn btn-danger btn-sm" disabled={working}>
                {working ? "Resetting..." : "Erase and reset vault"}
              </button>
              <button type="button" className="btn btn-light btn-sm" onClick={() => goTo("choose")} disabled={working}>
                Back
              </button>
            </div>
          </form>
        ) : null}
      </ModalBody>
    </Modal>
  );
}
