const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const GroupDocumentStore = sequelize.define('GroupDocumentStore', {
    id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
    },
    group_id: {
        type: DataTypes.UUID,
        allowNull: false,
    },
    store_id: {
        type: DataTypes.UUID,
        allowNull: false,
    },
    description: {
        type: DataTypes.TEXT,
        allowNull: true,
    },
    top_k: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 5,
    },
    return_source_documents: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
    },
}, {
    tableName: 'group_document_stores',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    indexes: [
        { unique: true, fields: ['group_id', 'store_id'] },
    ],
});

module.exports = GroupDocumentStore;
