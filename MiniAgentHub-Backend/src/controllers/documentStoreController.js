const documentStoreService = require('../services/documentStoreService');
const auditService = require('../services/auditService');
const catchAsync = require('../utils/catchAsync');

const documentStoreController = {
    listStores: catchAsync(async (req, res) => {
        const data = await documentStoreService.listStores(req.user.id);
        return res.status(200).json({ data });
    }),

    getStoreById: catchAsync(async (req, res) => {
        const data = await documentStoreService.getStoreById(req.user.id, req.params.storeId);
        return res.status(200).json({ data });
    }),

    createStore: catchAsync(async (req, res) => {
        const data = await documentStoreService.createStore(req.user.id, req.body);
        await auditService.log({ req, action: 'DOCSTORE_CREATE', targetType: 'DocumentStore', targetId: data.id, details: { name: data.name } });
        return res.status(201).json({ message: 'Tạo Document Store thành công.', data });
    }),

    updateStore: catchAsync(async (req, res) => {
        const data = await documentStoreService.updateStore(req.user.id, req.params.storeId, req.body);
        await auditService.log({ req, action: 'DOCSTORE_UPDATE', targetType: 'DocumentStore', targetId: req.params.storeId, details: { name: data.name } });
        return res.status(200).json({ message: 'Cập nhật Document Store thành công.', data });
    }),

    deleteStore: catchAsync(async (req, res) => {
        const result = await documentStoreService.deleteStore(req.user.id, req.params.storeId);
        await auditService.log({ req, action: 'DOCSTORE_DELETE', targetType: 'DocumentStore', targetId: req.params.storeId });
        return res.status(200).json(result);
    }),

    previewLoaderChunks: catchAsync(async (req, res) => {
        const data = await documentStoreService.previewLoaderChunks(
            req.user.id,
            req.params.storeId,
            req.file,
            req.body
        );
        return res.status(200).json({ data });
    }),

    processAndSaveLoader: catchAsync(async (req, res) => {
        const data = await documentStoreService.processAndSaveLoader(
            req.user.id,
            req.params.storeId,
            req.file,
            req.body
        );
        return res.status(201).json({ message: 'Đã chia chunk và lưu vào Document Store.', data });
    }),

    processBatchLoaders: catchAsync(async (req, res) => {
        const data = await documentStoreService.processBatchLoaders(
            req.user.id,
            req.params.storeId,
            req.files || [],
            req.body
        );
        return res.status(201).json({
            message: `Đã xử lý ${data.succeeded.length}/${data.total} tài liệu.`,
            data
        });
    }),

    deleteLoader: catchAsync(async (req, res) => {
        const result = await documentStoreService.deleteLoader(
            req.user.id,
            req.params.storeId,
            req.params.loaderId
        );
        return res.status(200).json(result);
    }),

    getLoaderChunks: catchAsync(async (req, res) => {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 30));
        const data = await documentStoreService.getLoaderChunks(
            req.user.id,
            req.params.storeId,
            req.params.loaderId,
            page,
            limit
        );
        return res.status(200).json({ data });
    }),

    editChunk: catchAsync(async (req, res) => {
        const data = await documentStoreService.editChunk(
            req.user.id,
            req.params.storeId,
            req.params.chunkId,
            req.body
        );
        return res.status(200).json({ message: 'Đã cập nhật chunk.', data });
    }),

    deleteChunk: catchAsync(async (req, res) => {
        const result = await documentStoreService.deleteChunk(
            req.user.id,
            req.params.storeId,
            req.params.chunkId
        );
        return res.status(200).json(result);
    }),

    upsertStore: catchAsync(async (req, res) => {
        const result = await documentStoreService.upsertStore(req.user.id, req.params.storeId);
        await auditService.log({
            req,
            action: 'DOCSTORE_UPSERT',
            targetType: 'DocumentStore',
            targetId: req.params.storeId,
            details: { queued_loaders: result.queued_loaders, async: Boolean(result.async) }
        });
        return res.status(result.async ? 202 : 200).json(result);
    }),

    queryStorePlayground: catchAsync(async (req, res) => {
        const data = await documentStoreService.queryStorePlayground(
            req.user.id,
            req.params.storeId,
            req.body
        );
        return res.status(200).json({ data });
    }),

    getGroupDocumentStores: catchAsync(async (req, res) => {
        const data = await documentStoreService.getGroupDocumentStores(req.params.groupId);
        return res.status(200).json({ data });
    }),

    setGroupDocumentStores: catchAsync(async (req, res) => {
        const data = await documentStoreService.setGroupDocumentStores(
            req.user.id,
            req.params.groupId,
            req.body.stores || []
        );
        await auditService.log({ req, action: 'GROUP_STORE_BIND', targetType: 'Group', targetId: req.params.groupId, details: { storeCount: (req.body.stores || []).length } });
        return res.status(200).json({ message: 'Đã cập nhật Document Stores cho nhóm nội bộ.', data });
    })
};

module.exports = documentStoreController;
