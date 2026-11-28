import { StudentData, UserAccount } from '../types';

export interface EncryptedBackupPackage {
  format: 'academiasync-encrypted-backup';
  version: '3.1.0';
  exportedAt: string;
  userName: string;
  salt: string; // base64
  iv: string;   // base64
  ciphertext: string; // base64
}

export interface DecryptedBackupData {
  user?: Partial<UserAccount>;
  state: StudentData;
  exportedAt: string;
}

/**
 * Derives an AES-GCM 256-bit key from a user passphrase/PIN using PBKDF2
 */
async function deriveKey(passphrase: string, saltBytes: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes as BufferSource,
      iterations: 100000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function bufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

function base64ToBuffer(base64: string): ArrayBuffer {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Encrypts student data with a user passphrase/PIN
 */
export async function createEncryptedBackup(
  user: UserAccount,
  state: StudentData,
  passphrase: string
): Promise<string> {
  if (!passphrase || passphrase.trim().length === 0) {
    throw new Error('A security passphrase or PIN is required to encrypt the backup.');
  }

  const payload: DecryptedBackupData = {
    user: {
      id: user.id,
      name: user.name,
      username: user.username,
      email: user.email,
      branch: user.branch,
      collegeName: user.collegeName,
      semester: user.semester,
      classesEndDate: user.classesEndDate,
      gradingScale: user.gradingScale,
      targetCgpa: user.targetCgpa,
    },
    state,
    exportedAt: new Date().toISOString(),
  };

  const rawJson = JSON.stringify(payload);
  const enc = new TextEncoder();
  const plaintextBytes = enc.encode(rawJson);

  // Generate 16 bytes salt & 12 bytes IV
  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const iv = window.crypto.getRandomValues(new Uint8Array(12));

  const key = await deriveKey(passphrase, salt);

  const encryptedBuffer = await window.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as BufferSource,
    },
    key,
    plaintextBytes
  );

  const backupPackage: EncryptedBackupPackage = {
    format: 'academiasync-encrypted-backup',
    version: '3.1.0',
    exportedAt: new Date().toISOString(),
    userName: user.name,
    salt: bufferToBase64(salt.buffer),
    iv: bufferToBase64(iv.buffer),
    ciphertext: bufferToBase64(encryptedBuffer),
  };

  return JSON.stringify(backupPackage, null, 2);
}

/**
 * Decrypts and validates an encrypted backup package
 */
export async function restoreEncryptedBackup(
  fileContent: string,
  passphrase: string
): Promise<DecryptedBackupData> {
  let pkg: EncryptedBackupPackage;
  try {
    pkg = JSON.parse(fileContent);
  } catch {
    throw new Error('Invalid backup file: Not valid JSON.');
  }

  if (pkg.format !== 'academiasync-encrypted-backup') {
    throw new Error('Unrecognized backup format. Please select a valid .asbak file.');
  }

  if (!pkg.salt || !pkg.iv || !pkg.ciphertext) {
    throw new Error('Corrupted backup file: Missing cryptographic headers.');
  }

  const saltBytes = new Uint8Array(base64ToBuffer(pkg.salt));
  const ivBytes = new Uint8Array(base64ToBuffer(pkg.iv));
  const ciphertextBuffer = base64ToBuffer(pkg.ciphertext);

  const key = await deriveKey(passphrase, saltBytes);

  let decryptedBuffer: ArrayBuffer;
  try {
    decryptedBuffer = await window.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: ivBytes as BufferSource,
      },
      key,
      ciphertextBuffer
    );
  } catch {
    throw new Error('Decryption failed: Incorrect passphrase or corrupted backup.');
  }

  const dec = new TextDecoder();
  const decryptedJson = dec.decode(decryptedBuffer);

  const parsed = JSON.parse(decryptedJson) as DecryptedBackupData;
  if (!parsed.state || !Array.isArray(parsed.state.courses)) {
    throw new Error('Decrypted backup contains invalid student data schema.');
  }

  return parsed;
}
