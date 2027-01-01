const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const {
    DocumentStore,
    DocumentStoreLoader,
    DocumentStoreFileChunk,
    GroupDocumentStore,
    Group,
    User,
    Role,
    UserGroup
} = require('../models');
const ragClient = require('./ragClient');
const AppError = require('../utils/AppError');

const ALLOWED_EXT = new Set(['.pdf', '.docx', '.txt', '.md', '.csv']);
const DOCSTORE_UPLOAD_DIR = path.join(__dirname, '..', '..', 'uploads', 'docstores');

const isUserAdmin = async (userId) => {
    const u = await User.findByPk(userId, { include: [{ model: Role, attributes: ['name'] }] });
    return u?.Role?.name === 'Admin';
};

const getAccessibleStoreIds = async (userId) => {
    const admin = await isUserAdmin(userId);
    if (admin) return null; // null = unrestricted (all stores)

    const userGroups = await UserGroup.findAll({ where: { user_id: userId }, attributes: ['group_id'] });
    const groupIds = userGroups.map((ug) => ug.group_id);

    const linked = groupIds.length > 0
        ? await GroupDocumentStore.findAll({ where: { group_id: groupIds }, attributes: ['store_id'] })
        : [];
    const created = await DocumentStore.findAll({ where: { created_by: userId }, attributes: ['id'] });

    return [...new Set([...linked.map((l) => l.store_id), ...created.map((c) => c.id)])];
};

const assertStoreAccess = async (userId, storeId) => {
    const store = await DocumentStore.findByPk(storeId);
    if (!store) throw new AppError('Không tìm thấy Document Store.', 'NOT_FOUND');

    const accessibleIds = await getAccessibleStoreIds(userId);
    if (accessibleIds !== null && !accessibleIds.includes(storeId)) {
        throw new AppError('auth.forbidden', 'FORBIDDEN');
    }
    return store;
};

const recomputeStoreStats = async (storeId, overrideStatus = null) => {
    const loaders = await DocumentStoreLoader.findAll({ where: { store_id: storeId } });
    const totalChunks = loaders.reduce((sum, l) => sum + (l.total_chunks || 0), 0);
    const totalChars = loaders.reduce((sum, l) => sum + (l.total_chars || 0), 0);

    let status = overrideStatus;
    if (!status) {
        if (loaders.length === 0) {
            status = 'EMPTY';
        } else if (loaders.some((l) => l.status === 'UPSERTING')) {
            status = 'UPSERTING';
        } else if (loaders.every((l) => l.status === 'UPSERTED')) {
            status = 'UPSERTED';
        } else {
            status = 'STALE';
        }
    }

    await DocumentStore.update(
        { total_chunks: totalChunks, total_chars: totalChars, status },
        { where: { id: storeId } }
    );
    return { total_chunks: totalChunks, total_chars: totalChars, status };
};

const documentStoreService = {
    listStores: async (userId) => {
        const accessibleIds = await getAccessibleStoreIds(userId);
        const where = accessibleIds === null ? {} : { id: { [Op.in]: accessibleIds } };

        const stores = await DocumentStore.findAll({
            where,
            include: [
                {
                    model: DocumentStoreLoader,
                    as: 'loaders',
                    attributes: ['id', 'loader_type', 'original_name', 'status', 'total_chunks', 'total_chars']
                },
                {
                    model: Group,
                    as: 'groups',
                    attributes: ['id', 'name'],
                    through: { attributes: ['top_k', 'description', 'return_source_documents'] }
                }
            ],
            order: [['updated_at', 'DESC']]
        });

        return stores.map((s) => {
            const plain = s.get({ plain: true });
            return {
                ...plain,
                loader_count: plain.loaders?.length || 0,
                where_used: (plain.groups || []).map((g) => ({ id: g.id, name: g.name }))
            };
        });
    },

    getStoreById: async (userId, storeId) => {
        await assertStoreAccess(userId, storeId);
        const store = await DocumentStore.findByPk(storeId, {
            include: [
                {
                    model: DocumentStoreLoader,
                    as: 'loaders',
                    order: [['created_at', 'DESC']]
                },
                {
                    model: Group,
                    as: 'groups',
                    attributes: ['id', 'name'],
                    through: { attributes: ['top_k', 'description', 'return_source_documents'] }
                }
            ],
            order: [[{ model: DocumentStoreLoader, as: 'loaders' }, 'created_at', 'DESC']]
        });
        const plain = store.get({ plain: true });
        return {
            ...plain,
            where_used: (plain.groups || []).map((g) => ({ id: g.id, name: g.name }))
        };
    },

    createStore: async (userId, { name, description, group_ids }) => {
        if (!name || !name.trim()) {
            throw new AppError('Tên Document Store không được để trống.', 'BAD_REQUEST');
        }
        const store = await DocumentStore.create({
            name: name.trim(),
            description: description?.trim() || null,
            status: 'EMPTY',
            created_by: userId
        });

        if (Array.isArray(group_ids) && group_ids.length > 0) {
            const uniqueIds = [...new Set(group_ids)];
            await GroupDocumentStore.bulkCreate(
                uniqueIds.map((gid) => ({ group_id: gid, store_id: store.id })),
                { ignoreDuplicates: true }
            );
        }
        return store;
    },

    updateStore: async (userId, storeId, { name, description }) => {
        const store = await assertStoreAccess(userId, storeId);
        if (name !== undefined && name.trim()) store.name = name.trim();
        if (description !== undefined) store.description = description?.trim() || null;
        await store.save();
        return store;
    },

    deleteStore: async (userId, storeId) => {
        const store = await assertStoreAccess(userId, storeId);
        const loaders = await DocumentStoreLoader.findAll({ where: { store_id: storeId } });

        try {
            await ragClient.deleteStoreVectors(storeId);
        } catch (err) {
            console.warn('[DocStore] Could not delete vectors from RAG service:', err.message);
        }

        for (const l of loaders) {
            if (l.storage_path && fs.existsSync(l.storage_path)) {
                await fsp.unlink(l.storage_path).catch(() => {});
            }
        }

        await DocumentStoreFileChunk.destroy({ where: { store_id: storeId } });
        await DocumentStoreLoader.destroy({ where: { store_id: storeId } });
        await GroupDocumentStore.destroy({ where: { store_id: storeId } });
        await store.destroy();

        return { message: 'Đã xóa Document Store và toàn bộ vector liên quan.' };
    },

    previewLoaderChunks: async (userId, storeId, file, config) => {
        await assertStoreAccess(userId, storeId);
        if (!file) throw new AppError('Vui lòng chọn file để xem trước chunks.', 'BAD_REQUEST');

        const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
        const ext = path.extname(originalName).toLowerCase();
        if (!ALLOWED_EXT.has(ext)) {
            await fsp.unlink(file.path).catch(() => {});
            throw new AppError(`Định dạng ${ext} không hỗ trợ. Chỉ hỗ trợ: .pdf, .docx, .txt, .md, .csv`, 'BAD_REQUEST');
        }

        try {
            const preview = await ragClient.previewChunks({
                filePath: file.path,
                fileName: originalName,
                splitterType: config.splitterType || 'recursive',
                chunkSize: parseInt(config.chunkSize, 10) || 1200,
                chunkOverlap: parseInt(config.chunkOverlap, 10) || 200,
                customSeparator: config.customSeparator || '',
                previewLimit: parseInt(config.previewLimit, 10) || 20
            });
            return { ...preview, file_name: originalName };
        } finally {
            await fsp.unlink(file.path).catch(() => {});
        }
    },

    processAndSaveLoader: async (userId, storeId, file, config) => {
        await assertStoreAccess(userId, storeId);
        if (!file) throw new AppError('Vui lòng chọn file để lưu vào Document Store.', 'BAD_REQUEST');

        const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
        const ext = path.extname(originalName).toLowerCase();
        if (!ALLOWED_EXT.has(ext)) {
            await fsp.unlink(file.path).catch(() => {});
            throw new AppError(`Định dạng ${ext} không hỗ trợ. Chỉ hỗ trợ: .pdf, .docx, .txt, .md, .csv`, 'BAD_REQUEST');
        }

        const splitterType = config.splitterType || 'recursive';
        const parsedChunkSize = parseInt(config.chunkSize, 10);
        const chunkSize = Number.isNaN(parsedChunkSize) ? 1200 : parsedChunkSize;
        const parsedChunkOverlap = parseInt(config.chunkOverlap, 10);
        const chunkOverlap = Number.isNaN(parsedChunkOverlap) ? 200 : parsedChunkOverlap;
        const customSeparator = config.customSeparator || '';

        const targetDir = path.join(DOCSTORE_UPLOAD_DIR, storeId);
        await fsp.mkdir(targetDir, { recursive: true });
        const safeBase = path.basename(originalName).replace(/[\\/:*?"<>|]/g, '_');
        const finalPath = path.join(targetDir, `${Date.now()}_${safeBase}`);
        await fsp.rename(file.path, finalPath);

        let processed;
        try {
            processed = await ragClient.processFile({
                filePath: finalPath,
                fileName: originalName,
                splitterType,
                chunkSize,
                chunkOverlap,
                customSeparator
            });
        } catch (err) {
            await fsp.unlink(finalPath).catch(() => {});
            const detail = err.response?.data?.detail || err.message;
            throw new AppError(`Lỗi xử lý file bên RAG Service: ${detail}`, 'INTERNAL_ERROR');
        }

        const existingLoaders = await DocumentStoreLoader.findAll({
            where: { store_id: storeId, original_name: originalName }
        });
        const existingIds = existingLoaders.map((l) => l.id);

        const transaction = await sequelize.transaction();
        let loader;
        try {
            if (existingIds.length > 0) {
                await DocumentStoreFileChunk.destroy({ where: { loader_id: existingIds }, transaction });
                await DocumentStoreLoader.destroy({ where: { id: existingIds }, transaction });
            }

            loader = await DocumentStoreLoader.create({
                store_id: storeId,
                loader_type: ext.replace('.', ''),
                file_name: safeBase,
                original_name: originalName,
                file_size: file.size || 0,
                storage_path: finalPath,
                splitter_type: splitterType,
                splitter_config: { chunkSize, chunkOverlap, customSeparator },
                total_chunks: processed.total_chunks || 0,
                total_chars: processed.total_chars || 0,
                status: 'SYNC',
                uploaded_by: userId
            }, { transaction });

            const chunkRows = (processed.chunks || []).map((c, idx) => ({
                store_id: storeId,
                loader_id: loader.id,
                chunk_no: c.chunk_no || idx + 1,
                page_content: c.page_content || '',
                metadata: c.metadata || { file_name: originalName }
            }));

            if (chunkRows.length > 0) {
                await DocumentStoreFileChunk.bulkCreate(chunkRows, { transaction });
            }

            await transaction.commit();
        } catch (dbErr) {
            await transaction.rollback();
            await fsp.unlink(finalPath).catch(() => {});
            throw dbErr;
        }

        // Clean up old PGVector embeddings and old physical files after DB replacement commits
        for (const oldLoader of existingLoaders) {
            try {
                await ragClient.deleteStoreDocVectors(storeId, oldLoader.id);
            } catch (vecErr) {
                console.warn(`[DocStore] Could not delete replaced vectors for ${oldLoader.original_name}:`, vecErr.message);
            }
            if (oldLoader.storage_path && oldLoader.storage_path !== finalPath && fs.existsSync(oldLoader.storage_path)) {
                await fsp.unlink(oldLoader.storage_path).catch(() => {});
            }
        }

        await recomputeStoreStats(storeId, 'STALE');
        return loader;
    },

    processBatchLoaders: async (userId, storeId, files = [], config = {}) => {
        await assertStoreAccess(userId, storeId);
        if (!Array.isArray(files) || files.length === 0) {
            throw new AppError('Vui lòng chọn ít nhất 1 tệp để xử lý.', 'BAD_REQUEST');
        }

        const succeeded = [];
        const failed = [];

        for (const file of files) {
            const originalName = Buffer.from(file.originalname || 'file', 'latin1').toString('utf8');
            try {
                const loader = await documentStoreService.processAndSaveLoader(userId, storeId, file, config);
                succeeded.push({
                    id: loader.id,
                    original_name: loader.original_name,
                    total_chunks: loader.total_chunks || 0,
                    total_chars: loader.total_chars || 0
                });
            } catch (err) {
                if (file.path && fs.existsSync(file.path)) {
                    await fsp.unlink(file.path).catch(() => {});
                }
                failed.push({
                    original_name: originalName,
                    error: err.message || 'Lỗi xử lý tệp'
                });
            }
        }

        return {
            total: files.length,
            succeeded,
            failed
        };
    },

    deleteLoader: async (userId, storeId, loaderId) => {
        await assertStoreAccess(userId, storeId);
        const loader = await DocumentStoreLoader.findOne({ where: { id: loaderId, store_id: storeId } });
        if (!loader) throw new AppError('Không tìm thấy tài liệu trong Store.', 'NOT_FOUND');

        try {
            await ragClient.deleteStoreDocVectors(storeId, loaderId);
        } catch (err) {
            console.warn('[DocStore] Could not delete loader vectors:', err.message);
        }

        if (loader.storage_path && fs.existsSync(loader.storage_path)) {
            await fsp.unlink(loader.storage_path).catch(() => {});
        }

        await DocumentStoreFileChunk.destroy({ where: { loader_id: loaderId } });
        await loader.destroy();
        await recomputeStoreStats(storeId);
        return { message: 'Đã xóa tài liệu và các chunks liên quan.' };
    },

    getLoaderChunks: async (userId, storeId, loaderId, page = 1, limit = 30) => {
        const store = await assertStoreAccess(userId, storeId);
        const loader = await DocumentStoreLoader.findOne({ where: { id: loaderId, store_id: storeId } });
        if (!loader) throw new AppError('Không tìm thấy tài liệu.', 'NOT_FOUND');

        const offset = (page - 1) * limit;
        const { rows, count } = await DocumentStoreFileChunk.findAndCountAll({
            where: { store_id: storeId, loader_id: loaderId },
            order: [['chunk_no', 'ASC']],
            limit,
            offset
        });

        return {
            storeName: store.name,
            loader,
            chunks: rows,
            total: count,
            page,
            limit,
            totalPages: Math.ceil(count / limit)
        };
    },

    editChunk: async (userId, storeId, chunkId, { page_content, metadata }) => {
        await assertStoreAccess(userId, storeId);
        const chunk = await DocumentStoreFileChunk.findOne({ where: { id: chunkId, store_id: storeId } });
        if (!chunk) throw new AppError('Không tìm thấy chunk.', 'NOT_FOUND');

        if (page_content !== undefined) chunk.page_content = page_content;
        if (metadata !== undefined) chunk.metadata = metadata;
        await chunk.save();

        // Recompute loader stats & mark STALE so user knows to Upsert
        const allChunks = await DocumentStoreFileChunk.findAll({
            where: { loader_id: chunk.loader_id },
            attributes: ['page_content']
        });
        const totalChars = allChunks.reduce((sum, c) => sum + (c.page_content?.length || 0), 0);
        await DocumentStoreLoader.update(
            { total_chunks: allChunks.length, total_chars: totalChars, status: 'STALE' },
            { where: { id: chunk.loader_id } }
        );
        await recomputeStoreStats(storeId, 'STALE');
        return chunk;
    },

    deleteChunk: async (userId, storeId, chunkId) => {
        await assertStoreAccess(userId, storeId);
        const chunk = await DocumentStoreFileChunk.findOne({ where: { id: chunkId, store_id: storeId } });
        if (!chunk) throw new AppError('Không tìm thấy chunk.', 'NOT_FOUND');

        const loaderId = chunk.loader_id;
        await chunk.destroy();

        const allChunks = await DocumentStoreFileChunk.findAll({
            where: { loader_id: loaderId },
            attributes: ['page_content']
        });
        const totalChars = allChunks.reduce((sum, c) => sum + (c.page_content?.length || 0), 0);
        await DocumentStoreLoader.update(
            { total_chunks: allChunks.length, total_chars: totalChars, status: 'STALE' },
            { where: { id: loaderId } }
        );
        await recomputeStoreStats(storeId, 'STALE');
        return { message: 'Đã xóa chunk. Hãy bấm Upsert Vector DB để đồng bộ lại.' };
    },

    upsertStore: async (userId, storeId) => {
        await assertStoreAccess(userId, storeId);
        const loaders = await DocumentStoreLoader.findAll({ where: { store_id: storeId } });
        if (loaders.length === 0) {
            throw new AppError('Document Store chưa có tài liệu nào để Upsert.', 'BAD_REQUEST');
        }

        const [lockedCount] = await DocumentStore.update(
            { status: 'UPSERTING' },
            { where: { id: storeId, status: { [Op.ne]: 'UPSERTING' } } }
        );
        if (lockedCount === 0) {
            throw new AppError('Kho lưu trữ đang trong quá trình đồng bộ Vector DB. Vui lòng chờ hoàn tất.', 'CONFLICT');
        }

        // Incremental upsert: only process non-UPSERTED loaders if any exist; otherwise full resync
        const pendingLoaders = loaders.filter((l) => l.status !== 'UPSERTED');
        const targetLoaders = pendingLoaders.length > 0 ? pendingLoaders : loaders;

        // Run embedding & vector upsert asynchronously so HTTP request never times out
        setImmediate(async () => {
            let totalUpserted = 0;
            let failedCount = 0;

            for (const loader of targetLoaders) {
                try {
                    await loader.update({ status: 'UPSERTING', error_message: null });
                    const chunks = await DocumentStoreFileChunk.findAll({
                        where: { loader_id: loader.id },
                        order: [['chunk_no', 'ASC']]
                    });

                    const res = await ragClient.upsertChunks({
                        storeId,
                        docId: loader.id,
                        fileName: loader.original_name,
                        chunks
                    });

                    totalUpserted += res.upserted_chunks || 0;
                    await loader.update({ status: 'UPSERTED', error_message: null });
                } catch (err) {
                    failedCount += 1;
                    const detail = err.response?.data?.detail || err.message || 'Upsert failed';
                    console.error(`[DocStore] Failed upserting loader ${loader.original_name}:`, detail);
                    await loader.update({
                        status: 'FAILED',
                        error_message: String(detail).substring(0, 500)
                    });
                }
            }

            try {
                await recomputeStoreStats(storeId, failedCount > 0 ? 'STALE' : 'UPSERTED');
                console.log(`[DocStore] Background upsert finished for store ${storeId}: ${totalUpserted} chunks, ${failedCount} failed.`);
            } catch (statErr) {
                console.error(`[DocStore] Error recomputing stats for store ${storeId}:`, statErr.message);
            }
        });

        return {
            message: `Đã bắt đầu đồng bộ ${targetLoaders.length} tài liệu lên kho Vector ở chế độ nền...`,
            queued_loaders: targetLoaders.length,
            status: 'UPSERTING',
            async: true
        };
    },

    queryStorePlayground: async (userId, storeId, { query, topK = 5 }) => {
        await assertStoreAccess(userId, storeId);
        if (!query || !query.trim()) {
            throw new AppError('Vui lòng nhập câu hỏi truy vấn.', 'BAD_REQUEST');
        }
        return await ragClient.retrieveMulti({
            storeIds: [storeId],
            query: query.trim(),
            topK: parseInt(topK, 10) || 5
        });
    },

    getGroupDocumentStores: async (groupId) => {
        const links = await GroupDocumentStore.findAll({
            where: { group_id: groupId },
            include: [
                {
                    model: DocumentStore,
                    as: 'documentStore',
                    attributes: ['id', 'name', 'description', 'status', 'total_chunks', 'total_chars']
                }
            ]
        });
        return links;
    },

    setGroupDocumentStores: async (userId, groupId, storesConfig = []) => {
        const group = await Group.findByPk(groupId);
        if (!group) throw new AppError('group.notFound', 'NOT_FOUND');

        const uniqueStoreIds = Array.isArray(storesConfig)
            ? [...new Set(storesConfig.map((item) => item?.store_id).filter(Boolean))]
            : [];

        if (uniqueStoreIds.length > 0) {
            const accessibleIds = await getAccessibleStoreIds(userId);
            if (accessibleIds !== null) {
                const unauthorized = uniqueStoreIds.find((sid) => !accessibleIds.includes(sid));
                if (unauthorized) {
                    throw new AppError('auth.forbidden', 'FORBIDDEN');
                }
            }
        }

        const transaction = await sequelize.transaction();
        try {
            await GroupDocumentStore.destroy({ where: { group_id: groupId }, transaction });

            if (Array.isArray(storesConfig) && storesConfig.length > 0) {
                const rows = storesConfig
                    .filter((item) => item.store_id)
                    .map((item) => ({
                        group_id: groupId,
                        store_id: item.store_id,
                        description: item.description?.trim() || null,
                        top_k: Math.max(1, Math.min(20, parseInt(item.top_k, 10) || 5)),
                        return_source_documents: item.return_source_documents !== false
                    }));
                if (rows.length > 0) {
                    await GroupDocumentStore.bulkCreate(rows, { ignoreDuplicates: true, transaction });
                }
            }
            await transaction.commit();
        } catch (err) {
            await transaction.rollback();
            throw err;
        }

        return await documentStoreService.getGroupDocumentStores(groupId);
    }
};

module.exports = documentStoreService;
