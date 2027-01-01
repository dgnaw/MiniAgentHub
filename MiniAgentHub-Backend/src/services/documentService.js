const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { Sequelize } = require('sequelize');
const { Group, GroupDocument, User, Role, UserGroup, Permission } = require('../models');
const { ragIndexQueue } = require('../config/queue');
const ragClient = require('./ragClient');
const AppError = require('../utils/AppError');

const ALLOWED_EXT = new Set(['.pdf', '.docx', '.txt', '.md', '.csv']);
const GROUP_DOCS_DIR = path.join(__dirname, '..', '..', 'uploads', 'group_docs');

const ensureDir = async (dirPath) => {
    await fsp.mkdir(dirPath, { recursive: true });
};

const documentService = {
    getMyInternalGroups: async (userId) => {
        const userRecord = await User.findByPk(userId, {
            include: [{ model: Role, attributes: ['name'] }]
        });
        const isAdmin = userRecord?.Role?.name === 'Admin';

        const docCountLiteral = Sequelize.literal(`(
            SELECT COUNT(*)::int
            FROM group_document_stores gds
            JOIN document_stores ds ON ds.id = gds.store_id
            WHERE gds.group_id = "Group"."id"
              AND ds.status = 'UPSERTED'
        )`);

        const totalDocCountLiteral = Sequelize.literal(`(
            SELECT COUNT(*)::int
            FROM group_document_stores gds
            WHERE gds.group_id = "Group"."id"
        )`);

        const internalChatInclude = [{
            model: Permission,
            attributes: [],
            where: { permission_key: 'INTERNAL_CHAT' },
            through: { attributes: [] },
            required: true
        }];

        if (isAdmin) {
            return await Group.findAll({
                include: internalChatInclude,
                attributes: {
                    include: [
                        [docCountLiteral, 'indexed_doc_count'],
                        [totalDocCountLiteral, 'total_doc_count']
                    ]
                },
                order: [['name', 'ASC']]
            });
        }

        const memberships = await UserGroup.findAll({
            where: { user_id: userId },
            attributes: ['group_id']
        });
        const groupIds = memberships.map(m => m.group_id);
        if (groupIds.length === 0) return [];

        return await Group.findAll({
            where: { id: groupIds },
            include: internalChatInclude,
            attributes: {
                include: [
                    [docCountLiteral, 'indexed_doc_count'],
                    [totalDocCountLiteral, 'total_doc_count']
                ]
            },
            order: [['name', 'ASC']]
        });
    },

    listGroupDocuments: async (groupId) => {
        const group = await Group.findByPk(groupId);
        if (!group) throw new AppError('group.notFound', 'NOT_FOUND');

        return await GroupDocument.findAll({
            where: { group_id: groupId },
            include: [
                { model: User, as: 'uploader', attributes: ['id', 'full_name', 'email'] }
            ],
            order: [['created_at', 'DESC']]
        });
    },

    uploadGroupDocuments: async (groupId, userId, files) => {
        const group = await Group.findByPk(groupId);
        if (!group) throw new AppError('group.notFound', 'NOT_FOUND');
        if (!files || files.length === 0) {
            throw new AppError('Vui lòng chọn ít nhất một tài liệu để tải lên.', 'BAD_REQUEST');
        }

        const targetDir = path.join(GROUP_DOCS_DIR, groupId);
        await ensureDir(targetDir);

        const createdDocs = [];
        for (const file of files) {
            const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
            const ext = path.extname(originalName).toLowerCase();

            if (!ALLOWED_EXT.has(ext)) {
                if (file.path && fs.existsSync(file.path)) {
                    await fsp.unlink(file.path).catch(() => {});
                }
                throw new AppError(
                    `Định dạng ${ext} chưa hỗ trợ cho kho RAG. Chỉ hỗ trợ: .pdf, .docx, .txt, .md, .csv`,
                    'BAD_REQUEST'
                );
            }

            const safeBase = path.basename(originalName).replace(/[\\/:*?"<>|]/g, '_');
            const storedFileName = `${Date.now()}_${safeBase}`;
            const finalPath = path.join(targetDir, storedFileName);

            await fsp.rename(file.path, finalPath);

            const docRecord = await GroupDocument.create({
                group_id: groupId,
                file_name: safeBase,
                original_name: originalName,
                file_size: file.size || 0,
                mime_type: file.mimetype,
                storage_path: finalPath,
                status: 'pending',
                uploaded_by: userId
            });

            await ragIndexQueue.add('ingestGroupDocument', {
                documentId: docRecord.id,
                groupId,
                filePath: finalPath,
                fileName: safeBase
            });

            createdDocs.push(docRecord);
        }

        return createdDocs;
    },

    deleteGroupDocument: async (groupId, docId) => {
        const doc = await GroupDocument.findOne({
            where: { id: docId, group_id: groupId }
        });
        if (!doc) throw new AppError('Không tìm thấy tài liệu.', 'NOT_FOUND');

        try {
            await ragClient.deleteDocument({ groupId, fileName: doc.file_name });
        } catch (err) {
            console.warn('[DocumentService] Failed deleting vectors from RAG Service:', err.message);
        }

        if (doc.storage_path && fs.existsSync(doc.storage_path)) {
            await fsp.unlink(doc.storage_path).catch(() => {});
        }

        await doc.destroy();
        return { message: 'Đã xóa tài liệu khỏi kho nhóm và vector database.' };
    },

    reindexGroupDocument: async (groupId, docId) => {
        const doc = await GroupDocument.findOne({
            where: { id: docId, group_id: groupId }
        });
        if (!doc) throw new AppError('Không tìm thấy tài liệu.', 'NOT_FOUND');
        if (!doc.storage_path || !fs.existsSync(doc.storage_path)) {
            throw new AppError('File gốc không còn tồn tại trên máy chủ.', 'NOT_FOUND');
        }

        await doc.update({ status: 'pending', error_message: null });
        await ragIndexQueue.add('ingestGroupDocument', {
            documentId: doc.id,
            groupId,
            filePath: doc.storage_path,
            fileName: doc.file_name
        });

        return doc;
    }
};

module.exports = documentService;
