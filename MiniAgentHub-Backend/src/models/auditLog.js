const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const AuditLog = sequelize.define('AuditLog', {
    id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
    },
    user_id: {
        type: DataTypes.UUID,
        allowNull: true,
    },
    user_email: {
        type: DataTypes.STRING(255),
        allowNull: true,
    },
    action: {
        type: DataTypes.STRING(80),
        allowNull: false,
    },
    target_type: {
        type: DataTypes.STRING(60),
        allowNull: true,
    },
    target_id: {
        type: DataTypes.STRING(120),
        allowNull: true,
    },
    ip_address: {
        type: DataTypes.STRING(80),
        allowNull: true,
    },
    user_agent: {
        type: DataTypes.TEXT,
        allowNull: true,
    },
    status: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: 'SUCCESS', // SUCCESS | FAILED
    },
    details: {
        type: DataTypes.JSONB,
        allowNull: true,
    },
}, {
    tableName: 'audit_logs',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
    indexes: [
        { fields: ['action'] },
        { fields: ['user_email'] },
        { fields: ['created_at'] },
    ],
});

module.exports = AuditLog;
