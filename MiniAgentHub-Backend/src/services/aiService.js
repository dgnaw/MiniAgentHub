const Groq = require('groq-sdk');
const fs = require('fs');
const fsp = fs.promises;
const pdfParse = require('pdf-parse-new');
const Tesseract = require('tesseract.js');
const AppError = require('../utils/AppError');
const aiPrompts = require('../utils/aiPrompts');
const chatService = require('./chatService');

const crypto = require('crypto');
const cacheHelper = require('../utils/cacheHelper');

let tesseractWorkerPromise = null;
let ocrQueue = Promise.resolve();

const getTesseractWorker = () => {
    if (!tesseractWorkerPromise) {
        tesseractWorkerPromise = (async () => {
            console.log("Initializing Tesseract OCR Worker (vie+eng)...");
            const worker = await Tesseract.createWorker('vie+eng');
            console.log("Tesseract OCR Worker is ready.");
            return worker;
        })().catch((err) => {
            tesseractWorkerPromise = null;
            throw err;
        });
    }
    return tesseractWorkerPromise;
};

const runSerializedOcr = (filePath) => {
    const task = ocrQueue.then(async () => {
        const worker = await getTesseractWorker();
        return worker.recognize(filePath);
    });
    ocrQueue = task.catch(() => {});
    return task;
};

const getGroqClient = (customKey, allowEnvFallback = true) => {
    const key = (customKey && customKey.trim()) || (allowEnvFallback ? process.env.GROQ_API_KEY : '');
    if (!key || key.trim() === '') {
        throw new AppError('ai.apiKeyInvalid', 'BAD_REQUEST');
    }
    return new Groq({
        apiKey: key.trim()
    });
};

const aiService = {
    extractFileContent: async (file) => {
        let fileContent = '';
        const filePath = file.path;

        try {
            if (file.mimetype === 'application/pdf') {
                const dataBuffer = await fsp.readFile(filePath);

                try {
                    const pdfData = await pdfParse(dataBuffer);
                    fileContent = pdfData.text;
                } catch (pdfErr) {
                    console.error("Error parsing PDF:", pdfErr);
                    fileContent = aiPrompts.FILE_READ_ERRORS.PDF_PARSE_ERROR;
                }
            } else if (file.mimetype.startsWith('image/')) {
                try {
                    const result = await runSerializedOcr(filePath);
                    fileContent = result.data.text;
                    if (!fileContent.trim()) {
                        fileContent = aiPrompts.FILE_READ_ERRORS.OCR_NO_TEXT;
                    }
                } catch (ocrErr) {
                    console.error("Error recognizing image (OCR):", ocrErr);
                    fileContent = aiPrompts.FILE_READ_ERRORS.OCR_FORMAT_ERROR;
                }
            } else if (file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || file.mimetype === 'application/msword' || /\.docx?$/i.test(file.originalname)) {
                try {
                    const mammoth = require('mammoth');
                    const result = await mammoth.extractRawText({ path: filePath });
                    fileContent = result.value;
                    if (!fileContent || !fileContent.trim()) {
                        fileContent = "[File Word rỗng hoặc không thể trích xuất văn bản]";
                    }
                } catch (docErr) {
                    console.error("Error parsing Word document:", docErr);
                    fileContent = aiPrompts.FILE_READ_ERRORS.GENERAL_ERROR || "[Lỗi khi đọc file Word]";
                }
            } else if (file.mimetype.includes('excel') || file.mimetype.includes('spreadsheet') || /\.(xlsx|xls)$/i.test(file.originalname)) {
                try {
                    const XLSX = require('xlsx');
                    const workbook = XLSX.readFile(filePath);
                    let excelText = '';
                    workbook.SheetNames.forEach(sheetName => {
                        const worksheet = workbook.Sheets[sheetName];
                        const csv = XLSX.utils.sheet_to_csv(worksheet);
                        if (csv && csv.trim()) {
                            excelText += `\n--- Sheet: ${sheetName} ---\n${csv}\n`;
                        }
                    });
                    fileContent = excelText.trim() || "[File Excel rỗng]";
                } catch (xlsxErr) {
                    console.error("Error parsing Excel document:", xlsxErr);
                    fileContent = aiPrompts.FILE_READ_ERRORS.GENERAL_ERROR || "[Lỗi khi đọc file Excel]";
                }
            } else if (
                file.mimetype.includes('text') ||
                file.mimetype.includes('csv') ||
                file.mimetype === 'application/json' ||
                file.mimetype === 'application/xml' ||
                /\.(csv|txt|json|md|xml|html|htm|js|jsx|ts|tsx|py|java|c|cpp|cs|h|hpp|css|scss|sql|sh|bat|yaml|yml|env|ini|conf|toml|log|php|rb|go|rs|kt|swift|vue|svelte)$/i.test(file.originalname)
            ) {
                const rawContent = await fsp.readFile(filePath, 'utf8');
                fileContent = rawContent.length > 10000000 ? rawContent.substring(0, 10000000) + '\n\n[Nội dung đã bị cắt bớt do quá dài...]' : rawContent;
            } else {
                fileContent = aiPrompts.FILE_READ_ERRORS.UNSUPPORTED_FORMAT(file.originalname);
            }
        } catch (err) {
            console.error("Error extracting file content:", err);
            fileContent = aiPrompts.FILE_READ_ERRORS.GENERAL_ERROR;
        }

        return fileContent;
    },

    chatWithAIStream: async (messagesHistory, modelId, customKey, allowEnvFallback = true) => {
        try {
            const localClient = getGroqClient(customKey, allowEnvFallback);
            const stream = await localClient.chat.completions.create({
                messages: messagesHistory,
                model: modelId || 'llama-3.1-8b-instant',
                temperature: 1,
                max_tokens: 4096,
                top_p: 1,
                stream: true,
            });
            return stream;
        } catch (error) {
            console.error("Error calling Groq API (Stream):", error);
            throw error;
        }
    },

    generateTitle: async (message, customKey, allowEnvFallback = true) => {
        try {
            const localClient = getGroqClient(customKey, allowEnvFallback);
            const response = await localClient.chat.completions.create({
                messages: [
                    { role: 'system', content: aiPrompts.SYSTEM_PROMPTS.GENERATE_TITLE },
                    { role: 'user', content: message }
                ],
                model: 'llama-3.1-8b-instant',
                max_tokens: 40,
                temperature: 0.3
            });

            let title = response.choices[0]?.message?.content?.replace(/["'*]/g, '').trim() || "";
            title = title.replace(/^(Tiêu đề:\s*|Title:\s*)/i, '').trim();
            return title;
        } catch (error) {
            console.error("Error generating title with Groq SDK:", error.message);
            return null;
        }
    },


    buildMessagesForAI: async (userId, currentSessionId, processedMessage, cleanBase64ImagesFn) => {
        const pastMessagesResponse = await chatService.getSessionMessages(currentSessionId, userId, 1, 10);
        const pastMessages = pastMessagesResponse.data || [];

        const systemContent = aiPrompts.SYSTEM_PROMPTS.BASE_SYSTEM_PROMPT;

        let totalLength = systemContent.length;
        const maxTotalLength = 12000; 
        const formattedMessages = [];

        for (let i = pastMessages.length - 1; i >= 0; i--) {
            const m = pastMessages[i];
            let content = cleanBase64ImagesFn(m.content);
            
            const isVeryLastMessage = (i === pastMessages.length - 1);

            if (!isVeryLastMessage && content.length > 2000) {
                content = content.substring(0, 2000) + '\n...[Nội dung quá dài đã được rút gọn]';
            }

            if (!isVeryLastMessage && totalLength + content.length > maxTotalLength) {
                break;
            }

            totalLength += content.length;
            formattedMessages.unshift({
                role: m.role === 'ai' ? 'assistant' : 'user',
                content: content
            });
        }

        const messageForAI = [
            { role: 'system', content: systemContent },
            ...formattedMessages
        ];

        if (messageForAI.length > 0 && messageForAI[messageForAI.length - 1].role === 'user') {
            messageForAI[messageForAI.length - 1].content = processedMessage;
        }

        return messageForAI;
    },

    processChatAttachment: async (files, message, cleanMessage, model) => {
        let processedMessage = cleanMessage || '';
        let messageToSave = message || '';
        let geminiInlineUploads = [];

        let allExtractedTexts = '';
        const pathsToCleanupOnError = new Set((files || []).map((f) => f.path).filter(Boolean));
        try {
            if (files && files.length > 0) {
                const processFilterPromises = files.map(async (file) => {
                    let localBase64Data = null;
                    let fileExtractedText = '';
                    let geminiInlineUpload = null;
                    let replacement = null;

                    const safeName = file.originalname.replace(/[\\]/g, '_');
                    const originalTempPath = file.path;
                    const fileData = await fsp.readFile(originalTempPath);
                    const ext = require('path').extname(file.originalname) || '';
                    const hash = crypto.createHash('md5').update(fileData).digest('hex');
                    const newFilename = `${hash}${ext}`;
                    const newPath = require('path').join(require('path').dirname(originalTempPath), newFilename);

                    if (fs.existsSync(newPath)) {
                        await fsp.unlink(originalTempPath).catch(() => {});
                        pathsToCleanupOnError.delete(originalTempPath);
                        file.path = newPath;
                    } else {
                        await fsp.rename(originalTempPath, newPath);
                        pathsToCleanupOnError.delete(originalTempPath);
                        pathsToCleanupOnError.add(newPath);
                        file.path = newPath;
                    }

                    const publicUrl = `/api/uploads/${newFilename}`;

                    if (file.mimetype.startsWith('image/')) {
                        localBase64Data = fileData.toString('base64');
                        replacement = {
                            from: `[🖼️ Hình ảnh đính kèm: ${safeName}]`,
                            to: `![${safeName}](${publicUrl})`
                        };
                    } else {
                        replacement = {
                            from: `[📎 File đính kèm: ${safeName}]`,
                            to: `[📎 File đính kèm: ${file.originalname}](${publicUrl})`
                        };
                    }

                    const aiFactory = require('./aiStrategies/aiFactory');
                    const strategy = aiFactory.getBaseLlmStrategy(model);
                    
                    if (strategy && strategy.processAttachment) {
                        const attachmentResult = await strategy.processAttachment(file, localBase64Data);
                        if (attachmentResult.geminiInlineUpload) {
                            geminiInlineUpload = attachmentResult.geminiInlineUpload;
                        }
                        if (attachmentResult.fileExtractedText) {
                            fileExtractedText = attachmentResult.fileExtractedText;
                            
                            if (!file.mimetype.startsWith('image/')) {
                                const extractedPath = `${newPath}.extracted.txt`;
                                if (!fs.existsSync(extractedPath)) {
                                    await fsp.writeFile(extractedPath, fileExtractedText);
                                }
                            }
                        }
                    }

                    return { replacement, geminiInlineUpload, fileExtractedText, mime: file.mimetype };
                });

                const results = await Promise.all(processFilterPromises);

                for (const res of results) {
                    if (res.replacement) {
                        messageToSave = messageToSave.replace(res.replacement.from, res.replacement.to);
                    }
                    if (res.geminiInlineUpload) {
                        geminiInlineUploads.push(res.geminiInlineUpload);
                    }
                    if (res.fileExtractedText) {
                        allExtractedTexts += res.fileExtractedText;
                    }
                }

                if (allExtractedTexts.trim() !== '') {
                    let truncatedText = allExtractedTexts;
                    const MAX_ATTACHMENT_CHARS = 12000;
                    if (truncatedText.length > MAX_ATTACHMENT_CHARS) {
                        truncatedText = truncatedText.substring(0, MAX_ATTACHMENT_CHARS) + '\n\n[Nội dung tài liệu đính kèm đã được cắt bớt để đảm bảo không vượt quá giới hạn Token per Minute của AI...]';
                    }
                    processedMessage = aiPrompts.ATTACHMENT_PROMPTS.OCR_CONTEXT(truncatedText, processedMessage);
                }
            }
        } catch (err) {
            console.error("Error processing attachment:", err);
            for (const cleanupPath of pathsToCleanupOnError) {
                if (cleanupPath && fs.existsSync(cleanupPath)) {
                    await fsp.unlink(cleanupPath).catch(() => { });
                }
            }
            if (err instanceof AppError) throw err;
            throw new AppError('ai.fileReadError', 'INTERNAL_ERROR');
        }

        return { processedMessage, messageToSave, geminiInlineUploads };
    },

    getAvailableModels: async (customKey, allowEnvFallback = true) => {
        try {
            const cacheKey = customKey 
                ? `groq:models:${crypto.createHash('md5').update(customKey).digest('hex')}`
                : 'groq:models:default';
                
            const cachedModels = await cacheHelper.get(cacheKey);
            if (cachedModels) {
                return JSON.parse(cachedModels);
            }

            const localClient = getGroqClient(customKey, allowEnvFallback);
            const list = await localClient.models.list();
            if (!list || !list.data) return [];

            const formatModelName = (id) => {
                return id
                    .split('-')
                    .map(word => {
                        if (/^\d+[bB]$/.test(word) || word === '8x7b' || word === '32k' || word === '8k' || word === '8192') {
                            return word.toUpperCase();
                        }
                        if (word === 'it') return 'IT';
                        return word.charAt(0).toUpperCase() + word.slice(1);
                    })
                    .join(' ');
            };

            const result = list.data
                .filter(model => {
                    const idLower = model.id.toLowerCase();
                    return !idLower.includes('whisper') &&
                        !idLower.includes('guard') &&
                        !idLower.includes('embed') &&
                        !idLower.includes('moderation');
                })
                .map(model => {
                    return {
                        id: model.id,
                        name: formatModelName(model.id),
                        desc: `Cung cấp bởi ${model.owned_by || 'Groq'}`
                    };
                });
                
            await cacheHelper.setex(cacheKey, 86400, JSON.stringify(result)); // Cache 24 hours
            return result;
        } catch (error) {
            console.error("Error fetching model list from Groq API:", error.message);
            throw error;
        }
    }
};

module.exports = aiService;
