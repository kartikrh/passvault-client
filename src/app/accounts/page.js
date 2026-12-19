"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, Container } from "reactstrap";
import { useAuthToken } from "@/lib/useAuthToken";
import { useProfile } from "@/lib/useProfile";
import { useWhitelabel } from "@/lib/useWhitelabel";
import { useVault } from "@/lib/useVault";
import { VaultFileKind } from "@/lib/vaultData";
import DashboardHeader from "@/components/DashboardHeader";
import DriveConnectionStatus from "@/components/DriveConnectionStatus";
import VaultUnlockForm from "@/components/VaultUnlockForm";
import AddAccountForm from "@/components/AddAccountForm";
import VaultAccountList from "@/components/VaultAccountList";
import AccountListSkeleton from "@/components/AccountListSkeleton";
import RefreshButton from "@/components/RefreshButton";
import HiddenEntriesToggle from "@/components/HiddenEntriesToggle";

// The vault's real home -- listing, filtering, adding, and editing saved
// accounts. Gated the same way /dashboard used to be: vault key first (see
// useVault), then Drive, before anything here can render.
export default function AccountsPage() {
  const router = useRouter();
  const { token, checked } = useAuthToken();
  const { client, setClient } = useProfile(!!token);
  const { whitelabel } = useWhitelabel();
  const {
    vaultKeyReady,
    vaultLocked,
    unlock,
    markUnlocked,
    onVaultReset,
    driveConnected,
    accounts,
    loading,
    error,
    driveReauthRequired,
    addAccount,
    updateAccount,
    deleteEntry,
    onDriveConnected,
    refresh,
  } = useVault(!!token, client?.driveConnected ?? null, VaultFileKind.ACCOUNTS);
  const [hiddenRevealed, setHiddenRevealed] = useState(false);
  const hiddenCount = useMemo(() => accounts.filter((entry) => entry.hidden).length, [accounts]);

  useEffect(() => {
    if (checked && !token) {
      router.replace("/login");
    }
  }, [checked, token, router]);

  // Patches the profile's driveConnected in sync with useVault's own
  // gating state -- keeps DashboardHeader's nav-visibility (which reads
  // client.driveConnected via useOnboardingStatus) correct without waiting
  // on a fresh profile fetch.
  const handleDriveConnected = () => {
    setClient((prev) => prev && { ...prev, driveConnected: true });
    onDriveConnected();
  };

  if (!token) return null;

  return (
    <div className="min-vh-100">
      <DashboardHeader client={client} onClientUpdated={setClient} />

      <Container fluid className="py-5 px-4">
        {vaultKeyReady === null ? <p className="text-muted">Checking your vault...</p> : null}

        {vaultLocked ? (
          <VaultUnlockForm
            onUnlock={unlock}
            onRecovered={markUnlocked}
            onReset={onVaultReset}
            otpEnabled={client?.otpEnabled}
            hasPassword={client?.hasPassword}
          />
        ) : null}

        {/* Drive must be connected before a vault can exist -- once it is,
            this prompt has nothing left to say and gets out of the way. */}
        {vaultKeyReady && driveConnected === false ? (
          <Card className="mb-3">
            <CardBody className="p-4">
              <DriveConnectionStatus
                googleClientId={whitelabel?.googleKey}
                connected={driveConnected === true}
                onConnected={handleDriveConnected}
              />
            </CardBody>
          </Card>
        ) : null}

        {vaultKeyReady && driveConnected === null ? (
          <p className="text-muted">Checking your Google Drive connection...</p>
        ) : null}

        {/* The server already dropped the dead refresh token (see
            PassVaultapi's DRIVE_REAUTH_REQUIRED handling), so `connected` is
            forced false here to show the Connect button again, even though
            `driveConnected` (from the profile fetched before this happened)
            still says true until the next profile reload. */}
        {vaultKeyReady && driveConnected && driveReauthRequired ? (
          <Card className="mb-3">
            <CardBody className="p-4">
              <p className="text-danger small mb-3">
                Your Google Drive connection has expired or was revoked. Reconnect to keep using your vault.
              </p>
              <DriveConnectionStatus
                googleClientId={whitelabel?.googleKey}
                connected={false}
                onConnected={handleDriveConnected}
              />
            </CardBody>
          </Card>
        ) : null}

        {vaultKeyReady && driveConnected && !driveReauthRequired ? (
          <Card>
            <CardBody className="p-4">
              <div className="d-flex align-items-center justify-content-between mb-3">
                <h5 className="mb-0">Your accounts</h5>
                <div className="d-flex align-items-center gap-2">
                  <RefreshButton onRefresh={refresh} />
                  <AddAccountForm onAdd={addAccount} />
                  <HiddenEntriesToggle
                    count={hiddenCount}
                    revealed={hiddenRevealed}
                    otpEnabled={client?.otpEnabled}
                    onReveal={() => setHiddenRevealed(true)}
                    onHideAgain={() => setHiddenRevealed(false)}
                    label="accounts"
                  />
                </div>
              </div>

              {error ? <p className="text-danger small">{error}</p> : null}
              {loading ? (
                <AccountListSkeleton />
              ) : (
                <VaultAccountList
                  entries={accounts}
                  onUpdate={updateAccount}
                  onDelete={deleteEntry}
                  popupIntervalSeconds={client?.popupIntervalSeconds}
                  otpEnabled={client?.otpEnabled}
                  showHidden={hiddenRevealed}
                />
              )}
            </CardBody>
          </Card>
        ) : null}
      </Container>
    </div>
  );
}
