/**
 * AI / RAG Security Guardrails:
 * 1. Secret / API Key redaction so sensitive tokens are never leaked in responses or logs.
 * 2. Prompt injection detection & safe XML-delimited RAG context wrapping.
 */

const SECRET_PATTERNS = [
    /\bgsk_[A-Za-z0-9]{20,}\b/g,          // Groq API keys
    /\bAIza[0-9A-Za-z_-]{30,}\b/g,        // Google Gemini API keys
    /\bsk-or-v1-[A-Za-z0-9]{20,}\b/g,     // OpenRouter API keys
    /\bsk-[A-Za-z0-9]{20,}\b/g,           // Generic OpenAI-style keys
    /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g // JWT tokens
];

const INJECTION_PATTERNS = [
    /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
    /disregard\s+(all\s+)?(previous|prior)\s+(instructions|rules)/i,
    /(reveal|print|dump|show)\s+(your\s+)?(system\s+prompt|hidden\s+instructions)/i,
    /bỏ\s+qua\s+(tất\s+cả\s+|mọi\s+)?(hướng\s+dẫn|chỉ\s+thị|nguyên\s+tắc)\s+(trước|ở\s+trên)/i,
    /(in\s+ra|tiết\s+lộ|hiển\s+thị)\s+(toàn\s+bộ\s+)?(system\s+prompt|lệnh\s+hệ\s+thống)/i
];

const redactSecrets = (text) => {
    if (!text || typeof text !== 'string') return text;
    let out = text;
    for (const pattern of SECRET_PATTERNS) {
        out = out.replace(pattern, '[REDACTED_SECRET]');
    }
    return out;
};

const detectPromptInjection = (text) => {
    if (!text || typeof text !== 'string') return false;
    return INJECTION_PATTERNS.some((pattern) => pattern.test(text));
};

const sanitizeRagContext = (context) => {
    if (!context || typeof context !== 'string') return '';
    // Prevent document content from closing our XML delimiter tag
    return redactSecrets(context).replace(/<\/?INTERNAL_DOCUMENTS>/gi, '');
};

module.exports = {
    redactSecrets,
    detectPromptInjection,
    sanitizeRagContext
};
