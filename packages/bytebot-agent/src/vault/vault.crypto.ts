import * as crypto from 'crypto';

// Encryption key from environment or generate a default (should be set in production)
const ENCRYPTION_KEY =
  process.env.VAULT_ENCRYPTION_KEY ||
  'bytebot-vault-default-key-change-me!';

// Ensure key is 32 bytes for AES-256
const getKey = (): Buffer => {
  return crypto.scryptSync(ENCRYPTION_KEY, 'salt', 32);
};

const IV_LENGTH = 16;
const ALGORITHM = 'aes-256-cbc';

/**
 * Encrypt a string value
 */
export function encrypt(text: string): string {
  if (!text) return text;

  const iv = crypto.randomBytes(IV_LENGTH);
  const key = getKey();
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');

  // Return IV + encrypted data, separated by colon
  return `${iv.toString('hex')}:${encrypted}`;
}

/**
 * Decrypt an encrypted string
 */
export function decrypt(encryptedText: string): string {
  if (!encryptedText) return encryptedText;

  // Check if already decrypted (doesn't contain IV separator)
  if (!encryptedText.includes(':')) {
    return encryptedText;
  }

  try {
    const [ivHex, encrypted] = encryptedText.split(':');
    const iv = Buffer.from(ivHex, 'hex');
    const key = getKey();
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);

    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return decrypted;
  } catch (error) {
    // If decryption fails, return original (might be unencrypted)
    return encryptedText;
  }
}

/**
 * Check if a string appears to be encrypted
 */
export function isEncrypted(text: string): boolean {
  if (!text) return false;
  // Check for IV:data format with valid hex
  const parts = text.split(':');
  if (parts.length !== 2) return false;
  return /^[0-9a-f]{32}$/.test(parts[0]) && /^[0-9a-f]+$/.test(parts[1]);
}
