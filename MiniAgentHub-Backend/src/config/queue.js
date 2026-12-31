const { Queue } = require('bullmq');
const Redis = require('ioredis');

const isRedisEnabled = process.env.USE_REDIS !== 'false';

let emailQueue;
let ragIndexQueue;
let queueConnection = null;

const createRedisConnection = (label = 'BullMQ') => {
    const conn = new Redis(process.env.REDIS_URL, {
        maxRetriesPerRequest: null,
        retryStrategy() {
            return 5000;
        }
    });

    let errorLogged = false;
    conn.on('error', (err) => {
        if (!errorLogged) {
            console.error(`${label} Redis Error:`, err.message, '- Retrying connection in background (every 5s)...');
            errorLogged = true;
        }
    });
    conn.on('connect', () => {
        errorLogged = false;
    });
    return conn;
};

if (isRedisEnabled) {
    queueConnection = createRedisConnection('BullMQ Queue');

    emailQueue = new Queue('emailQueue', {
        connection: queueConnection,
        defaultJobOptions: {
            attempts: 3,
            backoff: { type: 'exponential', delay: 5000 },
            removeOnComplete: true,
            removeOnFail: 100
        }
    });

    ragIndexQueue = new Queue('ragIndexQueue', {
        connection: queueConnection,
        defaultJobOptions: {
            attempts: 2,
            backoff: { type: 'exponential', delay: 3000 },
            removeOnComplete: true,
            removeOnFail: 50
        }
    });
} else {
    emailQueue = {
        add: async (name, data) => {
            const { processEmailJob } = require('../workers/emailWorker');
            setTimeout(async () => {
                try {
                    await processEmailJob({ name, data });
                } catch (error) {
                    console.error('[MockQueue] Email job failed:', error);
                }
            }, 0);
        }
    };

    ragIndexQueue = {
        add: async (name, data) => {
            const { processRagIndexJob } = require('../workers/ragIndexWorker');
            setTimeout(async () => {
                try {
                    await processRagIndexJob({ name, data });
                } catch (error) {
                    console.error('[MockQueue] RAG index job failed:', error);
                }
            }, 0);
        }
    };
}

module.exports = {
    emailQueue,
    ragIndexQueue,
    connection: queueConnection,
    createWorkerConnection: (label) => (isRedisEnabled ? createRedisConnection(label) : null)
};
