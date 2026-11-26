import crypto from 'crypto';

/** ECPay AIO CheckMacValue uses .NET-style URL encoding quirks. */
export function ecpayUrlEncode(value) {
  return encodeURIComponent(String(value ?? ''))
    .replace(/%20/g, '+')
    .replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%2[Dd]/g, '-')
    .replace(/%5[Ff]/g, '_')
    .replace(/%2[Ee]/g, '.')
    .replace(/%21/g, '!')
    .replace(/%2[Aa]/g, '*')
    .replace(/%28/g, '(')
    .replace(/%29/g, ')')
    .replace(/%20/g, '+');
}

/** PHP urlencode: space → +, and encode !'()*~ */
export function phpUrlEncode(value) {
  return encodeURIComponent(String(value ?? ''))
    .replace(/[!'()*~]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%20/g, '+');
}

export function phpUrlDecode(value) {
  return decodeURIComponent(String(value ?? '').replace(/\+/g, ' '));
}

export function buildCheckMacValue(params, hashKey, hashIV) {
  const entries = Object.entries(params)
    .filter(([key, value]) => key !== 'CheckMacValue' && value !== undefined && value !== null)
    .map(([key, value]) => [key, String(value)])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const raw = `HashKey=${hashKey}&${entries
    .map(([key, value]) => `${key}=${value}`)
    .join('&')}&HashIV=${hashIV}`;
  const encoded = ecpayUrlEncode(raw).toLowerCase();
  return crypto.createHash('sha256').update(encoded).digest('hex').toUpperCase();
}

export function verifyCheckMacValue(params, hashKey, hashIV) {
  const expected = String(params?.CheckMacValue || '').toUpperCase();
  if (!expected) return false;
  return buildCheckMacValue(params, hashKey, hashIV) === expected;
}

function assertAesKeyIv(hashKey, hashIV) {
  const keyLen = Buffer.byteLength(hashKey, 'utf8');
  const ivLen = Buffer.byteLength(hashIV, 'utf8');
  if (keyLen !== 16) {
    throw new Error(`ECPay invoice HashKey must be 16 bytes, got ${keyLen}`);
  }
  if (ivLen !== 16) {
    throw new Error(`ECPay invoice HashIV must be 16 bytes, got ${ivLen}`);
  }
}

export function aesEncrypt(plaintext, hashKey, hashIV) {
  assertAesKeyIv(hashKey, hashIV);
  const cipher = crypto.createCipheriv('aes-128-cbc', hashKey, hashIV);
  return Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]).toString(
    'base64'
  );
}

export function aesDecrypt(base64, hashKey, hashIV) {
  assertAesKeyIv(hashKey, hashIV);
  const decipher = crypto.createDecipheriv('aes-128-cbc', hashKey, hashIV);
  return Buffer.concat([
    decipher.update(Buffer.from(String(base64), 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

/** Invoice API Data: JSON → PHP urlencode → AES-128-CBC → Base64 */
export function encryptInvoiceData(data, hashKey, hashIV) {
  return aesEncrypt(phpUrlEncode(JSON.stringify(data)), hashKey, hashIV);
}

export function decryptInvoiceData(base64, hashKey, hashIV) {
  return JSON.parse(phpUrlDecode(aesDecrypt(base64, hashKey, hashIV)));
}
