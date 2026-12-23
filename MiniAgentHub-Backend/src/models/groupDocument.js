const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const GroupDocument = sequelize.define('GroupDocument', {
    id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
    },
    group_id: {
        type: DataTypes.UUID,
        allowNull: false,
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
    mime_type: {
        type: DataTypes.STRING(150),
        allowNull: true,
    },
    storage_path: {
        type: DataTypes.TEXT,
        allowNull: false,
    },
    status: {
        type: DataTypes.STRING(30),
        allowNull: false,
        defaultValue: 'pending', // pending | indexing | indexed | failed
    },
    chunk_count: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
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
    tableName: 'group_documents',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
});

module.exports = GroupDocument;
