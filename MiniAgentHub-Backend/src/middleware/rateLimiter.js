const rateLimit = require('express-rate-limit');
const RedisStore = require('rate-limit-redis').default;
const redisClient = require('../config/redis');

const isRedisEnabled = process.env.USE_REDIS !== 'false';

const getStore = (prefix) => {
    return isRedisEnabled ? new RedisStore({
        sendCommand: (...args) => redisClient.call(...args),
        prefix: prefix
    }) : undefined;
};

const authLimiter = rateLimit({
    store: getStore('rl_auth:'),
    windowMs: 5 * 60 * 1000,
    max: 10,
    handler: (req, res, next, options) => {
        res.status(options.statusCode).json({ message: req.t('rateLimit.auth') });
    },
    standardHeaders: true,
    legacyHeaders: false,
});

const forgotPasswordLimiter = rateLimit({
    store: getStore('rl_forgot:'),
    windowMs: 15 * 60 * 1000,
    max: 5,
    handler: (req, res, next, options) => {
        res.status(options.statusCode).json({ message: 'Quá nhiều yêu cầu khôi phục mật khẩu. Vui lòng thử lại sau 15 phút.' });
    },
    standardHeaders: true,
    legacyHeaders: false,
});

const chatLimiter = rateLimit({
    store: getStore('rl_chat:'),
    windowMs: 60 * 1000,
    max: 20,
    handler: (req, res, next, options) => {
        res.status(options.statusCode).json({ message: req.t('rateLimit.chat') });
    },
    standardHeaders: true,
    legacyHeaders: false,
});

const ragUpsertLimiter = rateLimit({
    store: getStore('rl_rag_upsert:'),
    windowMs: 15 * 60 * 1000,
    max: 30,
    handler: (req, res, next, options) => {
        res.status(options.statusCode).json({ message: 'Quá nhiều yêu cầu xử lý/Upsert tài liệu RAG. Vui lòng thử lại sau ít phút.' });
    },
    standardHeaders: true,
    legacyHeaders: false,
});

module.exports = {
    authLimiter,
    forgotPasswordLimiter,
    chatLimiter,
    ragUpsertLimiter
};
