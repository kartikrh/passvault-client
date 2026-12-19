"use client";

import { useState } from "react";
import { Alert, FormGroup, Input, Label } from "reactstrap";

// Shows a freshly made recovery key exactly once (vault setup, Profile >
// create recovery key, and after a recovery). PassVault never stores it, so
// the user must confirm they saved it before moving on.
export default function RecoveryKeyDisplay({ recoveryKey, onDone, doneLabel = "Continue" }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(recoveryKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleDownload = () => {
    const text = [
      "PassVault vault recovery key",
      "",
      recoveryKey,
      "",
      "Use this if you forget your vault password: on the unlock screen choose",
      '"Forgot vault password?" > "I have my recovery key".',
      "Keep it private and offline. Anyone with this key and your PassVault login can open your vault.",
      "",
      `Created: ${new Date().toLocaleString()}`,
    ].join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "passvault-recovery-key.txt";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <Alert color="warning" className="py-2 px-3 small">
        <strong>Save your recovery key now.</strong> It&apos;s the only way to open your vault if you forget
        your vault password. PassVault can&apos;t show it again.
      </Alert>

      <div
        className="border rounded p-3 mb-3 text-center fw-bold font-monospace user-select-all"
        style={{ fontSize: "1.05rem", letterSpacing: "0.08em", wordBreak: "break-all" }}
      >
        {recoveryKey}
      </div>

      <div className="d-flex flex-wrap gap-2 mb-3">
        <button type="button" className="btn btn-outline-primary btn-sm" onClick={handleCopy}>
          <i className="bx bx-copy me-1" />
          {copied ? "Copied" : "Copy"}
        </button>
        <button type="button" className="btn btn-outline-primary btn-sm" onClick={handleDownload}>
          <i className="bx bx-download me-1" />
          Download .txt
        </button>
      </div>

      <FormGroup check className="mb-3">
        <Input
          id="recovery-key-saved"
          type="checkbox"
          checked={saved}
          onChange={(e) => setSaved(e.target.checked)}
        />
        <Label check htmlFor="recovery-key-saved" className="small">
          I&apos;ve saved my recovery key somewhere safe
        </Label>
      </FormGroup>

      <button type="button" className="btn btn-primary btn-sm" disabled={!saved} onClick={onDone}>
        {doneLabel}
      </button>
    </div>
  );
}
