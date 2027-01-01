process.on('uncaughtException', err => {
    console.error('UNCAUGHT EXCEPTION! Shutting down...');
    console.error(err.name, err.message);
    process.exit(1);
});

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
require('dotenv').config();

const { sequelize, connectDB } = require('./config/database');
require('./config/redis');
require('./models'); 

const authRoutes = require('./routes/authRoutes');
const auditRoutes = require('./routes/auditRoutes');
const documentStoreRoutes = require('./routes/documentStoreRoutes');
const documentRoutes = require('./routes/documentRoutes');
const groupRoutes = require('./routes/groupRoutes');
const userRoutes = require('./routes/userRoutes');
const aiRoutes = require('./routes/aiRoutes');
const chatRoutes = require('./routes/chatRoutes');
const path = require('path');
const { i18next, middleware } = require('./config/i18n');
const { authenticateToken } = require('./middleware/authMiddleware');
const errorHandler = require('./middleware/errorHandler');
const AppError = require('./utils/AppError');
    
const app = express();
app.disable('x-powered-by');
app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' }
}));
app.use(cors({
    origin: function (origin, callback) {
        const allowedOrigin = process.env.FRONTEND_URL;
        if (!origin || origin === allowedOrigin) {
            callback(null, true);
        } else {
            console.error(`[CORS Error] Blocked request from unauthorized origin: ${origin}`);
            callback(new AppError('Not allowed by CORS', 'FORBIDDEN'));
        }
    },
    credentials: true
}));
app.use(cookieParser());

app.use(express.json({ limit: '1mb' }));
app.use(middleware.handle(i18next));

// Áp dụng middleware kiểm tra token toàn cục
app.use(authenticateToken);

// Block direct static access to private internal RAG document folders
app.use('/api/uploads', (req, res, next) => {
    let normalized = '';
    try {
        normalized = decodeURIComponent(req.path || '').toLowerCase();
    } catch {
        return res.status(400).json({ message: 'Đường dẫn tệp không hợp lệ.' });
    }
    if (
        normalized.includes('docstores') ||
        normalized.includes('group_docs') ||
        normalized.includes('tmp_docstores') ||
        normalized.includes('tmp_group_docs') ||
        normalized.includes('..')
    ) {
        return res.status(403).json({ message: 'Truy cập trực tiếp tài liệu nội bộ bị từ chối.' });
    }
    next();
}, express.static(path.join(__dirname, '../uploads')));

app.use('/api', authRoutes);
app.use('/api', auditRoutes);
app.use('/api', documentStoreRoutes);
app.use('/api', documentRoutes);
app.use('/api', groupRoutes);
app.use('/api', userRoutes);
app.use('/api', aiRoutes);
app.use('/api', chatRoutes);

// Bắt lỗi toàn cục
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

const startServer = async () => {
    try {
        await connectDB();
        
        await sequelize.sync();

        // Safe additive column migrations for existing databases
        await sequelize.query(`
            ALTER TABLE users ADD COLUMN IF NOT EXISTS gemini_api_key TEXT;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS openrouter_api_key TEXT;
            ALTER TABLE users ALTER COLUMN groq_api_key TYPE TEXT;
            ALTER TABLE users ALTER COLUMN gemini_api_key TYPE TEXT;
            ALTER TABLE users ALTER COLUMN openrouter_api_key TYPE TEXT;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMP;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS two_factor_enabled BOOLEAN NOT NULL DEFAULT false;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS two_factor_secret TEXT;
            ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS chat_type VARCHAR(20) NOT NULL DEFAULT 'personal';
            ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS group_id UUID;
            UPDATE document_store_loaders SET status = 'SYNC' WHERE status = 'UPSERTING';
            UPDATE document_stores SET status = 'STALE' WHERE status = 'UPSERTING';
        `);
        
        const server = app.listen(PORT, () => {
            console.log(`Server is running on port ${PORT}`);
            if (process.env.USE_REDIS !== 'false') {
                require('./workers/emailWorker'); // Start BullMQ email worker
                require('./workers/ragIndexWorker'); // Start BullMQ RAG indexing worker
            }
        });

        process.on('unhandledRejection', err => {
            console.error('UNHANDLED REJECTION! Shutting down...');
            console.error(err.name, err.message);
            server.close(() => {
                process.exit(1);
            });
        });
    } catch (error) {
        console.error('Critical error starting server:', error);
        process.exit(1); 
    }
};

startServer();