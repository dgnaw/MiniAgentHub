const User = require('./user');
const Role = require('./role');
const Group = require('./group');
const UserGroup = require('./userGroup');
const Permission = require('./permission');
const RolePermission = require('./rolePermission');
const GroupPermission = require('./groupPermission');
const ChatSession = require('./chatSession');
const ChatMessage = require('./chatMessage');
const GroupDocument = require('./groupDocument');
const DocumentStore = require('./documentStore');
const DocumentStoreLoader = require('./documentStoreLoader');
const DocumentStoreFileChunk = require('./documentStoreFileChunk');
const GroupDocumentStore = require('./groupDocumentStore');
const AuditLog = require('./auditLog');

User.belongsTo(Role, { foreignKey: 'role_id' });
Role.hasMany(User, { foreignKey: 'role_id' });

User.belongsToMany(Group, { through: UserGroup, foreignKey: 'user_id' });
Group.belongsToMany(User, { through: UserGroup, foreignKey: 'group_id' });

Role.belongsToMany(Permission, { through: RolePermission, foreignKey: 'role_id' });
Permission.belongsToMany(Role, { through: RolePermission, foreignKey: 'permission_id' });

Group.belongsToMany(Permission, { through: GroupPermission, foreignKey: 'group_id' });
Permission.belongsToMany(Group, { through: GroupPermission, foreignKey: 'permission_id' });

// AI Chat sessions
User.hasMany(ChatSession, { foreignKey: 'user_id', onDelete: 'CASCADE' });
ChatSession.belongsTo(User, { foreignKey: 'user_id', onDelete: 'CASCADE' });

Group.hasMany(ChatSession, { foreignKey: 'group_id', onDelete: 'SET NULL' });
ChatSession.belongsTo(Group, { foreignKey: 'group_id', onDelete: 'SET NULL' });

ChatSession.hasMany(ChatMessage, { foreignKey: 'session_id', onDelete: 'CASCADE' });
ChatMessage.belongsTo(ChatSession, { foreignKey: 'session_id', onDelete: 'CASCADE' });

// Legacy GroupDocument kept for backward compatibility
Group.hasMany(GroupDocument, { foreignKey: 'group_id', onDelete: 'CASCADE' });
GroupDocument.belongsTo(Group, { foreignKey: 'group_id' });
User.hasMany(GroupDocument, { foreignKey: 'uploaded_by', as: 'uploadedDocuments' });
GroupDocument.belongsTo(User, { foreignKey: 'uploaded_by', as: 'uploader' });

// Flowise-style Document Stores (exclusive to Internal Group Chatbots)
User.hasMany(DocumentStore, { foreignKey: 'created_by', as: 'createdStores' });
DocumentStore.belongsTo(User, { foreignKey: 'created_by', as: 'creator' });

DocumentStore.hasMany(DocumentStoreLoader, { foreignKey: 'store_id', as: 'loaders', onDelete: 'CASCADE' });
DocumentStoreLoader.belongsTo(DocumentStore, { foreignKey: 'store_id', as: 'store' });

DocumentStore.hasMany(DocumentStoreFileChunk, { foreignKey: 'store_id', as: 'chunks', onDelete: 'CASCADE' });
DocumentStoreFileChunk.belongsTo(DocumentStore, { foreignKey: 'store_id', as: 'store' });

DocumentStoreLoader.hasMany(DocumentStoreFileChunk, { foreignKey: 'loader_id', as: 'chunks', onDelete: 'CASCADE' });
DocumentStoreFileChunk.belongsTo(DocumentStoreLoader, { foreignKey: 'loader_id', as: 'loader' });

Group.belongsToMany(DocumentStore, { through: GroupDocumentStore, foreignKey: 'group_id', otherKey: 'store_id', as: 'documentStores' });
DocumentStore.belongsToMany(Group, { through: GroupDocumentStore, foreignKey: 'store_id', otherKey: 'group_id', as: 'groups' });

Group.hasMany(GroupDocumentStore, { foreignKey: 'group_id', as: 'groupStoreLinks', onDelete: 'CASCADE' });
GroupDocumentStore.belongsTo(Group, { foreignKey: 'group_id', as: 'group' });
DocumentStore.hasMany(GroupDocumentStore, { foreignKey: 'store_id', as: 'storeGroupLinks', onDelete: 'CASCADE' });
GroupDocumentStore.belongsTo(DocumentStore, { foreignKey: 'store_id', as: 'documentStore' });

module.exports = {
    User,
    Role,
    Group,
    UserGroup,
    Permission,
    RolePermission,
    GroupPermission,
    ChatSession,
    ChatMessage,
    GroupDocument,
    DocumentStore,
    DocumentStoreLoader,
    DocumentStoreFileChunk,
    GroupDocumentStore,
    AuditLog
};
