const express = require('express');
const router = express.Router();
const multer = require('multer');
const documentStoreController = require('../controllers/documentStoreController');
const { checkPermission, checkAnyPermission, checkGroupMembership } = require('../middleware/authMiddleware');
const { ragUpsertLimiter } = require('../middleware/rateLimiter');

const upload = multer({
    dest: 'uploads/tmp_docstores/',
    limits: { fileSize: 25 * 1024 * 1024 }
});

// Document Stores (exclusive to Internal Chatbot administration)
router.get('/document-stores', checkPermission('DOCSTORE_VIEW'), documentStoreController.listStores);
router.post('/document-stores', checkPermission('DOCSTORE_CREATE'), documentStoreController.createStore);
router.get(
    '/document-stores/:storeId',
    checkAnyPermission(['DOCSTORE_VIEW', 'DOCSTORE_UPDATE', 'DOCSTORE_DELETE']),
    documentStoreController.getStoreById
);
router.put('/document-stores/:storeId', checkPermission('DOCSTORE_UPDATE'), documentStoreController.updateStore);
router.delete('/document-stores/:storeId', checkPermission('DOCSTORE_DELETE'), documentStoreController.deleteStore);

// Loaders: Preview Chunks + Process & Save + Delete
router.post(
    '/document-stores/:storeId/loaders/preview',
    ragUpsertLimiter,
    checkPermission('DOCSTORE_UPDATE'),
    upload.single('file'),
    documentStoreController.previewLoaderChunks
);
router.post(
    '/document-stores/:storeId/loaders/process',
    ragUpsertLimiter,
    checkPermission('DOCSTORE_UPDATE'),
    upload.single('file'),
    documentStoreController.processAndSaveLoader
);
router.post(
    '/document-stores/:storeId/loaders/process-batch',
    ragUpsertLimiter,
    checkPermission('DOCSTORE_UPDATE'),
    upload.array('files', 20),
    documentStoreController.processBatchLoaders
);
router.delete(
    '/document-stores/:storeId/loaders/:loaderId',
    checkPermission('DOCSTORE_DELETE'),
    documentStoreController.deleteLoader
);

// Chunks: View paginated, Edit, Delete
router.get(
    '/document-stores/:storeId/chunks/:loaderId',
    checkAnyPermission(['DOCSTORE_VIEW', 'DOCSTORE_UPDATE']),
    documentStoreController.getLoaderChunks
);
router.put(
    '/document-stores/:storeId/chunks/:chunkId',
    checkPermission('DOCSTORE_UPDATE'),
    documentStoreController.editChunk
);
router.delete(
    '/document-stores/:storeId/chunks/:chunkId',
    checkAnyPermission(['DOCSTORE_UPDATE', 'DOCSTORE_DELETE']),
    documentStoreController.deleteChunk
);

// Upsert to PGVector & Retrieval Playground
router.post('/document-stores/:storeId/upsert', ragUpsertLimiter, checkPermission('DOCSTORE_UPDATE'), documentStoreController.upsertStore);
router.post('/document-stores/:storeId/query', checkPermission('DOCSTORE_VIEW'), documentStoreController.queryStorePlayground);

// Group <-> Document Store binding (AgentNode knowledge binding)
router.get(
    '/groups/:groupId/document-stores',
    checkGroupMembership,
    documentStoreController.getGroupDocumentStores
);
router.put(
    '/groups/:groupId/document-stores',
    checkGroupMembership,
    checkAnyPermission(['GROUP_U', 'DOCSTORE_CREATE', 'DOCSTORE_UPDATE']),
    documentStoreController.setGroupDocumentStores
);

module.exports = router;
