import { safeStorage } from 'electron'

function unavailableMessage(): string {
  if (process.platform === 'linux') {
    return 'Secure storage is not available. Start a keyring service such as GNOME Keyring or KWallet, then restart SocialHub.'
  }
  return 'Secure storage is not available on this PC, so the secret cannot be saved.'
}

function assertSecureStorage(): void {
  if (!safeStorage.isEncryptionAvailable()) throw new Error(unavailableMessage())
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') {
    throw new Error(unavailableMessage())
  }
}

export function encryptSecret(value: string): string {
  assertSecureStorage()
  return safeStorage.encryptString(value).toString('base64')
}

export function decryptSecret(encoded: string): string {
  return safeStorage.decryptString(Buffer.from(encoded, 'base64'))
}
