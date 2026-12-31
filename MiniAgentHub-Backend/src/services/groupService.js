const { Group, UserGroup, Permission, GroupPermission, User, DocumentStore, GroupDocumentStore } = require('../models');
const cacheHelper = require('../utils/cacheHelper');
const { Sequelize } = require('sequelize');
const AppError = require('../utils/AppError');
const { sequelize } = require('../config/database');

const invalidateGroupUsersCache = async (groupId, additionalUserIds = []) => {
    try {
        const userGroups = await UserGroup.findAll({ where: { group_id: groupId }});
        const userIds = [...new Set([...userGroups.map(ug => ug.user_id), ...additionalUserIds])];
        if (userIds.length > 0) {
            const promises = userIds.map(id => cacheHelper.del(`user:${id}:permissions`));
            await Promise.all(promises);
        }
    } catch (error) {
        console.error('Error clearing group cache:', error);
    }
};

const assertAllowedPermissions = (keysToAssign, callerPermissions, actingUser) => {
    if (actingUser?.role_name === 'Admin') return;
    if (!Array.isArray(callerPermissions)) return;
    const allowedSet = new Set(callerPermissions);
    const unauthorized = keysToAssign.filter((key) => !allowedSet.has(key));
    if (unauthorized.length > 0) {
        throw new AppError('auth.forbidden', 'FORBIDDEN');
    }
};

const groupService = {
    createGroup: async (groupData, callerPermissions = null, actingUser = null) => {
        const { name, description, userIds, permissions, permissionKeys, documentStoreIds, entityType = 'users' } = groupData;

        if (!name || !name.trim()) {
            throw new AppError('group.nameRequired', 'BAD_REQUEST');
        }

        const trimmedName = name.trim();
        const existingGroup = await Group.findOne({ where: { name: trimmedName } });
        if (existingGroup) {
            throw new AppError('group.nameExists', 'CONFLICT');
        }

        const cleanDescription = description?.trim() || null;

        const transaction = await sequelize.transaction();
        let newGroup;
        try {
            newGroup = await Group.create({ name: trimmedName, description: cleanDescription }, { transaction });

            let keysToFind = [];
            if (Array.isArray(permissionKeys)) {
                keysToFind = [...new Set(permissionKeys.filter(Boolean))];
            } else if (permissions) {
                const prefix = entityType === 'groups' ? 'GROUP' : 'USER';
                if (permissions.create) keysToFind.push(`${prefix}_C`);
                if (permissions.read) keysToFind.push(`${prefix}_R`);
                if (permissions.update) keysToFind.push(`${prefix}_U`);
                if (permissions.delete) keysToFind.push(`${prefix}_D`);
                if (permissions.internalChat !== false) keysToFind.push('INTERNAL_CHAT');
                if (permissions.personalChat) keysToFind.push('PERSONAL_CHAT', 'CHAT');
                if (permissions.docstoreView) keysToFind.push('DOCSTORE_VIEW');
                if (permissions.docstoreCreate) keysToFind.push('DOCSTORE_CREATE');
                if (permissions.docstoreUpdate) keysToFind.push('DOCSTORE_UPDATE');
                if (permissions.docstoreDelete) keysToFind.push('DOCSTORE_DELETE');
                keysToFind = [...new Set(keysToFind)];
            } else {
                keysToFind = ['INTERNAL_CHAT'];
            }

            if (keysToFind.length > 0) {
                assertAllowedPermissions(keysToFind, callerPermissions, actingUser);
                const assignedPermissions = await Permission.findAll({
                    where: { permission_key: keysToFind },
                    attributes: ['id']
                });

                if (assignedPermissions.length > 0) {
                    const groupPermissionRecords = assignedPermissions.map(p => ({
                        group_id: newGroup.id,
                        permission_id: p.id
                    }));
                    await GroupPermission.bulkCreate(groupPermissionRecords, { transaction });
                }
            }

            if (Array.isArray(userIds) && userIds.length > 0) {
                const userGroupRecords = [...new Set(userIds)].map(userId => ({
                    group_id: newGroup.id,
                    user_id: userId
                }));
                await UserGroup.bulkCreate(userGroupRecords, { transaction });
            }

            if (Array.isArray(documentStoreIds) && documentStoreIds.length > 0) {
                const uniqueStoreIds = [...new Set(documentStoreIds)];
                await GroupDocumentStore.bulkCreate(
                    uniqueStoreIds.map(storeId => ({
                        group_id: newGroup.id,
                        store_id: storeId,
                        top_k: 5,
                        return_source_documents: true
                    })),
                    { transaction, ignoreDuplicates: true }
                );
            }

            await transaction.commit();
            if (Array.isArray(userIds) && userIds.length > 0) {
                await invalidateGroupUsersCache(newGroup.id, userIds);
            }
        } catch (error) {
            await transaction.rollback();
            throw error;
        }

        return newGroup;
    },

    getAllGroups: async (page = 1, limit = 10) => {
        const offset = (page - 1) * limit;

        const result = await Group.findAndCountAll({
            attributes: {
                include: [
                    [
                        Sequelize.literal(`(
                            SELECT COUNT(*)::int
                            FROM user_groups
                            WHERE user_groups.group_id = "Group"."id"
                        )`),
                        'member_count'
                    ]
                ]
            },
            include: [
                {
                    model: Permission,
                    attributes: ['permission_key'],
                    through: { attributes: [] }
                },
                {
                    model: DocumentStore,
                    as: 'documentStores',
                    attributes: ['id', 'name', 'status'],
                    through: { attributes: ['top_k', 'description', 'return_source_documents'] }
                }
            ],
            order: [['created_at', 'DESC']],
            limit,
            offset,
            distinct: true
        });

        const groupsWithPerms = result.rows.map(g => {
            const groupData = g.get({ plain: true });
            const permissionKeys = (groupData.Permissions || []).map(p => p.permission_key).filter(Boolean);
            const documentStores = groupData.documentStores || [];
            delete groupData.Permissions;
            return {
                ...groupData,
                permissionKeys,
                documentStores
            };
        });
            
        return { count: result.count, rows: groupsWithPerms };
    },

    getGroupById: async (id) => {
        const group = await Group.findByPk(id, {
            include: [
                {
                    model: User,
                    attributes: ['id', 'full_name', 'email'],
                    through: { attributes: [] }
                },
                {
                    model: Permission,
                    attributes: ['permission_key'],
                    through: { attributes: [] }
                },
                {
                    model: DocumentStore,
                    as: 'documentStores',
                    attributes: ['id', 'name', 'status'],
                    through: { attributes: ['top_k', 'description', 'return_source_documents'] }
                }
            ]
        });

        if (!group) {
            throw new AppError('group.notFound', 'NOT_FOUND');
        }

        const groupData = group.get({ plain: true });
        groupData.members = groupData.Users || [];
        groupData.permissionKeys = (groupData.Permissions || []).map(p => p.permission_key).filter(Boolean);
        groupData.documentStores = groupData.documentStores || [];
        delete groupData.Users;
        delete groupData.Permissions;

        return groupData;
    },

    updateGroup: async (id, groupData, callerPermissions = null, actingUser = null) => {
        const { name, description, permissions, permissionKeys, documentStoreIds, entityType = 'users', userIds } = groupData;

        const group = await Group.findByPk(id);

        if (!group) {
            throw new AppError('group.notFound', 'NOT_FOUND');
        }

        const transaction = await sequelize.transaction();
        try {
            if (name && name.trim()) {
                const trimmedName = name.trim();
                const existingGroup = await Group.findOne({ where: { name: trimmedName } });
                if (existingGroup && existingGroup.id.toString() !== id.toString()) {
                    throw new AppError('group.nameExists', 'CONFLICT');
                }
                group.name = trimmedName;
            }
            if (description !== undefined) {
                group.description = description?.trim() || null;
            }

            await group.save({ transaction });

            if (Array.isArray(permissionKeys) || permissions) {
                let keysToFind = [];
                if (Array.isArray(permissionKeys)) {
                    keysToFind = [...new Set(permissionKeys.filter(Boolean))];
                } else {
                    const prefix = entityType === 'groups' ? 'GROUP' : 'USER';
                    if (permissions.create) keysToFind.push(`${prefix}_C`);
                    if (permissions.read) keysToFind.push(`${prefix}_R`);
                    if (permissions.update) keysToFind.push(`${prefix}_U`);
                    if (permissions.delete) keysToFind.push(`${prefix}_D`);
                    if (permissions.internalChat) keysToFind.push('INTERNAL_CHAT');
                    if (permissions.personalChat) keysToFind.push('PERSONAL_CHAT', 'CHAT');
                    if (permissions.docstoreView) keysToFind.push('DOCSTORE_VIEW');
                    if (permissions.docstoreCreate) keysToFind.push('DOCSTORE_CREATE');
                    if (permissions.docstoreUpdate) keysToFind.push('DOCSTORE_UPDATE');
                    if (permissions.docstoreDelete) keysToFind.push('DOCSTORE_DELETE');
                    keysToFind = [...new Set(keysToFind)];
                }

                assertAllowedPermissions(keysToFind, callerPermissions, actingUser);
                await GroupPermission.destroy({ where: { group_id: id }, transaction });
                if (keysToFind.length > 0) {
                    const assignedPermissions = await Permission.findAll({
                        where: { permission_key: keysToFind },
                        attributes: ['id']
                    });

                    if (assignedPermissions.length > 0) {
                        await GroupPermission.bulkCreate(
                            assignedPermissions.map(p => ({ group_id: id, permission_id: p.id })),
                            { transaction }
                        );
                    }
                }
            }

            if (Array.isArray(documentStoreIds)) {
                const uniqueStoreIds = [...new Set(documentStoreIds)];
                const existingLinks = await GroupDocumentStore.findAll({ where: { group_id: id }, transaction });
                const existingMap = new Map(existingLinks.map(l => [l.store_id, l]));

                // Remove unchecked stores
                const toRemove = existingLinks.filter(l => !uniqueStoreIds.includes(l.store_id)).map(l => l.id);
                if (toRemove.length > 0) {
                    await GroupDocumentStore.destroy({ where: { id: toRemove }, transaction });
                }

                // Add newly checked stores (preserve existing top_k/description for kept stores)
                const toAdd = uniqueStoreIds.filter(sid => !existingMap.has(sid));
                if (toAdd.length > 0) {
                    await GroupDocumentStore.bulkCreate(
                        toAdd.map(storeId => ({
                            group_id: id,
                            store_id: storeId,
                            top_k: 5,
                            return_source_documents: true
                        })),
                        { transaction, ignoreDuplicates: true }
                    );
                }
            }

            let removedUserIds = [];
            if (Array.isArray(userIds)) {
                const previousMembers = await UserGroup.findAll({
                    where: { group_id: id },
                    attributes: ['user_id'],
                    transaction
                });
                removedUserIds = previousMembers.map((m) => m.user_id);

                await UserGroup.destroy({ where: { group_id: id }, transaction });
                if (userIds.length > 0) {
                    const records = [...new Set(userIds)].map(uid => ({ group_id: id, user_id: uid }));
                    await UserGroup.bulkCreate(records, { transaction });
                }
            }

            await transaction.commit();
            await invalidateGroupUsersCache(id, [
                ...removedUserIds,
                ...(Array.isArray(userIds) ? userIds : [])
            ]);
        } catch (error) {
            await transaction.rollback();
            throw error;
        }

        return group;
    },

    deleteGroup: async (id, force = false) => {
        const group = await Group.findByPk(id);

        if (!group) {
            throw new AppError('group.notFound', 'NOT_FOUND');
        }

        const userCount = await UserGroup.count({ where: { group_id: id } });

        if (userCount > 0 && !force) {
            throw new AppError('group.deleteHasUsers', 'BAD_REQUEST', { count: userCount });
        }

        let userIds = [];
        if (force && userCount > 0) {
            const userGroups = await UserGroup.findAll({ where: { group_id: id } });
            userIds = userGroups.map(ug => ug.user_id);
        }

        const transaction = await sequelize.transaction();
        try {
            if (force && userCount > 0) {
                await UserGroup.destroy({ where: { group_id: id }, transaction });
            }
            await GroupPermission.destroy({ where: { group_id: id }, transaction});
            await group.destroy( { transaction} );
            await transaction.commit();
            if (force && userIds.length > 0) {
                await invalidateGroupUsersCache(id, userIds);
            }
        } catch (error) {
            await transaction.rollback();
            throw error;
        }
        return { message: 'group.deleteSuccess' };
    },

    addUsersToGroup: async (id, userIds) => {
        const group = await Group.findByPk(id);
        if (!group) {
            throw new AppError('group.notFound', 'NOT_FOUND');
        }

        if (!Array.isArray(userIds) || userIds.length === 0) {
            throw new AppError('group.invalidUserIds', 'BAD_REQUEST');
        }

        const existingMembers = await UserGroup.findAll({ where: { group_id: id } });
        const existingUserIds = existingMembers.map(m => m.user_id);

        const newUsers = userIds.filter(uid => !existingUserIds.includes(uid));

        if (newUsers.length > 0) {
            const records = newUsers.map(userId => ({ user_id: userId, group_id: id }));
            await UserGroup.bulkCreate(records);
            await invalidateGroupUsersCache(id, newUsers);
        }

        return { message: 'group.addUsersSuccess' };
    },

    removeUserFromGroup: async (id, userId) => {
        const group = await Group.findByPk(id);
        if (!group) {
            throw new AppError('group.notFound', 'NOT_FOUND');
        }

        const deletedCount = await UserGroup.destroy({
            where: { group_id: id, user_id: userId }
        });

        if (deletedCount === 0) {
            throw new AppError('group.userNotInGroup', 'BAD_REQUEST');
        }

        await cacheHelper.del(`user:${userId}:permissions`);

        return { message: 'group.removeUserSuccess' };
    }
};

module.exports = groupService;
