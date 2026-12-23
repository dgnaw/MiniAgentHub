const groqStrategy = require('./groqStrategy');
const geminiStrategy = require('./geminiStrategy');
const openrouterStrategy = require('./openrouterStrategy');

const getChatStrategy = (modelName, options = {}) => {
    if (options.chatType === 'internal' && options.groupId) {
        // Lazy require to avoid circular dependency with ragStrategy -> aiFactory
        return require('./ragStrategy');
    }
    if (typeof modelName === 'string' && modelName.startsWith('gemini:')) {
        return geminiStrategy;
    }
    if (typeof modelName === 'string' && modelName.startsWith('openrouter:')) {
        return openrouterStrategy;
    }
    return groqStrategy;
};

const getBaseLlmStrategy = (modelName) => {
    if (typeof modelName === 'string' && modelName.startsWith('gemini:')) {
        return geminiStrategy;
    }
    if (typeof modelName === 'string' && modelName.startsWith('openrouter:')) {
        return openrouterStrategy;
    }
    return groqStrategy;
};

module.exports = {
    getChatStrategy,
    getBaseLlmStrategy,
    geminiStrategy,
    openrouterStrategy,
    groqStrategy
};
