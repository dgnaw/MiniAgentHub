const { createParser } = require('eventsource-parser');
const fsp = require('fs').promises;
const aiService = require('../aiService');

const GEMINI_FREE_MODELS = [
    {
        id: 'gemini:gemini-flash-latest',
        name: 'Gemini Flash Latest',
        desc: 'Google Free — Luôn dùng bản Flash mới nhất, đọc trực tiếp ảnh & PDF'
    },
    {
        id: 'gemini:gemini-flash-lite-latest',
        name: 'Gemini Flash-Lite Latest',
        desc: 'Google Free — Siêu nhẹ, tốc độ cao, hạn mức miễn phí lớn'
    },
    {
        id: 'gemini:gemini-3.1-flash-lite',
        name: 'Gemini 3.1 Flash Lite',
        desc: 'Google Free — Nhanh, ổn định, đa phương thức (ảnh, PDF, văn bản)'
    },
    {
        id: 'gemini:gemma-4-31b-it',
        name: 'Gemma 4 31B IT',
        desc: 'Google Free — Mô hình Gemma 4 mạnh mẽ, hỗ trợ tiếng Việt tốt'
    }
];

const getGeminiApiKey = (customKey, allowEnvFallback = true) => {
    const key = (customKey && customKey.trim()) || (allowEnvFallback ? process.env.GEMINI_API_KEY : '');
    return key && key.trim() !== '' ? key.trim() : null;
};

const toGeminiModelName = (modelId) => {
    if (!modelId) return 'gemini-flash-latest';
    return modelId.startsWith('gemini:') ? modelId.slice('gemini:'.length) : modelId;
};

const geminiStrategy = {
    getModels: () => GEMINI_FREE_MODELS,

    isAvailable: (customKey) => Boolean(getGeminiApiKey(customKey)),

    generateStream: async function* (params) {
        const {
            userId,
            currentSessionId,
            processedMessage,
            cleanBase64Images,
            model,
            customGeminiKey,
            allowEnvFallback = true,
            geminiInlineUploads,
            messagesOverride,
            t
        } = params;

        const apiKey = getGeminiApiKey(customGeminiKey, allowEnvFallback);
        if (!apiKey) {
            yield {
                error: t
                    ? t('ai.apiKeyInvalid')
                    : 'Chưa cấu hình Google Gemini API Key. Vui lòng thêm GEMINI_API_KEY trong cài đặt hoặc file .env.'
            };
            return;
        }

        const modelName = toGeminiModelName(model);
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

        let messagesForAI = messagesOverride;
        if (!messagesForAI) {
            messagesForAI = await aiService.buildMessagesForAI(
                userId,
                currentSessionId,
                processedMessage,
                cleanBase64Images
            );
        }

        let systemText = '';
        const contents = [];

        for (const msg of messagesForAI) {
            if (msg.role === 'system') {
                systemText += (systemText ? '\n\n' : '') + msg.content;
            } else {
                contents.push({
                    role: msg.role === 'assistant' ? 'model' : 'user',
                    parts: [{ text: msg.content || '' }]
                });
            }
        }

        // Attach native multimodal inlineData (images / PDFs) to the last user message
        if (geminiInlineUploads && geminiInlineUploads.length > 0 && contents.length > 0) {
            const lastMsg = contents[contents.length - 1];
            if (lastMsg.role === 'user') {
                for (const upload of geminiInlineUploads) {
                    lastMsg.parts.push({
                        inlineData: {
                            mimeType: upload.mimeType,
                            data: upload.data
                        }
                    });
                }
            }
        }

        const payload = {
            contents,
            generationConfig: {
                temperature: 0.7,
                maxOutputTokens: 4096
            }
        };

        if (systemText) {
            payload.systemInstruction = {
                parts: [{ text: systemText }]
            };
        }

        const fallbackCandidates = [
            modelName,
            'gemini-flash-lite-latest',
            'gemini-3.1-flash-lite',
            'gemini-flash-latest'
        ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);

        let response = null;
        let lastStatus = 0;
        let lastErrBody = '';

        for (let i = 0; i < fallbackCandidates.length; i++) {
            const candidate = fallbackCandidates[i];
            const candidateUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidate)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

            try {
                response = await fetch(candidateUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                    signal: AbortSignal.timeout(25000)
                });
            } catch (err) {
                console.error(`Error connecting to Gemini API (${candidate}):`, err.message);
                if (i < fallbackCandidates.length - 1) {
                    continue;
                }
                yield { error: 'Không thể kết nối tới Google Gemini API (quá thời gian chờ). Vui lòng thử lại hoặc đổi sang model Groq.' };
                return;
            }

            if (response.ok) {
                if (i > 0) {
                    console.warn(`[Gemini] Primary model "${modelName}" returned ${lastStatus}; auto-switched to "${candidate}".`);
                }
                break;
            }

            lastStatus = response.status;
            lastErrBody = await response.text().catch(() => '');
            console.error(`Gemini API HTTP error (${candidate}):`, lastStatus, lastErrBody.substring(0, 300));

            // Only retry/fallback on transient overload (503) or rate-limit (429)
            if (lastStatus === 503 || lastStatus === 429) {
                if (i < fallbackCandidates.length - 1) {
                    await new Promise((resolve) => setTimeout(resolve, 1000));
                    continue;
                }
            } else {
                break;
            }
        }

        if (!response || !response.ok) {
            if (lastStatus === 401 || lastStatus === 403) {
                yield { error: 'Google Gemini API Key không hợp lệ hoặc bị từ chối quyền truy cập.' };
            } else if (lastStatus === 400) {
                yield { error: 'Yêu cầu gửi tới Google Gemini không hợp lệ (400). Vui lòng kiểm tra kích thước tệp đính kèm hoặc thử lại.' };
            } else if (lastStatus === 429) {
                yield { error: 'Google Gemini API đã chạm giới hạn miễn phí (rate limit). Vui lòng đợi vài giây hoặc chọn model Groq / OpenRouter.' };
            } else if (lastStatus === 503) {
                yield { error: 'Các model miễn phí của Google Gemini hiện đang quá tải (503). Vui lòng thử lại sau vài giây hoặc chuyển sang Groq / OpenRouter.' };
            } else {
                yield { error: `Lỗi Google Gemini API (${lastStatus}). Vui lòng thử lại sau.` };
            }
            return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let parsedEvents = [];

        const parser = createParser({
            onEvent: (event) => {
                parsedEvents.push(event);
            }
        });

        try {
            while (true) {
                const { value, done } = await reader.read();
                if (done) break;

                parser.feed(decoder.decode(value, { stream: true }));

                for (const event of parsedEvents) {
                    if (!event.data || event.data === '[DONE]') continue;
                    try {
                        const parsed = JSON.parse(event.data);
                        const parts = parsed.candidates?.[0]?.content?.parts || [];
                        for (const part of parts) {
                            if (typeof part.text === 'string' && part.text.length > 0) {
                                yield { chunk: part.text };
                            }
                        }
                    } catch (parseErr) {
                        console.debug('Gemini SSE JSON parse skipped:', parseErr.message);
                    }
                }
                parsedEvents = [];
            }
        } catch (err) {
            console.error('Error reading Gemini stream:', err.message);
            yield { error: 'Kết nối tới Google Gemini bị gián đoạn giữa chừng.' };
        }
    },

    processAttachment: async (file, localBase64Data) => {
        // Gemini natively supports images and PDFs without needing OCR
        if (file.mimetype.startsWith('image/') || file.mimetype === 'application/pdf') {
            let base64 = localBase64Data;
            if (!base64) {
                const fileData = await fsp.readFile(file.path);
                base64 = fileData.toString('base64');
            }
            return {
                geminiInlineUpload: {
                    mimeType: file.mimetype,
                    data: base64,
                    name: file.originalname
                }
            };
        }

        const fileContent = await aiService.extractFileContent(file);
        const fileExtractedText = `\n--- Tài liệu: ${file.originalname} ---\n${fileContent}\n`;
        return { fileExtractedText };
    }
};

module.exports = geminiStrategy;
