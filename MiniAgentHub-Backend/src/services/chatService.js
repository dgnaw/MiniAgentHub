const { Op } = require('sequelize');
const ChatSession = require('../models/chatSession');
const ChatMessage = require('../models/chatMessage');
const AppError = require('../utils/AppError');
const { sequelize } = require('../config/database');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const streamManager = require('./streamManager');

const chatService = {
    prepareChatSessionAndMessage: async (userId, sessionId, cleanMessage, messageToSave, parsedEditIndex, customGroqKey, options = {}) => {
        const { chatType = 'personal', groupId = null, allowEnvFallback = true } = options;

        let generatedTitle = null;
        if (!sessionId) {
            generatedTitle = cleanMessage.substring(0, 30) + (cleanMessage.length > 30 ? "..." : "");
            if (customGroqKey?.trim() || allowEnvFallback) {
                try {
                    const aiService = require('./aiService');
                    const aiTitle = await aiService.generateTitle(cleanMessage, customGroqKey, allowEnvFallback);
                    if (aiTitle) generatedTitle = aiTitle;
                } catch (error) { 
                    console.error('Error generating title in chatService:', error.message);
                }
            }
        }

        const transaction = await sequelize.transaction();
        try {
            let currentSessionId = sessionId;
            let isNewSession = false;
            let userMessageRecord = null;

            if (!currentSessionId) {
                const newSession = await ChatSession.create({
                    user_id: userId,
                    chat_type: chatType === 'internal' ? 'internal' : 'personal',
                    group_id: chatType === 'internal' ? groupId : null,
                    title: generatedTitle
                }, { transaction });
                currentSessionId = newSession.id;
                isNewSession = true;
            } else {
                const session = await ChatSession.findOne({ where: { id: currentSessionId, user_id: userId }, transaction });
                if (!session) throw new AppError('chat.notFound', 'NOT_FOUND');

                const expectedChatType = chatType === 'internal' ? 'internal' : 'personal';
                if (session.chat_type !== expectedChatType) {
                    throw new AppError('auth.forbidden', 'FORBIDDEN');
                }
                if (expectedChatType === 'internal' && String(session.group_id || '') !== String(groupId || '')) {
                    throw new AppError('auth.forbidden', 'FORBIDDEN');
                }

                if (parsedEditIndex === undefined) {
                    const messageCount = await ChatMessage.count({ where: { session_id: currentSessionId }, transaction });
                    if (messageCount >= 100) {
                        throw new AppError('chat.limitExceeded', 'BAD_REQUEST');
                    }
                }
                session.changed('updated_at', true);
                session.setDataValue('updated_at', new Date());
                await session.save({ transaction });
            }

            if (parsedEditIndex !== undefined && !isNaN(parsedEditIndex) && currentSessionId && !isNewSession) {
                const pastMsgs = await ChatMessage.findAll({
                    where: { session_id: currentSessionId },
                    order: [['created_at', 'ASC']],
                    transaction
                });

                if (pastMsgs[parsedEditIndex] && pastMsgs[parsedEditIndex].role === 'user') {
                    const msgToEdit = pastMsgs[parsedEditIndex];
                    await ChatMessage.update({ content: messageToSave }, { where: { id: msgToEdit.id }, transaction });
                    userMessageRecord = await ChatMessage.findByPk(msgToEdit.id, { transaction });

                    const messagesToDelete = pastMsgs.slice(parsedEditIndex + 1).map(m => m.id);
                    if (messagesToDelete.length > 0) {
                        await ChatMessage.destroy({ where: { id: messagesToDelete }, transaction });
                    }
                } else {
                    userMessageRecord = await ChatMessage.create({ session_id: currentSessionId, role: 'user', content: messageToSave }, { transaction });
                }
            } else {
                userMessageRecord = await ChatMessage.create({ session_id: currentSessionId, role: 'user', content: messageToSave }, { transaction });
            }

            await transaction.commit();
            return { currentSessionId, isNewSession, userMessageRecord };
        } catch (error) {
            await transaction.rollback();
            throw error;
        }
    },

    saveAIMessage: async (sessionId, aiResponse) => {
        const msg = await ChatMessage.create({ session_id: sessionId, role: 'ai', content: aiResponse });

        return msg;
    },

    truncateLastAIMessage: async (sessionId, userId, content) => {
        const session = await ChatSession.findOne({ where: { id: sessionId, user_id: userId } });
        if (!session) throw new AppError('chat.notFound', 'NOT_FOUND');

        streamManager.markAsStopped(sessionId);

        const lastMessage = await ChatMessage.findOne({
            where: { session_id: sessionId },
            order: [['created_at', 'DESC']]
        });

        if (lastMessage && lastMessage.role === 'ai') {
            lastMessage.content = content;
            await lastMessage.save();
            return { message: 'chat.truncateSuccess' };
        }

        await ChatMessage.create({ session_id: sessionId, role: 'ai', content });
        return { message: 'chat.truncateSuccess' };
    },

    cleanupOnError: async (userMessageRecord, isNewSession, currentSessionId, parsedEditIndex) => {
        console.log(`[Cleanup] Skipping message/session deletion (Session: ${currentSessionId}). Keeping user message.`);
    },

    getSessions: async (userId, page = 1, limit = 20, filters = {}) => {
        const offset = (page - 1) * limit;
        const where = { user_id: userId, is_archived: false };
        if (filters.chatType) {
            where.chat_type = filters.chatType;
        }
        if (filters.groupId) {
            where.group_id = filters.groupId;
        }
        return await ChatSession.findAndCountAll({
            where,
            order: [['updated_at', 'DESC']],
            limit,
            offset
        });
    },

    getSessionMessages: async (sessionId, userId, page = 1, limit = 50) => {
        const session = await ChatSession.findOne({ where: { id: sessionId, user_id: userId }, attributes: ['id'] });
        if (!session) throw new AppError('chat.notFound', 'NOT_FOUND');

        const offset = (page - 1) * limit;

        const { rows, count } = await ChatMessage.findAndCountAll({
            where: { session_id: sessionId },
            order: [['created_at', 'DESC']],
            limit,
            offset
        });

        rows.reverse();

        const streamData = streamManager.getStream(sessionId);
        const isGenerating = !!(streamData && !streamData.isDone);

        return {
            data: rows,
            total: count,
            page: parseInt(page),
            limit: parseInt(limit),
            totalPages: Math.ceil(count / limit),
            isGenerating
        };
    },

    getAllUserSessionIds: async (userId) => {
        const sessions = await ChatSession.findAll({ where: { user_id: userId }, attributes: ['id'] });
        return sessions.map(s => s.id);
    },

    getGlobalContextMessages: async (sessionIds, limit = 10) => {
        return await ChatMessage.findAll({
            where: { session_id: sessionIds },
            order: [['created_at', 'DESC']],
            limit
        });
    },

    deleteAllSessions: async (userId) => {
        const sessions = await ChatSession.findAll({
            where: { user_id: userId },
            attributes: ['id']
        });
        const sessionIds = sessions.map(s => s.id);
        if (sessionIds.length > 0) {
            const messages = await ChatMessage.findAll({ where: { session_id: sessionIds } });
            await chatService.deleteImagesFromMessages(messages, sessionIds);
            const transaction = await sequelize.transaction();
            try {
                await ChatMessage.destroy({ where: { session_id: sessionIds }, transaction });
                await ChatSession.destroy({ where: { user_id: userId }, transaction });
                await transaction.commit();


            } catch (error) {
                await transaction.rollback();
                throw error;
            }
        }
        return { message: 'chat.deleteAllSuccess' };
    },

    deleteSession: async (sessionId, userId) => {
        const session = await ChatSession.findOne({ where: { id: sessionId, user_id: userId } });
        if (!session) throw new AppError('chat.notFound', 'NOT_FOUND');
        const messages = await ChatMessage.findAll({ where: { session_id: sessionId } });
        await chatService.deleteImagesFromMessages(messages, [sessionId]);
        const transaction = await sequelize.transaction();
        try {
            await ChatMessage.destroy({ where: { session_id: sessionId }, transaction });
            await ChatSession.destroy({ where: { id: sessionId }, transaction });
            await transaction.commit();

        } catch (error) {
            await transaction.rollback();
            throw error;
        }
        return { message: 'chat.deleteSuccess' };
    },

    renameSession: async (sessionId, userId, title) => {
        if (!title || !title.trim()) throw new AppError('chat.titleRequired', 'BAD_REQUEST');
        const session = await ChatSession.findOne({ where: { id: sessionId, user_id: userId } });
        if (!session) throw new AppError('chat.notFound', 'NOT_FOUND');
        await ChatSession.update({ title: title.trim() }, { where: { id: sessionId }, silent: true });
        return { message: 'chat.renameSuccess', title: title.trim() };
    },

    shareSession: async (sessionId, userId) => {
        const session = await ChatSession.findOne({ where: { id: sessionId, user_id: userId } });
        if (!session) throw new AppError('chat.notFound', 'NOT_FOUND');
        if (session.chat_type === 'internal') {
            throw new AppError('Không được phép chia sẻ công khai cuộc trò chuyện Chatbot nội bộ (RAG).', 'FORBIDDEN');
        }
        await ChatSession.update({ is_shared: true }, { where: { id: sessionId } });
        return { message: 'chat.shareSuccess', is_shared: true };
    },

    getPublicSession: async (sessionId) => {
        const session = await ChatSession.findByPk(sessionId);
        if (!session || !session.is_shared || session.chat_type === 'internal') {
            throw new AppError('chat.publicSessionNotFound', 'NOT_FOUND');
        }
        const messages = await ChatMessage.findAll({
            where: { session_id: sessionId },
            order: [['created_at', 'ASC']]
        });
        return { title: session.title, messages };
    },

    deleteImagesFromMessages: async (messages, excludingSessionIds = []) => {
        try {
            const regex = /\/api\/uploads\/([a-zA-Z0-9_.-]+)/g;
            const filenames = new Set();
            for (const msg of messages) {
                if (msg.content) {
                    let match;
                    while ((match = regex.exec(msg.content)) !== null) {
                        filenames.add(match[1]);
                    }
                }
            }
            for (const filename of filenames) {
                const whereClause = {
                    content: { [Op.like]: `%/api/uploads/${filename}%` }
                };
                if (excludingSessionIds.length > 0) {
                    whereClause.session_id = { [Op.notIn]: excludingSessionIds };
                }
                const stillReferenced = await ChatMessage.count({ where: whereClause });
                if (stillReferenced > 0) continue;

                const filepath = path.join(__dirname, '..', '..', 'uploads', filename);
                if (fs.existsSync(filepath)) {
                    await fsp.unlink(filepath).catch(() => { });
                }
            }
        } catch (err) {
            console.error("Error deleting images:", err);
        }
    }
};

module.exports = chatService;