import axiosInstance, { onSessionCleared } from "./api";
import {
  createKeyCheck,
  createRecoveryBundle,
  decryptVaultBlob,
  deriveVaultKeyFromPassword,
  encryptVaultBlob,
  generateKdfSalt,
  openRecoveryBundle,
  verifyKeyCheck,
} from "./vaultCrypto";

// Zero-knowledge vault key: the server stores only the KDF salt and a key
// check (see PassVaultapi's services/vaultKey.js), never the key. It is
// derived here from the vault password on every unlock and kept in memory
// only -- not localStorage/sessionStorage, where an XSS could read it -- so a
// page reload or a new tab asks for the vault password again. There is no
// server-side recovery: a forgotten vault password means a locked vault.
let cachedVaultKey = null;

export const clearCachedVaultKey = () => {
  cachedVaultKey = null;
};

// Every sign-out path goes through api.js's setStoredToken(null).
onSessionCleared(clearCachedVaultKey);

export class VaultLockedError extends Error {
  constructor() {
    super("Your vault is locked -- enter your vault password to unlock it.");
    this.code = "VAULT_LOCKED";
  }
}

const fetchKeyParams = async () => {
  const { result } = await axiosInstance.post("/vault/key/params");
  return result;
};

// exists: a vault key has been set up for this account (drives the Profile
// "Set up" badge and the onboarding gate). unlocked: this tab holds the key.
export const getVaultKeyStatus = async () => {
  const params = await fetchKeyParams();
  return {
    exists: !!params?.exists,
    unlocked: !!params?.exists && cachedVaultKey !== null,
    vaultKey: params?.exists ? cachedVaultKey : null,
    hasRecoveryKey: !!params?.hasRecoveryKey,
  };
};

export const isVaultUnlocked = () => cachedVaultKey !== null;

// Derives the key from the vault password and checks it. Accounts created
// before the zero-knowledge change still have an escrowed key on the server:
// the first unlock proves the password via /vault/key/migrate (same password
// + salt => same key), which stores this device-made key check and deletes
// the server's copy.
export const unlockVault = async (vaultPassword) => {
  const params = await fetchKeyParams();
  if (!params?.exists) {
    throw new Error("Vault encryption key is not set up yet -- set it up on your Profile page first.");
  }

  const vaultKey = await deriveVaultKeyFromPassword(vaultPassword, params.kdfSalt);

  if (params.needsMigration) {
    const keyCheck = await createKeyCheck(vaultKey);
    await axiosInstance.post("/vault/key/migrate", { vaultKey, keyCheck });
  } else if (!(await verifyKeyCheck(vaultKey, params.keyCheck))) {
    throw new Error("Incorrect vault password");
  }

  cachedVaultKey = vaultKey;
  return vaultKey;
};

// New salt + key check (+ recovery key) for a vault password.
const buildKeyMaterial = async (vaultPassword) => {
  const kdfSalt = generateKdfSalt();
  const vaultKey = await deriveVaultKeyFromPassword(vaultPassword, kdfSalt);
  const keyCheck = await createKeyCheck(vaultKey);
  const { recoveryKey, recovery } = await createRecoveryBundle(vaultKey);
  return { kdfSalt, vaultKey, keyCheck, recoveryKey, recovery };
};

// The one-time, explicit setup action (Profile page's "Set up vault key"
// form): only the salt, key check and wrapped recovery data go to the
// server. Returns the recovery key for the UI to show once.
export const setupVaultKey = async (vaultPassword) => {
  const { kdfSalt, vaultKey, keyCheck, recoveryKey, recovery } = await buildKeyMaterial(vaultPassword);
  await axiosInstance.post("/vault/key/setup", { kdfSalt, keyCheck, recovery });
  cachedVaultKey = vaultKey;
  return { vaultKey, recoveryKey };
};

// Unlocks with the vault password if this tab doesn't hold the key yet --
// for actions (like creating a recovery key) that need the key itself.
export const ensureVaultUnlocked = async (vaultPassword) => {
  if (cachedVaultKey) return cachedVaultKey;
  return unlockVault(vaultPassword);
};

// Profile > "Create recovery key": a new key replaces any earlier one.
// code: 6-digit 2FA code when 2FA is on (the server checks it).
export const createRecoveryKey = async ({ code } = {}) => {
  const vaultKey = await requireVaultKey();
  const { recoveryKey, recovery } = await createRecoveryBundle(vaultKey);
  await axiosInstance.post("/vault/key/recovery/set", { recovery, code: code || undefined });
  return recoveryKey;
};

const VAULT_FILE_KINDS = ["accounts", "notes"];

// Forgot the vault password, have the recovery key: open the vault with the
// recovery key, re-encrypt both Drive files under a key from the new vault
// password, and register it all (plus a fresh recovery key -- the old one
// only opens the old key). Returns the NEW recovery key for the UI to show.
export const recoverVaultWithRecoveryKey = async ({ recoveryKey, newVaultPassword }) => {
  const { result: params } = await axiosInstance.post("/vault/key/recovery/params");
  const { vaultKey: oldVaultKey, auth } = await openRecoveryBundle(
    recoveryKey,
    params.recoveryWrappedKey,
    params.recoverySalt
  );
  if (params.keyCheck && !(await verifyKeyCheck(oldVaultKey, params.keyCheck))) {
    throw new Error("This recovery key belongs to an older vault password -- use your newest recovery key");
  }

  const next = await buildKeyMaterial(newVaultPassword);

  const blobs = {};
  const expectedRevisionIds = {};
  let driveConnected = true;
  for (const kind of VAULT_FILE_KINDS) {
    let file;
    try {
      ({ result: file } = await axiosInstance.get("/vault/data", { params: { vaultType: kind } }));
    } catch (err) {
      if (err?.code === "DRIVE_NOT_CONNECTED" || err?.code === "DRIVE_REAUTH_REQUIRED") {
        // The server only allows this if the vault holds no entries.
        driveConnected = false;
        break;
      }
      throw err;
    }
    if (!file?.blob) continue;
    const contents = await decryptVaultBlob(oldVaultKey, file.blob);
    blobs[kind] = await encryptVaultBlob(next.vaultKey, contents);
    expectedRevisionIds[kind] = file.revisionId;
  }

  await axiosInstance.post("/vault/key/recovery/complete", {
    recoveryAuth: auth,
    kdfSalt: next.kdfSalt,
    keyCheck: next.keyCheck,
    recovery: next.recovery,
    blobs: driveConnected ? blobs : {},
    expectedRevisionIds: driveConnected ? expectedRevisionIds : {},
  });

  cachedVaultKey = next.vaultKey;
  return next.recoveryKey;
};

// Forgot the vault password, no recovery key: erase the vault so a new
// vault password can be set. Needs `confirmation` === "RESET" and either a
// 2FA code (2FA on) or the account password (2FA off, account has one).
export const resetVault = async ({ confirmation, code, password }) => {
  await axiosInstance.post("/vault/key/reset", {
    confirmation,
    code: code || undefined,
    password: password || undefined,
  });
  cachedVaultKey = null;
};

// For encrypt/decrypt call sites -- the page must have unlocked the vault
// first (useVault exposes vaultLocked + unlock for that).
export const requireVaultKey = async () => {
  if (!cachedVaultKey) throw new VaultLockedError();
  return cachedVaultKey;
};
