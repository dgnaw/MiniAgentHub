const { Worker } = require('bullmq');
const { createWorkerConnection } = require('../config/queue');
const { GroupDocument } = require('../models');
const ragClient = require('../services/ragClient');

const processRagIndexJob = async (job) => {
    const { documentId, groupId, filePath, fileName } = job.data;
    console.log(`[RAG Worker] Indexing document ${fileName} (${documentId}) for group ${groupId}...`);

    const doc = await GroupDocument.findByPk(documentId);
    if (!doc) {
        console.warn(`[RAG Worker] Document ${documentId} not found in DB, skipping.`);
        return;
    }

    await doc.update({ status: 'indexing', error_message: null });

    try {
        const result = await ragClient.ingestDocument({
            groupId,
            filePath,
            fileName
        });

        await doc.update({
            status: 'indexed',
            chunk_count: result?.chunk_count || 0,
            error_message: null
        });

        console.log(`[RAG Worker] Indexed ${fileName} (${result?.chunk_count || 0} chunks).`);
    } catch (err) {
        const errMsg = err.response?.data?.detail || err.message || 'RAG indexing failed';
        console.error(`[RAG Worker] Failed indexing ${fileName}:`, errMsg);
        await doc.update({
            status: 'failed',
            error_message: String(errMsg).substring(0, 500)
        });
        throw err;
    }
};

let ragIndexWorker = null;

if (process.env.USE_REDIS !== 'false') {
    ragIndexWorker = new Worker('ragIndexQueue', processRagIndexJob, {
        connection: createWorkerConnection('BullMQ RagWorker'),
        concurrency: 2
    });

    ragIndexWorker.on('failed', (job, err) => {
        console.error(`[RAG Worker] Job ${job?.id} failed:`, err.message);
    });

    console.log('[RAG Worker] Started BullMQ worker for ragIndexQueue');
}

module.exports = { ragIndexWorker, processRagIndexJob };
