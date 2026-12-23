const crypto = require('crypto');

const ALGORITHM = 'aes-256-gcm';
const PREFIX = 'enc:v1:';

const getEncryptionKey = () => {
    const raw = process.env.ENCRYPTION_KEY || process.env.JWT_SECRET || 'miniagenthub-fallback-secret';
    return crypto.createHash('sha256').update(String(raw)).digest();
};

const encrypt = (plainText) => {
    if (!plainText || typeof plainText !== 'string') return null;
    const trimmed = plainText.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith(PREFIX)) return trimmed; // Already encrypted

    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(ALGORITHM, getEncryptionKey(), iv);
    const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `${PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
};

const decrypt = (cipherText) => {
    if (!cipherText || typeof cipherText !== 'string') return null;
    const trimmed = cipherText.trim();
    if (!trimmed) return null;

    // Transparently support legacy plaintext keys stored before encryption was enabled
    if (!trimmed.startsWith(PREFIX)) {
        return trimmed;
    }

    const parts = trimmed.slice(PREFIX.length).split(':');
    if (parts.length !== 3) {
        throw new Error('Invalid encrypted payload format');
    }

    const [ivHex, tagHex, dataHex] = parts;
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(tagHex, 'hex');
    const encrypted = Buffer.from(dataHex, 'hex');

    const decipher = crypto.createDecipheriv(ALGORITHM, getEncryptionKey(), iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
};

module.exports = {
    encrypt,
    decrypt,
    PREFIX
};
