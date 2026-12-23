const express = require('express');
const router = express.Router();
const auditService = require('../services/auditService');
const { User, Role } = require('../models');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/AppError');

const requireAdmin = async (req, res, next) => {
    try {
        if (!req.user?.id) return next(new AppError('auth.unauthenticated', 'UNAUTHORIZED'));
        const u = await User.findByPk(req.user.id, { include: [{ model: Role, attributes: ['name'] }] });
        if (u?.Role?.name !== 'Admin') {
            return next(new AppError('auth.forbidden', 'FORBIDDEN'));
        }
        next();
    } catch (err) {
        next(err);
    }
};

router.get('/audit-logs', requireAdmin, catchAsync(async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const result = await auditService.listLogs({
        page,
        limit,
        action: req.query.action || '',
        email: req.query.email || '',
        status: req.query.status || ''
    });
    return res.status(200).json(result);
}));

module.exports = router;
