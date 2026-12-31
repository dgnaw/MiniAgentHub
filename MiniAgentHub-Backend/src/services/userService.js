const { User, Group, Role, UserGroup, Permission } = require('../models');
const cacheHelper = require('../utils/cacheHelper');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const { sequelize } = require('../config/database');
const { Sequelize } = require('sequelize');
const { emailQueue } = require('../config/queue');
const AppError = require('../utils/AppError');
const { encrypt, decrypt } = require('../utils/cryptoHelper');

const userService = {
    createUser: async ({ email, full_name, phone, address, role_id, role_name, group_ids }, lng = 'vi', actingUser = null) => {
        const normalizedEmail = String(email || '').trim().toLowerCase();
        const existingUser = await User.findOne({ where: { email: normalizedEmail } });
        if (existingUser) {
            throw new AppError('user.emailExists', 'CONFLICT');
        }

        let targetRoleId = role_id;
        let resolvedRole = null;

        if (role_name) {
            const roleRecord = await Role.findOne({ where: { name: role_name } });
            if (roleRecord) {
                targetRoleId = roleRecord.id;
                resolvedRole = roleRecord;
            }
        }

        const isValidUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetRoleId);

        if (targetRoleId && isValidUUID) {
            const roleExist = resolvedRole || await Role.findByPk(targetRoleId);
            if (!roleExist) {
                throw new AppError('user.roleNotFound', 'NOT_FOUND');
            }
            resolvedRole = roleExist;
        } else {
            const defaultRole = await Role.findOne({ where: { name: 'User' } });
            if (defaultRole) {
                targetRoleId = defaultRole.id;
                resolvedRole = defaultRole;
            }
        }

        if (resolvedRole?.name === 'Admin' && actingUser?.role_name !== 'Admin') {
            throw new AppError('auth.forbidden', 'FORBIDDEN');
        }

        const rawPassword = crypto.randomBytes(12).toString('hex');
        const password_hash = await bcrypt.hash(rawPassword, 10);

        const transaction = await sequelize.transaction();
        try {
            const newUser = await User.create({
                email: normalizedEmail,
                full_name: typeof full_name === 'string' ? full_name.trim() : full_name,
                phone: typeof phone === 'string' ? (phone.trim() || null) : null,
                address: typeof address === 'string' ? (address.trim() || null) : null,
                role_id: targetRoleId || null,
                password_hash
            }, { transaction });

            if (group_ids && Array.isArray(group_ids) && group_ids.length > 0) {
                const uniqueGroupIds = [...new Set(group_ids)];
                const groupCount = await Group.count({ where: { id: uniqueGroupIds } });
                if (groupCount !== uniqueGroupIds.length) {
                    throw new AppError('user.invalidGroupId', 'BAD_REQUEST');
                }
                const userGroupRecords = uniqueGroupIds.map(gId => ({ user_id: newUser.id, group_id: gId }));
                await UserGroup.bulkCreate(userGroupRecords, { transaction });
            }

            try {
                await emailQueue.add('welcomeEmail', { 
                    email: normalizedEmail, 
                    full_name, 
                    password: rawPassword, 
                    lng 
                });
            } catch (mailError) {
                console.error('Error queuing email:', mailError);
            }

            await transaction.commit();

            return {
                user: {
                    id: newUser.id,
                    email: newUser.email,
                    full_name: newUser.full_name,
                    role_id: newUser.role_id,
                    is_active: newUser.is_active,
                },
                emailSent: true
            };
        } catch (error) {
            await transaction.rollback();
            throw error;
        }
    },

    getAllUsers: async (page = 1, limit = 10) => {
        const offset = (page - 1) * limit;
        const users = await User.findAndCountAll({
            attributes: { exclude: ['password_hash', 'refresh_token', 'two_factor_secret', 'groq_api_key', 'gemini_api_key', 'openrouter_api_key', 'flowise_api_url'] },
            include: [
                { model: Role, attributes: ['id', 'name'] },
                {
                    model: Group,
                    attributes: {
                        include: [
                            [
                                Sequelize.literal(`(
                                    SELECT COUNT(*)::int
                                    FROM user_groups
                                    WHERE user_groups.group_id = "Groups"."id"
                                )`),
                                'member_count'
                            ]
                        ]
                    },
                    through: { attributes: [] }
                }
            ],
            order: [['created_at', 'DESC']],
            limit,
            offset,
            distinct: true
        });

        return users;
    },

    getUserById: async (id) => {
        const user = await User.findByPk(id, {
            attributes: { exclude: ['password_hash'] },
            include: [
                {
                    model: Role,
                    attributes: ['id', 'name'],
                    include: [{
                        model: Permission,
                        attributes: ['permission_key'],
                        through: { attributes: [] }
                    }]
                },
                {
                    model: Group,
                    attributes: {
                        include: [
                            [
                                Sequelize.literal(`(
                                    SELECT COUNT(*)::int
                                    FROM user_groups
                                    WHERE user_groups.group_id = "Groups"."id"
                                )`),
                                'member_count'
                            ]
                        ]
                    },
                    through: { attributes: [] },
                    include: [{
                        model: Permission,
                        attributes: ['permission_key'],
                        through: { attributes: [] }
                    }]
                }
            ]
        });
        if (!user) {
            throw new AppError('user.notFound', 'NOT_FOUND');
        }

        const userData = user.get({ plain: true });
        userData.has_groq_key = Boolean(userData.groq_api_key);
        userData.has_gemini_key = Boolean(userData.gemini_api_key);
        userData.has_openrouter_key = Boolean(userData.openrouter_api_key);
        delete userData.refresh_token;
        delete userData.two_factor_secret;
        delete userData.groq_api_key;
        delete userData.gemini_api_key;
        delete userData.openrouter_api_key;
        delete userData.flowise_api_url;
        const permissionSet = new Set();

        if (userData.Role && userData.Role.Permissions) {
            userData.Role.Permissions.forEach(p =>
                permissionSet.add(p.permission_key));
            delete userData.Role.Permissions;
        }

        if (userData.Groups) {
            userData.Groups.forEach(g => {
                if (g.Permissions) {
                    g.Permissions.forEach(p => permissionSet.add(p.permission_key));
                    delete g.Permissions;
                }
            });
        }

        return {
            user: userData,
            permissions: Array.from(permissionSet)
        };
    },

    getUserApiKeys: async (id) => {
        const user = await User.findByPk(id, {
            attributes: ['groq_api_key', 'gemini_api_key', 'openrouter_api_key']
        });
        const safeDecrypt = (val) => {
            try { return decrypt(val); } catch { return null; }
        };
        return {
            groq_api_key: safeDecrypt(user?.groq_api_key),
            gemini_api_key: safeDecrypt(user?.gemini_api_key),
            openrouter_api_key: safeDecrypt(user?.openrouter_api_key)
        };
    },

    updateUser: async (id, updateData, actingUser = null) => {
        const user = await User.findByPk(id, {
            include: [{ model: Role, attributes: ['id', 'name'] }]
        });
        if (!user) {
            throw new AppError('user.notFound', 'NOT_FOUND');
        }

        const { full_name, phone, address, role_id, role_name, role, is_active, group_ids, groq_api_key, gemini_api_key, openrouter_api_key } = updateData;

        let targetRoleId = role_id;
        const targetRoleName = role_name || role;
        let resolvedRole = null;

        if (targetRoleName) {
            const roleRecord = await Role.findOne({ where: { name: targetRoleName } });
            if (roleRecord) {
                targetRoleId = roleRecord.id;
                resolvedRole = roleRecord;
            }
        }

        const isValidUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetRoleId);

        if (targetRoleId !== undefined && isValidUUID) {
            const roleExist = resolvedRole || await Role.findByPk(targetRoleId);
            if (!roleExist) {
                throw new AppError('user.roleNotFound', 'NOT_FOUND');
            }
            resolvedRole = roleExist;
        }

        const isTargetAdmin = user.Role && user.Role.name === 'Admin';
        const isChangingRole = Boolean(resolvedRole && String(resolvedRole.id) !== String(user.role_id));

        if (isTargetAdmin) {
            if (is_active === false || (isChangingRole && resolvedRole.name !== 'Admin')) {
                throw new AppError('user.cannotDemoteAdmin', 'FORBIDDEN');
            }
        } else if (resolvedRole?.name === 'Admin' && actingUser?.role_name !== 'Admin') {
            throw new AppError('auth.forbidden', 'FORBIDDEN');
        }

        const transaction = await sequelize.transaction();
        try {
            if (typeof full_name === 'string') user.full_name = full_name.trim();
            if (phone !== undefined) user.phone = typeof phone === 'string' ? (phone.trim() || null) : null;
            if (address !== undefined) user.address = typeof address === 'string' ? (address.trim() || null) : null;
            if (is_active !== undefined) user.is_active = Boolean(is_active);
            if (groq_api_key !== undefined) user.groq_api_key = (typeof groq_api_key === 'string' && groq_api_key.trim()) ? encrypt(groq_api_key.trim()) : null;
            if (gemini_api_key !== undefined) user.gemini_api_key = (typeof gemini_api_key === 'string' && gemini_api_key.trim()) ? encrypt(gemini_api_key.trim()) : null;
            if (openrouter_api_key !== undefined) user.openrouter_api_key = (typeof openrouter_api_key === 'string' && openrouter_api_key.trim()) ? encrypt(openrouter_api_key.trim()) : null;

            if (targetRoleId !== undefined && isValidUUID) {
                user.role_id = targetRoleId;
            }

            await user.save({ transaction });

            if (group_ids && Array.isArray(group_ids)) {
                const uniqueGroupIds = [...new Set(group_ids)];
                if (uniqueGroupIds.length > 0) {
                    const groupCount = await Group.count({ where: { id: uniqueGroupIds } });
                    if (groupCount !== uniqueGroupIds.length) {
                        throw new AppError('user.invalidGroupId', 'BAD_REQUEST');
                    }
                }
                await UserGroup.destroy({ where: { user_id: id }, transaction });

                if (uniqueGroupIds.length > 0) {
                    const userGroupRecords = uniqueGroupIds.map(gId => ({ user_id: id, group_id: gId }));
                    await UserGroup.bulkCreate(userGroupRecords, { transaction });
                }
            }

            await transaction.commit();
            await cacheHelper.del(`user:${id}:permissions`);
            await cacheHelper.del(`user:${id}:status`);
        } catch (error) {
            await transaction.rollback();
            throw error;
        }

        const safeUser = user.get({ plain: true });
        safeUser.has_groq_key = Boolean(safeUser.groq_api_key);
        safeUser.has_gemini_key = Boolean(safeUser.gemini_api_key);
        safeUser.has_openrouter_key = Boolean(safeUser.openrouter_api_key);
        delete safeUser.password_hash;
        delete safeUser.refresh_token;
        delete safeUser.two_factor_secret;
        delete safeUser.groq_api_key;
        delete safeUser.gemini_api_key;
        delete safeUser.openrouter_api_key;
        delete safeUser.flowise_api_url;
        return safeUser;
    },

    deleteUser: async (id, force = false) => {
        const user = await User.findByPk(id, {
            include: [{ model: Role, attributes: ['name'] }]
        });
        if (!user) {
            throw new AppError('user.notFound', 'NOT_FOUND');
        }

        if (user.Role && user.Role.name === 'Admin') {
            throw new AppError('user.cannotDeleteAdmin', 'FORBIDDEN');
        }

        const userGroupCount = await UserGroup.count({ where: { user_id: id } });
        if (userGroupCount > 0 && !force) {
            throw new AppError('user.deleteHasGroups', 'BAD_REQUEST');
        }

        const transaction = await sequelize.transaction();
        try {
            if (force && userGroupCount > 0) {
                await UserGroup.destroy({ where: { user_id: id }, transaction });
            }
            await User.destroy({ where: { id: id }, transaction });
            await transaction.commit();
            await cacheHelper.del(`user:${id}:permissions`);
            await cacheHelper.del(`user:${id}:status`);
        } catch (error) {
            await transaction.rollback();
            throw error;
        }

        return { message: 'user.deleteSuccess' };
    },

    changePassword: async (userId, oldPassword, newPassword) => {
        const user = await User.findByPk(userId);
        if (!user) {
            throw new AppError('user.notFound', 'NOT_FOUND');
        }

        const isMatch = await bcrypt.compare(oldPassword, user.password_hash);
        if (!isMatch) {
            throw new AppError('auth.oldPasswordIncorrect', 'BAD_REQUEST');
        }

        const password_hash = await bcrypt.hash(newPassword, 10);
        user.password_hash = password_hash;
        user.is_first_login = false;
        user.refresh_token = null;
        await user.save();
        return true;
    }
};

module.exports = userService;