const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const DocumentStoreLoader = sequelize.define('DocumentStoreLoader', {
    id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
    },
    store_id: {
        type: DataTypes.UUID,
        allowNull: false,
    },
    loader_type: {
        type: DataTypes.STRING(30),
        allowNull: false,
        defaultValue: 'pdf', // pdf | docx | txt | md | csv
    },
    file_name: {
        type: DataTypes.STRING(255),
        allowNull: false,
    },
    original_name: {
        type: DataTypes.STRING(255),
        allowNull: false,
    },
    file_size: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
    },
    storage_path: {
        type: DataTypes.TEXT,
        allowNull: false,
    },
    splitter_type: {
        type: DataTypes.STRING(50),
        allowNull: false,
        defaultValue: 'recursive', // recursive | markdown
    },
    splitter_config: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: { chunkSize: 1200, chunkOverlap: 200, customSeparator: '' },
    },
    total_chunks: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
    },
    total_chars: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
    },
    status: {
        type: DataTypes.STRING(30),
        allowNull: false,
        defaultValue: 'SYNC', // NEW | SYNC | UPSERTING | UPSERTED | STALE | FAILED
    },
    error_message: {
        type: DataTypes.TEXT,
        allowNull: true,
    },
    uploaded_by: {
        type: DataTypes.UUID,
        allowNull: true,
    },
}, {
    tableName: 'document_store_loaders',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
});

module.exports = DocumentStoreLoader;
