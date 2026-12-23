const documentService = require('../services/documentService');
const ragClient = require('../services/ragClient');
const catchAsync = require('../utils/catchAsync');

const documentController = {
    getMyInternalGroups: catchAsync(async (req, res) => {
        const groups = await documentService.getMyInternalGroups(req.user.id);
        return res.status(200).json({ data: groups });
    }),

    getRagHealth: catchAsync(async (req, res) => {
        const health = await ragClient.checkHealth();
        return res.status(200).json(health);
    }),

    listGroupDocuments: catchAsync(async (req, res) => {
        const docs = await documentService.listGroupDocuments(req.params.groupId);
        return res.status(200).json({ data: docs });
    }),

    uploadGroupDocuments: catchAsync(async (req, res) => {
        const docs = await documentService.uploadGroupDocuments(
            req.params.groupId,
            req.user.id,
            req.files || []
        );
        return res.status(201).json({
            message: 'Đã tải lên tài liệu và đưa vào hàng đợi lập chỉ mục RAG.',
            data: docs
        });
    }),

    deleteGroupDocument: catchAsync(async (req, res) => {
        const result = await documentService.deleteGroupDocument(req.params.groupId, req.params.docId);
        return res.status(200).json(result);
    }),

    reindexGroupDocument: catchAsync(async (req, res) => {
        const doc = await documentService.reindexGroupDocument(req.params.groupId, req.params.docId);
        return res.status(200).json({ message: 'Đã đưa tài liệu vào hàng đợi lập chỉ mục lại.', data: doc });
    })
};

module.exports = documentController;
