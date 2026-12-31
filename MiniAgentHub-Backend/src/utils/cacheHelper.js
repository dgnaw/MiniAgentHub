const redisClient = require('../config/redis');

const isRedisEnabled = process.env.USE_REDIS !== 'false';
const SECURITY_KEY_PREFIXES = ['bl:', '2fa_used:', '2fa_pending:', 'pwdreset:'];
const memorySecurityStore = new Map();

const isSecurityKey = (key) => SECURITY_KEY_PREFIXES.some((prefix) => String(key).startsWith(prefix));
const isRedisReady = () => isRedisEnabled && redisClient && redisClient.status === 'ready';

const getFromMemory = (key) => {
    const entry = memorySecurityStore.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
        memorySecurityStore.delete(key);
        return null;
    }
    return entry.value;
};

const cacheHelper = {
    get: async (key) => {
        if (isRedisReady()) {
            try {
                const val = await redisClient.get(key);
                if (val !== null) return val;
            } catch (error) {
                console.warn(`[CacheHelper] Error getting cache for key ${key}:`, error.message);
            }
        }
        return isSecurityKey(key) ? getFromMemory(key) : null;
    },

    setex: async (key, ttl, value) => {
        if (isSecurityKey(key)) {
            memorySecurityStore.set(key, {
                value: String(value),
                expiresAt: Date.now() + Math.max(1, Number(ttl) || 60) * 1000
            });
        }
        if (!isRedisReady()) return;
        try {
            await redisClient.setex(key, ttl, value);
        } catch (error) {
            console.warn(`[CacheHelper] Error saving cache for key ${key}:`, error.message);
        }
    },

    del: async (key) => {
        if (isSecurityKey(key)) {
            memorySecurityStore.delete(key);
        }
        if (!isRedisReady()) return;
        try {
            await redisClient.del(key);
        } catch (error) {
            console.warn(`[CacheHelper] Error clearing cache for key ${key}:`, error.message);
        }
    }
};

module.exports = cacheHelper;
