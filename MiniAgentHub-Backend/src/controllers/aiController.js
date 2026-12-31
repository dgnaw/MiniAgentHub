const aiService = require('../services/aiService');
const chatService = require('../services/chatService');
const userService = require('../services/userService');
const aiFactory = require('../services/aiStrategies/aiFactory');
const { UserGroup, Role, User, ChatSession } = require('../models');
const catchAsync = require('../utils/catchAsync');
const streamManager = require('../services/streamManager');
const { redactSecrets } = require('../utils/aiGuardrails');

const cleanBase64Images = (text) => {
    if (!text) return text;
    return text.replace(/!\[(.*?)\]\(data:image\/[^;]+;base64,[^\)]+\)/g, '[Hình ảnh đính kèm: $1]');
};

const sendSSE = (res, type, data) => {
    if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type, data })}\n\n`);
    }
};

const aiController = {
    chat: async (req, res, next) => {
        let aiProcessData = {};
        let aiResponse = "";
        let clientDisconnected = false;
        const parsedEditIndex = req.body.editIndex !== undefined ? parseInt(req.body.editIndex, 10) : undefined;

        res.on('close', () => {
            if (!res.writableEnded) {
                clientDisconnected = true;
            }
        });

        try {
            const { message, sessionId, model, isPing, chatType = 'personal', groupId = null } = req.body;
            const files = req.files || [];

            const userId = req.user.id;
            const userKeys = await userService.getUserApiKeys(userId);
            const customGroqKey = userKeys.groq_api_key;
            const customGeminiKey = userKeys.gemini_api_key;
            const customOpenRouterKey = userKeys.openrouter_api_key;

            const isAdmin = req.user?.role_name === 'Admin';
            const allowEnvFallback = isAdmin || chatType === 'internal';

            if (isPing) {
                const groqReady = !!(customGroqKey?.trim() || (allowEnvFallback && process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim() !== ''));
                const geminiReady = !!(customGeminiKey?.trim() || (allowEnvFallback && process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== ''));
                const openrouterReady = !!(customOpenRouterKey?.trim() || (allowEnvFallback && process.env.OPENROUTER_API_KEY && process.env.OPENROUTER_API_KEY.trim() !== ''));
                return res.status(200).json({
                    ready: groqReady || geminiReady || openrouterReady,
                    groqReady,
                    geminiReady,
                    openrouterReady
                });
            }

            const userPerms = req.userPermissions || [];

            if (chatType === 'internal') {
                if (!userPerms.includes('INTERNAL_CHAT')) {
                    return res.status(403).json({ message: 'Bạn không có quyền sử dụng Chatbot nội bộ.' });
                }
                if (!groupId) {
                    return res.status(400).json({ message: 'Vui lòng chọn nhóm chat nội bộ.' });
                }
                const userRecord = await User.findByPk(userId, { include: [{ model: Role, attributes: ['name'] }] });
                const isAdmin = userRecord?.Role?.name === 'Admin';
                if (!isAdmin) {
                    const membership = await UserGroup.findOne({ where: { user_id: userId, group_id: groupId } });
                    if (!membership) {
                        return res.status(403).json({ message: 'Bạn không thuộc nhóm chat nội bộ này.' });
                    }
                }
            } else {
                if (!userPerms.includes('PERSONAL_CHAT') && !userPerms.includes('CHAT')) {
                    return res.status(403).json({ message: 'Bạn không có quyền sử dụng Chatbot cá nhân.' });
                }
            }

            if (!message && files.length === 0) {
                return res.status(400).json({ message: req.t('ai.emptyMessage') });
            }

            if (message && message.length > 5000) {
                return res.status(400).json({ message: req.t('ai.messageTooLong') });
            }

            const cleanMessage = cleanBase64Images(message) || '';

            if (files && files.length > 0) {
                files.forEach(file => {
                    file.originalname = Buffer.from(file.originalname, 'latin1').toString('utf8');
                });
            }

            const [fileData] = await Promise.all([
                aiService.processChatAttachment(files, message, cleanMessage, model)
            ]);

            aiProcessData = await chatService.prepareChatSessionAndMessage(
                userId,
                sessionId,
                cleanMessage,
                fileData.messageToSave,
                parsedEditIndex,
                customGroqKey,
                { chatType, groupId, allowEnvFallback }
            );
            const { currentSessionId, userMessageRecord } = aiProcessData;

            res.setHeader('Content-Type', 'text/event-stream');
            res.setHeader('Cache-Control', 'no-cache, no-transform');
            res.setHeader('Connection', 'keep-alive');
            res.setHeader('X-Accel-Buffering', 'no');
            if (typeof res.flushHeaders === 'function') {
                res.flushHeaders();
            }

            sendSSE(res, 'session', { 
                sessionId: currentSessionId,
                userMessageContent: userMessageRecord?.content 
            });

            aiResponse = "";
            
            streamManager.addStream(currentSessionId, userId);
            if (sessionId !== currentSessionId) {
                streamManager.setNewSessionId(currentSessionId, currentSessionId);
            }

            const strategyParams = {
                model,
                chatType,
                groupId,
                userId,
                currentSessionId,
                processedMessage: fileData.processedMessage,
                rawQuestion: cleanMessage,
                geminiInlineUploads: fileData.geminiInlineUploads,
                customGroqKey,
                customGeminiKey,
                customOpenRouterKey,
                allowEnvFallback,
                cleanBase64Images,
                t: req.t
            };

            const chatStrategy = aiFactory.getChatStrategy(model, { chatType, groupId });
            const stream = chatStrategy.generateStream(strategyParams);

            let wasStopped = false;
            for await (const event of stream) {
                if (streamManager.getStream(currentSessionId)?.isStopped) {
                    console.log('Stream emergency stopped by user!');
                    wasStopped = true;
                    break;
                }
                
                if (event.error) {
                    streamManager.emitError(currentSessionId, event.error);
                    if (!clientDisconnected) {
                        sendSSE(res, 'error', { message: event.error });
                    }
                    aiResponse += `\n\n*(Lỗi: ${event.error.trim()})*`;
                    break;
                }

                if (event.sources && !clientDisconnected) {
                    sendSSE(res, 'sources', { sources: event.sources });
                }
                
                if (event.chunk) {
                    const safeChunk = redactSecrets(event.chunk);
                    aiResponse += safeChunk;
                    streamManager.emitChunk(currentSessionId, safeChunk);
                    if (!clientDisconnected) {
                        sendSSE(res, 'chunk', { content: safeChunk });
                    }
                }
            }


            if (wasStopped) {
                streamManager.emitDone(currentSessionId);
                streamManager.removeStream(currentSessionId);
                if (!clientDisconnected && !res.writableEnded) {
                    res.write(`data: [DONE]\n\n`);
                    res.end();
                }
                return;
            }

            if (clientDisconnected || req.socket?.destroyed) {
                console.log('Client disconnected, AI background task completed. Saving response...');
                if (aiResponse) {
                    await chatService.saveAIMessage(currentSessionId, aiResponse);
                }
                streamManager.emitDone(currentSessionId);
                streamManager.scheduleRemove(currentSessionId, 3 * 60 * 1000);
                return;
            }

            streamManager.emitDone(currentSessionId);


            await chatService.saveAIMessage(currentSessionId, aiResponse);
            streamManager.removeStream(currentSessionId);

            res.write(`data: [DONE]\n\n`);
            res.end();
        } catch (error) {
            console.error('Error in aiController.chat:', error);

            if (clientDisconnected || req.destroyed || req.socket?.destroyed) {
                console.log('Error occurred when request cancelled by client. Saving current AI response...');
                try {
                    const sessionIdToSave = aiProcessData.currentSessionId;
                    if (sessionIdToSave) {
                        const isStopped = Boolean(streamManager.getStream(sessionIdToSave)?.isStopped);
                        if (aiResponse && !isStopped) {
                            await chatService.saveAIMessage(sessionIdToSave, aiResponse);
                        }
                        streamManager.emitError(sessionIdToSave, 'Stream cancelled');
                        streamManager.removeStream(sessionIdToSave);
                    }
                } catch (saveErr) {
                    console.error('Error saving AI response when cancelled:', saveErr);
                }
                return;
            }

            await chatService.cleanupOnError(aiProcessData.userMessageRecord, aiProcessData.isNewSession, aiProcessData.currentSessionId, parsedEditIndex);

            let errorMessage = '\n\nĐã xảy ra lỗi trong quá trình xử lý.';
            if (error.status === 401 || (error.message && error.message.includes('Invalid API Key'))) {
                errorMessage = '\n\n' + req.t('ai.apiKeyInvalid');
            } else if (error.status === 400 || error.status === 500) {
                errorMessage = `\n\n${req.t('server.internalError')}: ${error.message}`;
            }

            if (aiProcessData && aiProcessData.currentSessionId) {
                streamManager.emitError(aiProcessData.currentSessionId, errorMessage);
                streamManager.removeStream(aiProcessData.currentSessionId);
                
                try {
                    await chatService.saveAIMessage(aiProcessData.currentSessionId, `*(Lỗi: ${errorMessage.trim()})*`);
                } catch(e) {}
            }

            if (!res.headersSent) {
                return next(error);
            } else {
                sendSSE(res, 'error', { message: errorMessage });
                res.write(`data: [DONE]\n\n`);
                res.end();
            }
        }
    },

    reconnectStream: async (req, res, next) => {
        const { sessionId } = req.params;
        const streamData = streamManager.getStream(sessionId);
        
        if (!streamData) {
            return res.status(404).json({ message: 'Stream not found or already completed' });
        }

        if (streamData.userId && String(streamData.userId) !== String(req.user.id)) {
            return res.status(403).json({ message: req.t('auth.forbidden') });
        }

        const ownedSession = await ChatSession.findOne({
            where: { id: sessionId, user_id: req.user.id },
            attributes: ['id']
        });
        if (!ownedSession) {
            return res.status(403).json({ message: req.t('auth.forbidden') });
        }

        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        if (typeof res.flushHeaders === 'function') {
            res.flushHeaders();
        }

        sendSSE(res, 'session', { sessionId: streamData.newSessionId || sessionId });

        const fullText = await streamManager.getFullText(sessionId);
        if (fullText) {
            sendSSE(res, 'catchup', { content: fullText });
        }

        if (streamData.isDone) {
            if (streamData.error) {
                sendSSE(res, 'error', { message: streamData.error});
            }
             res.write(`data: [DONE]\n\n`);
        return res.end();
        }
        const onChunk = (chunk) => sendSSE(res, 'chunk', { content: chunk });
        const onError = (err) => sendSSE(res, 'error', { message: err });
        const onFlowiseUnavailable = () => sendSSE(res, 'warning', { code: 'FLOWISE_UNAVAILABLE' });
        const onDone = () => {
            res.write(`data: [DONE]\n\n`);
            res.end();
            cleanup();
        };

        streamData.emitter.on('chunk', onChunk);
        streamData.emitter.on('error', onError);
        streamData.emitter.on('flowiseUnavailable', onFlowiseUnavailable);
        streamData.emitter.on('done', onDone);

        const cleanup = () => {
            streamData.emitter.off('chunk', onChunk);
            streamData.emitter.off('error', onError);
            streamData.emitter.off('flowiseUnavailable', onFlowiseUnavailable);
            streamData.emitter.off('done', onDone);
        };

        res.on('close', cleanup);
    },

    getModels: catchAsync(async (req, res, next) => {
        const userId = req.user.id;
        const isAdmin = req.user?.role_name === 'Admin';
        const chatType = req.query.chatType || 'personal';
        const allowEnvFallback = isAdmin || chatType === 'internal';

        const userKeys = await userService.getUserApiKeys(userId);
        const customGroqKey = userKeys.groq_api_key;
        const customGeminiKey = userKeys.gemini_api_key;
        const customOpenRouterKey = userKeys.openrouter_api_key;

        const groqReady = !!(customGroqKey?.trim() || (allowEnvFallback && process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim() !== ''));
        const geminiReady = !!(customGeminiKey?.trim() || (allowEnvFallback && process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== ''));
        const openrouterReady = !!(customOpenRouterKey?.trim() || (allowEnvFallback && process.env.OPENROUTER_API_KEY && process.env.OPENROUTER_API_KEY.trim() !== ''));

        let groqModels = [];
        if (groqReady) {
            try {
                groqModels = await aiService.getAvailableModels(customGroqKey, allowEnvFallback);
            } catch (err) {
                console.warn('Could not fetch Groq models (using fallback on client):', err.message);
            }
        }
        return res.status(200).json({
            groq: groqReady ? groqModels : [],
            gemini: geminiReady ? aiFactory.geminiStrategy.getModels() : [],
            openrouter: openrouterReady ? aiFactory.openrouterStrategy.getModels() : []
        });
    })
};

module.exports = aiController;
