const ITERATIONS = 600000;
const enc = new TextEncoder();

export function toB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const randomB64 = (n) => toB64(crypto.getRandomValues(new Uint8Array(n)));

const material = (secret, use) => crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, [use]);
const params = (salt, iterations) => ({ name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(salt), iterations });

export async function hashPin(pin, salt = randomB64(16), iterations = ITERATIONS) {
  const bits = await crypto.subtle.deriveBits(params(salt, iterations), await material(pin, 'deriveBits'), 256);
  return { salt, iterations, hash: toB64(bits) };
}

export function sameHash(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % b.length);
  return diff === 0;
}

// The key is non-extractable: the browser can use it for automatic backups but never reveal it.
export async function backupKey(password, salt = randomB64(16), iterations = ITERATIONS) {
  const key = await crypto.subtle.deriveKey(params(salt, iterations), await material(password, 'deriveKey'),
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { key, salt, iterations };
}

export async function encrypt(key, text, header) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(header) }, key, enc.encode(text));
  return { iv: toB64(iv), data: toB64(data) };
}
export async function decrypt(key, { iv, data }, header) {
  const buf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(iv), additionalData: enc.encode(header) }, key, fromB64(data));
  return new TextDecoder().decode(buf);
}
