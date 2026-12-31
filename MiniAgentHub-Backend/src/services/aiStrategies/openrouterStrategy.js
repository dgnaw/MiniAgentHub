const OpenAI = require('openai');
const aiService = require('../aiService');

const OPENROUTER_FREE_MODELS = [
    {
        id: 'openrouter:deepseek/deepseek-r1-0528:free',
        name: 'DeepSeek R1 (Free)',
        desc: 'OpenRouter Free — Suy luận sâu, lập trình & phân tích phức tạp'
    },
    {
        id: 'openrouter:google/gemma-3-27b-it:free',
        name: 'Gemma 3 27B (Free)',
        desc: 'OpenRouter Free — Đa ngôn ngữ, tiếng Việt tự nhiên'
    },
    {
        id: 'openrouter:meta-llama/llama-3.3-70b-instruct:free',
        name: 'Llama 3.3 70B (Free)',
        desc: 'OpenRouter Free — Mô hình đa năng mạnh mẽ'
    },
    {
        id: 'openrouter:qwen/qwen3-235b-a22b:free',
        name: 'Qwen 3 235B (Free)',
        desc: 'OpenRouter Free — Mô hình lớn, hỗ trợ tiếng Việt xuất sắc'
    }
];

const getOpenRouterApiKey = (customKey, allowEnvFallback = true) => {
    const key = (customKey && customKey.trim()) || (allowEnvFallback ? process.env.OPENROUTER_API_KEY : '');
    return key && key.trim() !== '' ? key.trim() : null;
};

const toOpenRouterModelName = (modelId) => {
    if (!modelId) return 'google/gemma-3-27b-it:free';
    return modelId.startsWith('openrouter:') ? modelId.slice('openrouter:'.length) : modelId;
};

const openrouterStrategy = {
    getModels: () => OPENROUTER_FREE_MODELS,

    isAvailable: (customKey) => Boolean(getOpenRouterApiKey(customKey)),

    generateStream: async function* (params) {
        const {
            userId,
            currentSessionId,
            processedMessage,
            cleanBase64Images,
            model,
            customOpenRouterKey,
            allowEnvFallback = true,
            messagesOverride,
            t
        } = params;

        const apiKey = getOpenRouterApiKey(customOpenRouterKey, allowEnvFallback);
        if (!apiKey) {
            yield {
                error: t
                    ? t('ai.apiKeyInvalid')
                    : 'Chưa cấu hình OpenRouter API Key. Vui lòng thêm OPENROUTER_API_KEY trong cài đặt hoặc file .env.'
            };
            return;
        }

        try {
            const client = new OpenAI({
                apiKey,
                baseURL: 'https://openrouter.ai/api/v1',
                defaultHeaders: {
                    'HTTP-Referer': process.env.FRONTEND_URL || 'http://localhost:5173',
                    'X-Title': 'MiniAgentHub'
                }
            });

            const messagesForAI = messagesOverride || await aiService.buildMessagesForAI(
                userId,
                currentSessionId,
                processedMessage,
                cleanBase64Images
            );

            const stream = await client.chat.completions.create({
                model: toOpenRouterModelName(model),
                messages: messagesForAI,
                temperature: 0.7,
                max_tokens: 4096,
                stream: true
            });

            for await (const chunk of stream) {
                const content = chunk.choices?.[0]?.delta?.content || '';
                if (content) {
                    yield { chunk: content };
                }
            }
        } catch (err) {
            console.error('Error calling OpenRouter API:', err.message);
            if (err.status === 401 || err.status === 403) {
                yield { error: 'OpenRouter API Key không hợp lệ.' };
            } else if (err.status === 429) {
                yield { error: 'Model miễn phí trên OpenRouter đang bận hoặc chạm giới hạn. Vui lòng thử lại hoặc đổi model.' };
            } else {
                yield { error: `Lỗi OpenRouter: ${err.message || 'Không thể kết nối tới AI.'}` };
            }
        }
    },

    processAttachment: async (file) => {
        const fileContent = await aiService.extractFileContent(file);
        const fileExtractedText = `\n--- Tài liệu: ${file.originalname} ---\n${fileContent}\n`;
        return { fileExtractedText };
    }
};

module.exports = openrouterStrategy;
