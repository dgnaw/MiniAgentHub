require('dotenv').config();
const bcrypt = require('bcrypt');
const { sequelize } = require('../config/database');
const { User, Role, Permission, RolePermission, Group, UserGroup, GroupPermission } = require('../models');

async function seedAdmin() {
    try {
        console.log('Checking and initializing default data...');

        await sequelize.sync();
        await sequelize.query(`
            ALTER TABLE users ADD COLUMN IF NOT EXISTS gemini_api_key VARCHAR(255);
            ALTER TABLE users ADD COLUMN IF NOT EXISTS openrouter_api_key VARCHAR(255);
            ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMP;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS two_factor_enabled BOOLEAN NOT NULL DEFAULT false;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS two_factor_secret TEXT;
            ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS chat_type VARCHAR(20) NOT NULL DEFAULT 'personal';
            ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS group_id UUID;
        `);

        const [adminRole] = await Role.findOrCreate({
            where: { name: 'Admin' },
            defaults: { description: 'Quản trị viên toàn quyền hệ thống' }
        });

        const [userRole] = await Role.findOrCreate({
            where: { name: 'User' },
            defaults: { description: 'Người dùng tiêu chuẩn' }
        });

        // Khởi tạo các quyền cơ bản
        const basicPermissions = [
            { permission_key: 'USER_C', description: 'Tạo User' },
            { permission_key: 'USER_R', description: 'Xem User' },
            { permission_key: 'USER_U', description: 'Sửa User' },
            { permission_key: 'USER_D', description: 'Xóa User' },
            { permission_key: 'GROUP_C', description: 'Tạo Group' },
            { permission_key: 'GROUP_R', description: 'Xem Group' },
            { permission_key: 'GROUP_U', description: 'Sửa Group' },
            { permission_key: 'GROUP_D', description: 'Xóa Group' },
            { permission_key: 'CHAT', description: 'Quyền sử dụng Chat AI (tương thích cũ)' },
            { permission_key: 'PERSONAL_CHAT', description: 'Quyền sử dụng Chatbot cá nhân' },
            { permission_key: 'INTERNAL_CHAT', description: 'Quyền sử dụng Chatbot nội bộ theo nhóm' },
            { permission_key: 'DOCSTORE_VIEW', description: 'Xem danh sách Document Store nội bộ & Retrieval Playground' },
            { permission_key: 'DOCSTORE_CREATE', description: 'Tạo Document Store nội bộ và gắn vào nhóm' },
            { permission_key: 'DOCSTORE_UPDATE', description: 'Thêm tài liệu, chia chunk, sửa chunk và Upsert Vector DB' },
            { permission_key: 'DOCSTORE_DELETE', description: 'Xóa tài liệu hoặc xóa Document Store nội bộ' },
            { permission_key: 'DOC_VIEW', description: 'Xem kho tài liệu nội bộ (cũ)' },
            { permission_key: 'DOC_UPLOAD', description: 'Tải tài liệu lên kho nội bộ (cũ)' },
            { permission_key: 'DOC_DELETE', description: 'Xóa tài liệu trong kho nội bộ (cũ)' }
        ];

        for (const perm of basicPermissions) {
            const [permission] = await Permission.findOrCreate({
                where: { permission_key: perm.permission_key },
                defaults: perm
            });
            
            await RolePermission.findOrCreate({
                where: { role_id: adminRole.id, permission_id: permission.id }
            });

            // Every standard User (even if not in any group yet) has Personal Chatbot permission by default
            if (['PERSONAL_CHAT', 'CHAT'].includes(perm.permission_key)) {
                await RolePermission.findOrCreate({
                    where: { role_id: userRole.id, permission_id: permission.id }
                });
            }
        }

        const [adminGroup] = await Group.findOrCreate({
            where: { name: 'Admin Group' },
            defaults: { description: 'Nhóm dành cho Quản trị viên hệ thống' }
        });

        const [userGroup] = await Group.findOrCreate({
            where: { name: 'User Group' },
            defaults: { description: 'Nhóm dành cho Người dùng tiêu chuẩn' }
        });

        const adminPerms = await Permission.findAll();
        for (const perm of adminPerms) {
            await GroupPermission.findOrCreate({ where: { group_id: adminGroup.id, permission_id: perm.id } });
        }

        const userPerms = await Permission.findAll({ where: { permission_key: ['USER_R', 'PERSONAL_CHAT', 'INTERNAL_CHAT'] } });
        for (const perm of userPerms) {
            await GroupPermission.findOrCreate({ where: { group_id: userGroup.id, permission_id: perm.id } });
        }
        // Ensure default User Group does NOT have DOCSTORE_* permissions by default
        const docStorePermIds = (await Permission.findAll({
            where: { permission_key: ['DOCSTORE_VIEW', 'DOCSTORE_CREATE', 'DOCSTORE_UPDATE', 'DOCSTORE_DELETE', 'DOC_VIEW', 'DOC_UPLOAD', 'DOC_DELETE'] },
            attributes: ['id']
        })).map(p => p.id);
        if (docStorePermIds.length > 0) {
            await GroupPermission.destroy({ where: { group_id: userGroup.id, permission_id: docStorePermIds } });
        }

        const adminEmail = process.env.DEFAULT_ADMIN_EMAIL;
        const adminPassword = process.env.DEFAULT_ADMIN_PASSWORD;
        const adminExist = await User.findOne({ where: { email: adminEmail } });

        if (!adminExist) {
            const password_hash = await bcrypt.hash(adminPassword, 10);
            
            const newAdmin = await User.create({
                email: adminEmail,
                full_name: 'System Admin',
                password_hash: password_hash,
                role_id: adminRole.id,
                is_active: true
            });

            await UserGroup.findOrCreate({
                where: { user_id: newAdmin.id, group_id: adminGroup.id }
            });

            console.log('Admin account created successfully:');
            console.log(`   - Email: ${adminEmail}`);
            console.log(`   - Password: ${adminPassword}`);
        } else {
            console.log('Admin account already exists, skipping initialization.');
            
            await UserGroup.findOrCreate({
                where: { user_id: adminExist.id, group_id: adminGroup.id }
            });
        }
    } catch (error) {
        console.error('Error initializing data:', error);
    }
}

seedAdmin().then(() => {
    console.log('Initialization process completed.');
    process.exit(0);
}).catch((err) => {
    console.error('Unexpected error:', err);
    process.exit(1);
});