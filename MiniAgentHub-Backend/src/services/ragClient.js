const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');

const getRagBaseUrl = () => (process.env.RAG_SERVICE_URL || 'http://localhost:8000').replace(/\/+$/, '');
const getInternalKey = () => process.env.RAG_INTERNAL_API_KEY || 'miniagenthub-internal-rag-secret';

const ragClient = {
    getGroupNamespace: (groupId) => `group:${groupId}`,

    checkHealth: async () => {
        try {
            const res = await axios.get(`${getRagBaseUrl()}/internal/health`, { timeout: 5000 });
            return { ok: true, ...res.data };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    },

    previewChunks: async ({ filePath, fileName, splitterType = 'recursive', chunkSize = 1200, chunkOverlap = 200, customSeparator = '', previewLimit = 20 }) => {
        const form = new FormData();
        form.append('file', fs.createReadStream(filePath), { filename: fileName });
        form.append('file_name', fileName);
        form.append('splitter_type', splitterType);
        form.append('chunk_size', String(chunkSize));
        form.append('chunk_overlap', String(chunkOverlap));
        if (customSeparator) form.append('custom_separator', customSeparator);
        form.append('preview_limit', String(previewLimit));

        const res = await axios.post(`${getRagBaseUrl()}/internal/preview-chunks`, form, {
            headers: {
                ...form.getHeaders(),
                'X-Internal-API-Key': getInternalKey(),
            },
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
            timeout: 60000,
        });
        return res.data;
    },

    processFile: async ({ filePath, fileName, splitterType = 'recursive', chunkSize = 1200, chunkOverlap = 200, customSeparator = '' }) => {
        const form = new FormData();
        form.append('file', fs.createReadStream(filePath), { filename: fileName });
        form.append('file_name', fileName);
        form.append('splitter_type', splitterType);
        form.append('chunk_size', String(chunkSize));
        form.append('chunk_overlap', String(chunkOverlap));
        if (customSeparator) form.append('custom_separator', customSeparator);

        const res = await axios.post(`${getRagBaseUrl()}/internal/process-file`, form, {
            headers: {
                ...form.getHeaders(),
                'X-Internal-API-Key': getInternalKey(),
            },
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
            timeout: 120000,
        });
        return res.data;
    },

    upsertChunks: async ({ storeId, docId, fileName, chunks }) => {
        const res = await axios.post(
            `${getRagBaseUrl()}/internal/upsert-chunks`,
            {
                store_id: storeId,
                doc_id: docId,
                file_name: fileName,
                chunks: chunks.map((c) => ({
                    chunk_no: c.chunk_no,
                    page_content: c.page_content,
                    metadata: c.metadata || {},
                })),
            },
            {
                headers: {
                    'X-Internal-API-Key': getInternalKey(),
                    'Content-Type': 'application/json',
                },
                maxBodyLength: Infinity,
                maxContentLength: Infinity,
                timeout: 180000,
            }
        );
        return res.data;
    },

    deleteStoreVectors: async (storeId) => {
        const res = await axios.delete(`${getRagBaseUrl()}/internal/stores/${storeId}`, {
            headers: { 'X-Internal-API-Key': getInternalKey() },
            timeout: 30000,
        });
        return res.data;
    },

    deleteStoreDocVectors: async (storeId, docId) => {
        const res = await axios.delete(`${getRagBaseUrl()}/internal/stores/${storeId}/docs/${docId}`, {
            headers: { 'X-Internal-API-Key': getInternalKey() },
            timeout: 30000,
        });
        return res.data;
    },

    retrieveMulti: async ({ storeIds, query, topK = 5 }) => {
        const res = await axios.post(
            `${getRagBaseUrl()}/internal/retrieve-multi`,
            {
                store_ids: storeIds,
                query,
                top_k: topK,
            },
            {
                headers: {
                    'X-Internal-API-Key': getInternalKey(),
                    'Content-Type': 'application/json',
                },
                timeout: 30000,
            }
        );
        return res.data; // { context, sources, chunks, elapsed_ms }
    },

    // Legacy helpers kept for backward compatibility
    ingestDocument: async ({ groupId, filePath, fileName }) => {
        const form = new FormData();
        form.append('namespace', ragClient.getGroupNamespace(groupId));
        form.append('file_name', fileName);
        form.append('file', fs.createReadStream(filePath), { filename: fileName });

        const res = await axios.post(`${getRagBaseUrl()}/internal/ingest`, form, {
            headers: {
                ...form.getHeaders(),
                'X-Internal-API-Key': getInternalKey(),
            },
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
            timeout: 180000,
        });
        return res.data;
    },

    deleteDocument: async ({ groupId, fileName }) => {
        const res = await axios.delete(`${getRagBaseUrl()}/internal/documents`, {
            headers: {
                'X-Internal-API-Key': getInternalKey(),
                'Content-Type': 'application/json',
            },
            data: {
                namespace: ragClient.getGroupNamespace(groupId),
                file_name: fileName,
            },
            timeout: 30000,
        });
        return res.data;
    },

    retrieveContext: async ({ groupId, query, topK = 5 }) => {
        const res = await axios.post(
            `${getRagBaseUrl()}/internal/retrieve`,
            {
                namespace: ragClient.getGroupNamespace(groupId),
                query,
                top_k: topK,
            },
            {
                headers: {
                    'X-Internal-API-Key': getInternalKey(),
                    'Content-Type': 'application/json',
                },
                timeout: 30000,
            }
        );
        return res.data;
    },
};

module.exports = ragClient;
