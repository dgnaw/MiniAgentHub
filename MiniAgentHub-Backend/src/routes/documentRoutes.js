const express = require('express');
const router = express.Router();
const multer = require('multer');
const documentController = require('../controllers/documentController');
const { checkPermission, checkGroupMembership } = require('../middleware/authMiddleware');

const upload = multer({
    dest: 'uploads/tmp_group_docs/',
    limits: { fileSize: 25 * 1024 * 1024 } // 25MB per internal document
});

router.get('/groups/my-groups', documentController.getMyInternalGroups);
router.get('/rag/health', documentController.getRagHealth);

router.get(
    '/groups/:groupId/documents',
    checkGroupMembership,
    documentController.listGroupDocuments
);

router.post(
    '/groups/:groupId/documents',
    checkPermission('DOC_UPLOAD'),
    checkGroupMembership,
    upload.array('files', 10),
    documentController.uploadGroupDocuments
);

router.post(
    '/groups/:groupId/documents/:docId/reindex',
    checkPermission('DOC_UPLOAD'),
    checkGroupMembership,
    documentController.reindexGroupDocument
);

router.delete(
    '/groups/:groupId/documents/:docId',
    checkPermission('DOC_DELETE'),
    checkGroupMembership,
    documentController.deleteGroupDocument
);

module.exports = router;
