import { safeStorage } from 'electron'

export function encryptSecret(value: string): string {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure storage is not available on this PC, so the token cannot be saved.')
  }
  return safeStorage.encryptString(value).toString('base64')
}

export function decryptSecret(encoded: string): string {
  return safeStorage.decryptString(Buffer.from(encoded, 'base64'))
}
