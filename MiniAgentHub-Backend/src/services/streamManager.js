const EventEmitter = require('events');
const redisClient = require('../config/redis');

class StreamManager {
    constructor() {
        this.activeStreams = new Map();
    }

    addStream(sessionId, userId = null) {
        if (this.activeStreams.has(sessionId)) {
            this.removeStream(sessionId);
        }
        const emitter = new EventEmitter();
        emitter.on('error', () => {});
        const autoRemoveTimer = setTimeout(() => this.removeStream(sessionId), 10 * 60 * 1000);
        this.activeStreams.set(sessionId, {
            emitter,
            userId: userId ? String(userId) : null,
            fullText: '',
            isDone: false,
            isStopped: false,
            error: null,
            newSessionId: null,
            autoRemoveTimer,
            postDisconnectTimer: null
        });

        if (redisClient.set) {
            redisClient.set(`stream:${sessionId}`, '', 'EX', 10 * 60).catch(() => {});
        }
    }

    scheduleRemove(sessionId, delayMs = 3 * 60 * 1000) {
        const streamData = this.getStream(sessionId);
        if (!streamData) return;
        if (streamData.postDisconnectTimer) {
            clearTimeout(streamData.postDisconnectTimer);
        }
        streamData.postDisconnectTimer = setTimeout(() => {
            this.removeStream(sessionId);
        }, delayMs);
    }

    getStream(sessionId) {
        return this.activeStreams.get(sessionId);
    }

    setNewSessionId(sessionId, newSessionId) {
        const streamData = this.getStream(sessionId);
        if (streamData) {
            streamData.newSessionId = newSessionId;
        }
    }

    emitChunk(sessionId, chunk) {
        const streamData = this.getStream(sessionId);
        if (streamData && !streamData.isDone) {
            streamData.fullText += chunk; // Luôn lưu in-memory làm fallback
            if (redisClient.append) {
                redisClient.append(`stream:${sessionId}`, chunk).catch(() => {});
            }
            streamData.emitter.emit('chunk', chunk);
        }
    }

    emitFlowiseUnavailable(sessionId) {
        const streamData = this.getStream(sessionId);
        if (streamData && !streamData.isDone) {
            streamData.emitter.emit('flowiseUnavailable');
        }
    }

    emitError(sessionId, errorMsg) {
        const streamData = this.getStream(sessionId);
        if (streamData && !streamData.isDone) {
            streamData.error = errorMsg;
            streamData.isDone = true;
            streamData.emitter.emit('error', errorMsg);
        }
    }

    emitDone(sessionId) {
        const streamData = this.getStream(sessionId);
        if (streamData && !streamData.isDone) {
            streamData.isDone = true;
            streamData.emitter.emit('done');
        }
    }

    removeStream(sessionId) {
        const streamData = this.getStream(sessionId);
        if (streamData) {
            if (streamData.autoRemoveTimer) clearTimeout(streamData.autoRemoveTimer);
            if (streamData.postDisconnectTimer) clearTimeout(streamData.postDisconnectTimer);
            streamData.emitter.removeAllListeners();
            this.activeStreams.delete(sessionId);
            if (redisClient.del) {
                redisClient.del(`stream:${sessionId}`).catch(() => {});
            }
        }
    }

    markAsStopped(sessionId) {
        const streamData = this.getStream(sessionId);
        if (streamData) {
            streamData.isStopped = true;
        }
    }
    
    async getFullText(sessionId) {
        const inMemory = this.activeStreams.get(sessionId)?.fullText || '';
        if (redisClient.get) {
            try {
                const text = await redisClient.get(`stream:${sessionId}`);
                return text || inMemory;
            } catch (err) {
                return inMemory;
            }
        }
        return inMemory;
    }
}

module.exports = new StreamManager();
