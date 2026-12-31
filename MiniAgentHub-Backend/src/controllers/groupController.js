const groupService = require('../services/groupService');
const auditService = require('../services/auditService');
const catchAsync = require('../utils/catchAsync');

const groupController = {
    createGroup: catchAsync(async (req, res, next) => {
        const result = await groupService.createGroup(req.body, req.userPermissions, req.user);
        await auditService.log({ req, action: 'GROUP_CREATE', targetType: 'Group', targetId: result.id, details: { name: result.name } });
        return res.status(201).json(result);
    }),

    getAllGroups: catchAsync(async (req, res, next) => {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(1000, Math.max(1, parseInt(req.query.limit, 10) || 1000));
        const result = await groupService.getAllGroups(page, limit);
        
        return res.status(200).json({
            data: result.rows,
            pagination: {
                total: result.count,
                page,
                limit,
                totalPages: Math.ceil(result.count / limit)
            }
        });
    }),

    getGroupById: catchAsync(async (req, res, next) => {
        const result = await groupService.getGroupById(req.params.id);
        return res.status(200).json(result);
    }),

    updateGroup: catchAsync(async (req, res, next) => {
        const result = await groupService.updateGroup(req.params.id, req.body, req.userPermissions, req.user);
        await auditService.log({ req, action: 'GROUP_UPDATE', targetType: 'Group', targetId: req.params.id, details: { name: result.name, permissionKeys: req.body.permissionKeys } });
        return res.status(200).json(result);
    }),

    deleteGroup: catchAsync(async (req, res, next) => {
        const force = req.query.force === 'true';
        const result = await groupService.deleteGroup(req.params.id, force);
        await auditService.log({ req, action: 'GROUP_DELETE', targetType: 'Group', targetId: req.params.id, details: { force } });
        return res.status(200).json({ message: req.t(result.message) });
    }),

    addUsersToGroup: catchAsync(async (req, res, next) => {
        const { userIds } = req.body;
        const result = await groupService.addUsersToGroup(req.params.id, userIds);
        return res.status(200).json({ message: req.t(result.message) });
    }),

    removeUserFromGroup: catchAsync(async (req, res, next) => {
        const result = await groupService.removeUserFromGroup(req.params.id, req.params.userId);
        return res.status(200).json({ message: req.t(result.message) });
    })
};

module.exports = groupController;
