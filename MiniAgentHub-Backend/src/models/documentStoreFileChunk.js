const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const DocumentStoreFileChunk = sequelize.define('DocumentStoreFileChunk', {
    id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
    },
    store_id: {
        type: DataTypes.UUID,
        allowNull: false,
    },
    loader_id: {
        type: DataTypes.UUID,
        allowNull: false,
    },
    chunk_no: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    page_content: {
        type: DataTypes.TEXT,
        allowNull: false,
    },
    metadata: {
        type: DataTypes.JSONB,
        allowNull: true,
        defaultValue: {},
    },
}, {
    tableName: 'document_store_file_chunks',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    indexes: [
        { fields: ['store_id'] },
        { fields: ['loader_id'] },
    ],
});

module.exports = DocumentStoreFileChunk;
