const { Op } = require('sequelize');
const { AuditLog } = require('../models');

const getClientIp = (req) => {
    if (!req) return null;
    const forwarded = req.headers?.['x-forwarded-for'];
    if (forwarded) return String(forwarded).split(',')[0].trim();
    return req.ip || req.socket?.remoteAddress || null;
};

const auditService = {
    log: async ({ req = null, userId = null, userEmail = null, action, targetType = null, targetId = null, status = 'SUCCESS', details = null }) => {
        try {
            await AuditLog.create({
                user_id: userId || req?.user?.id || null,
                user_email: userEmail || req?.user?.email || null,
                action,
                target_type: targetType,
                target_id: targetId ? String(targetId) : null,
                ip_address: getClientIp(req),
                user_agent: req?.headers?.['user-agent'] ? String(req.headers['user-agent']).substring(0, 300) : null,
                status,
                details
            });
        } catch (err) {
            // Never break main business flow if audit logging fails
            console.error('[AuditLog] Failed to write log:', err.message);
        }
    },

    listLogs: async ({ page = 1, limit = 25, action = '', email = '', status = '' }) => {
        const where = {};
        if (action && action.trim()) {
            where.action = action.trim();
        }
        if (email && email.trim()) {
            where.user_email = { [Op.iLike]: `%${email.trim()}%` };
        }
        if (status && status.trim()) {
            where.status = status.trim().toUpperCase();
        }

        const offset = (page - 1) * limit;
        const { rows, count } = await AuditLog.findAndCountAll({
            where,
            order: [['created_at', 'DESC']],
            limit,
            offset
        });

        return {
            data: rows,
            pagination: {
                total: count,
                page,
                limit,
                totalPages: Math.max(1, Math.ceil(count / limit))
            }
        };
    }
};

module.exports = auditService;
