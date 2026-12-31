import React, { useState, useEffect, useRef } from 'react';
import { X, UserPlus, ChevronDown, ChevronUp, Shield, Database, Users, Building2, Check, Sparkles } from 'lucide-react';
import axiosClient from '../../services/axiosClient';
import useAuthStore from '../../store/authStore';
import { useTranslation } from 'react-i18next';
import StatusBadge from '../docstore/StatusBadge';

const PRESETS = [
  {
    id: 'employee',
    labelKey: 'groupRbac.presetEmployeeLabel',
    descKey: 'groupRbac.presetEmployeeDesc',
    keys: ['INTERNAL_CHAT']
  },
  {
    id: 'knowledge_lead',
    labelKey: 'groupRbac.presetLeadLabel',
    descKey: 'groupRbac.presetLeadDesc',
    keys: ['INTERNAL_CHAT', 'DOCSTORE_VIEW', 'DOCSTORE_CREATE', 'DOCSTORE_UPDATE', 'DOCSTORE_DELETE']
  },
  {
    id: 'admin_ops',
    labelKey: 'groupRbac.presetOpsLabel',
    descKey: 'groupRbac.presetOpsDesc',
    keys: ['INTERNAL_CHAT', 'USER_R', 'USER_C', 'USER_U', 'USER_D', 'GROUP_R', 'GROUP_C', 'GROUP_U', 'GROUP_D']
  }
];

const RAG_PERMISSIONS = [
  { key: 'INTERNAL_CHAT', labelKey: 'groupRbac.permInternalChat', descKey: 'groupRbac.permInternalChatDesc' },
  { key: 'DOCSTORE_VIEW', labelKey: 'groupRbac.permDocstoreView', descKey: 'groupRbac.permDocstoreViewDesc' },
  { key: 'DOCSTORE_CREATE', labelKey: 'groupRbac.permDocstoreCreate', descKey: 'groupRbac.permDocstoreCreateDesc' },
  { key: 'DOCSTORE_UPDATE', labelKey: 'groupRbac.permDocstoreUpdate', descKey: 'groupRbac.permDocstoreUpdateDesc' },
  { key: 'DOCSTORE_DELETE', labelKey: 'groupRbac.permDocstoreDelete', descKey: 'groupRbac.permDocstoreDeleteDesc' }
];

const USER_CRUD = [
  { key: 'USER_R', labelKey: 'groupRbac.crudRead' },
  { key: 'USER_C', labelKey: 'groupRbac.crudCreate' },
  { key: 'USER_U', labelKey: 'groupRbac.crudUpdate' },
  { key: 'USER_D', labelKey: 'groupRbac.crudDelete' }
];

const GROUP_CRUD = [
  { key: 'GROUP_R', labelKey: 'groupRbac.crudRead' },
  { key: 'GROUP_C', labelKey: 'groupRbac.crudCreate' },
  { key: 'GROUP_U', labelKey: 'groupRbac.crudUpdate' },
  { key: 'GROUP_D', labelKey: 'groupRbac.crudDelete' }
];

const GroupFormModal = ({ isOpen, onClose, onSave, mode = 'create', initialData = null }) => {
  const user = useAuthStore((state) => state.user);
  const userPermissions = useAuthStore((state) => state.permissions) || [];
  const { t } = useTranslation();

  const [groupName, setGroupName] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState('');
  const [selectedPermKeys, setSelectedPermKeys] = useState(['INTERNAL_CHAT']);
  const [selectedStoreIds, setSelectedStoreIds] = useState([]);
  const [availableStores, setAvailableStores] = useState([]);

  const isAdmin = user?.role === 'Admin';
  const canUpdate = isAdmin || userPermissions.includes('GROUP_U');
  const canViewUsers = isAdmin || userPermissions.includes('USER_R');
  const canAttachStores = isAdmin || userPermissions.includes('DOCSTORE_VIEW');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [members, setMembers] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [allUsers, setAllUsers] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    setFormError('');
    setSearchQuery('');
    setShowSuggestions(false);
    setGroupName(initialData?.group_name || initialData?.name || '');
    setDescription(initialData?.description || '');

    if (mode === 'create') {
      setSelectedPermKeys(['INTERNAL_CHAT']);
      setSelectedStoreIds([]);
      setMembers([]);
    } else {
      setSelectedPermKeys(initialData?.permissionKeys || []);
      setSelectedStoreIds((initialData?.documentStores || []).map((s) => s.id));
    }

    if ((mode === 'update' || mode === 'members' || mode === 'info') && initialData?.id) {
      axiosClient.get(`/groups/${initialData.id}`)
        .then((res) => {
          const groupData = res.data || res;
          const membersData = groupData.members || [];
          setMembers(membersData.map((u) => ({
            id: u.id,
            name: u.full_name || u.email,
            avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(u.full_name || u.email)}&background=random`
          })));
          if (Array.isArray(groupData.permissionKeys)) {
            setSelectedPermKeys(groupData.permissionKeys);
          }
          if (Array.isArray(groupData.documentStores)) {
            setSelectedStoreIds(groupData.documentStores.map((s) => s.id));
          }
        })
        .catch((err) => console.error('Error fetching group details:', err));
    }
  }, [isOpen, initialData, mode]);

  useEffect(() => {
    if (!isOpen) return;

    if (canViewUsers && (mode === 'create' || mode === 'members')) {
      axiosClient.get('/users')
        .then((res) => setAllUsers(Array.isArray(res) ? res : (res.data || [])))
        .catch((err) => console.error('Error fetching user list:', err));
    }

    if (canAttachStores && (mode === 'create' || mode === 'update')) {
      axiosClient.get('/document-stores')
        .then((res) => setAvailableStores(res.data || []))
        .catch(() => setAvailableStores([]));
    }
  }, [isOpen, canAttachStores, canViewUsers, mode]);

  if (!isOpen) return null;

  const filteredUsers = allUsers.filter((u) => {
    const term = searchQuery.toLowerCase();
    const match = (u.full_name?.toLowerCase().includes(term) || u.email?.toLowerCase().includes(term));
    const notSelected = !members.some((m) => m.id === u.id);
    return match && notSelected;
  });

  const handleSelectUser = (u) => {
    setMembers([...members, {
      id: u.id,
      name: u.full_name || u.email,
      avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(u.full_name || u.email)}&background=random`
    }]);
    setSearchQuery('');
    setShowSuggestions(false);
  };

  const handleRemoveMember = (id) => {
    if (!isAdmin && id === user?.id) {
      setFormError(t('groupFormModal.alertSelfRemove'));
      return;
    }
    setFormError('');
    setMembers(members.filter((m) => m.id !== id));
  };

  const togglePermKey = (key) => {
    setSelectedPermKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const applyPreset = (presetKeys) => {
    setSelectedPermKeys([...presetKeys]);
  };

  const toggleStoreId = (storeId) => {
    setSelectedStoreIds((prev) =>
      prev.includes(storeId) ? prev.filter((id) => id !== storeId) : [...prev, storeId]
    );
  };

  const handleSubmit = async () => {
    setFormError('');
    if (mode !== 'members' && !groupName.trim()) {
      setFormError(t('groupFormModal.alertNoName'));
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === 'members') {
        await onSave({ userIds: members.map((m) => m.id) });
      } else if (mode === 'info') {
        await onSave({ name: groupName, description });
      } else {
        const payload = {
          name: groupName,
          description,
          permissionKeys: selectedPermKeys,
          ...(mode === 'create' && { userIds: members.map((m) => m.id) }),
          ...(canAttachStores && { documentStoreIds: selectedStoreIds })
        };
        await onSave(payload);
      }
      window.dispatchEvent(new CustomEvent('groups-updated'));
    } catch (error) {
      console.error('Error saving modal:', error);
      setFormError(error.response?.data?.message || t('groupManagement.saveError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 font-sans">
      <div className="bg-white dark:bg-[#131417] border border-gray-200 dark:border-[#26272b] rounded-2xl w-full max-w-3xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-6 pb-4 relative shrink-0 border-b border-gray-100 dark:border-[#222328]">
          <button
            onClick={onClose}
            className="absolute top-5 right-5 text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white transition-colors"
          >
            <X size={22} />
          </button>
          <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-1">
            {mode === 'create' ? t('groupFormModal.createTitle') : mode === 'members' ? t('groupFormModal.membersTitle') : mode === 'info' ? t('groupFormModal.infoTitle') : t('groupFormModal.updateTitle')}
          </h2>
          <p className="text-gray-500 dark:text-gray-400 text-xs">
            {mode === 'create'
              ? t('groupRbac.createSubDesc')
              : mode === 'members'
                ? t('groupFormModal.membersDesc')
                : mode === 'info'
                  ? t('groupFormModal.infoDesc')
                  : t('groupRbac.updateSubDesc')}
          </p>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6 custom-scrollbar">
          {/* Info-only mode */}
          {mode === 'info' && (
            <section className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">{t('groupFormModal.groupNameLabel')}</label>
                <input
                  type="text"
                  value={groupName}
                  readOnly
                  className="w-full bg-gray-50 dark:bg-[#1e1f24] border border-gray-300 dark:border-[#26272b] rounded-xl px-4 py-2.5 text-sm text-gray-500 cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">{t('groupFormModal.descriptionLabel')}</label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  readOnly={!canUpdate}
                  rows={4}
                  placeholder={t('groupFormModal.descriptionPlaceholder')}
                  className="w-full bg-white dark:bg-[#1e1f24] border border-gray-300 dark:border-[#26272b] focus:border-blue-500 rounded-xl px-4 py-2.5 text-sm text-gray-900 dark:text-white outline-none resize-none"
                />
              </div>
            </section>
          )}

          {/* Create / Update: Identity */}
          {mode !== 'members' && mode !== 'info' && (
            <section className="space-y-3">
              <h3 className="text-[11px] font-bold text-blue-500 tracking-wider uppercase">{t('groupRbac.step1Title')}</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                    {t('groupFormModal.groupNameLabel')} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={groupName}
                    onChange={(e) => { setGroupName(e.target.value); setFormError(''); }}
                    placeholder={t('groupRbac.namePlaceholder')}
                    className={`w-full bg-white dark:bg-[#1e1f24] border ${formError && !groupName.trim() ? 'border-red-500' : 'border-gray-300 dark:border-[#2d2e35] focus:border-blue-500'} rounded-xl px-3.5 py-2.5 text-sm text-gray-900 dark:text-white outline-none`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                    {t('groupFormModal.descriptionLabel')}
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={t('groupRbac.descPlaceholder')}
                    className="w-full bg-white dark:bg-[#1e1f24] border border-gray-300 dark:border-[#2d2e35] focus:border-blue-500 rounded-xl px-3.5 py-2.5 text-sm text-gray-900 dark:text-white outline-none"
                  />
                </div>
              </div>
            </section>
          )}

          {/* Create / Update: Quick Presets + 3 Clean Permission Blocks */}
          {mode !== 'members' && mode !== 'info' && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[11px] font-bold text-blue-500 tracking-wider uppercase flex items-center gap-1.5">
                  <Shield size={13} /> {t('groupRbac.step2Title')}
                </h3>
                <span className="text-[11px] text-gray-500">{t('groupRbac.step2Hint')}</span>
              </div>

              {/* Quick Presets */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {PRESETS.map((preset) => {
                  const isExact =
                    preset.keys.length === selectedPermKeys.length &&
                    preset.keys.every((k) => selectedPermKeys.includes(k));
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset.keys)}
                      className={`text-left p-3 rounded-xl border transition-all ${
                        isExact
                          ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-500/10'
                          : 'border-gray-200 dark:border-[#2a2b32] bg-gray-50/60 dark:bg-[#1a1b20] hover:border-blue-400'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold text-gray-900 dark:text-white">
                        <Sparkles size={13} className={isExact ? 'text-emerald-500' : 'text-blue-500'} />
                        {t(preset.labelKey)}
                      </div>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1 leading-snug">{t(preset.descKey)}</p>
                    </button>
                  );
                })}
              </div>

              {/* Block A: Internal Chatbot & Document Store (RAG) */}
              <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-500/20 bg-emerald-50/20 dark:bg-emerald-500/5 p-4 space-y-2.5">
                <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                  <Database size={14} /> {t('groupRbac.ragBlockTitle')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {RAG_PERMISSIONS.map((perm) => {
                    const checked = selectedPermKeys.includes(perm.key);
                    return (
                      <label
                        key={perm.key}
                        className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                          checked
                            ? 'border-emerald-400/70 bg-white dark:bg-[#18191e]'
                            : 'border-transparent bg-white/60 dark:bg-[#18191e]/60 hover:bg-white dark:hover:bg-[#18191e]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePermKey(perm.key)}
                          className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-0 cursor-pointer"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-gray-900 dark:text-gray-100">{t(perm.labelKey)}</div>
                          <div className="text-[11px] text-gray-500 leading-snug">{t(perm.descKey)}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Block B & C: User Management & Group Management (Independent!) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-xl border border-gray-200 dark:border-[#2a2b32] bg-gray-50/50 dark:bg-[#1a1b20] p-4 space-y-3">
                  <div className="text-xs font-bold text-gray-800 dark:text-gray-200 flex items-center gap-1.5">
                    <Users size={14} className="text-blue-500" /> {t('groupRbac.userBlockTitle')}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {USER_CRUD.map((item) => (
                      <label key={item.key} className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300 cursor-pointer bg-white dark:bg-[#131417] px-3 py-2 rounded-lg border border-gray-200/80 dark:border-[#2a2b32]">
                        <input
                          type="checkbox"
                          checked={selectedPermKeys.includes(item.key)}
                          onChange={() => togglePermKey(item.key)}
                          className="w-4 h-4 rounded text-blue-600 focus:ring-0 cursor-pointer"
                        />
                        <span>{t(item.labelKey)}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-gray-200 dark:border-[#2a2b32] bg-gray-50/50 dark:bg-[#1a1b20] p-4 space-y-3">
                  <div className="text-xs font-bold text-gray-800 dark:text-gray-200 flex items-center gap-1.5">
                    <Building2 size={14} className="text-purple-500" /> {t('groupRbac.groupBlockTitle')}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {GROUP_CRUD.map((item) => (
                      <label key={item.key} className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300 cursor-pointer bg-white dark:bg-[#131417] px-3 py-2 rounded-lg border border-gray-200/80 dark:border-[#2a2b32]">
                        <input
                          type="checkbox"
                          checked={selectedPermKeys.includes(item.key)}
                          onChange={() => togglePermKey(item.key)}
                          className="w-4 h-4 rounded text-purple-600 focus:ring-0 cursor-pointer"
                        />
                        <span>{t(item.labelKey)}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Create / Update: Attach Document Stores directly */}
          {mode !== 'members' && mode !== 'info' && canAttachStores && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-bold text-emerald-500 tracking-wider uppercase flex items-center gap-1.5">
                  <Database size={13} /> {t('groupRbac.step3Title')}
                </h3>
                <span className="text-[11px] text-gray-500">{t('groupRbac.selectedStoresCount', { count: selectedStoreIds.length })}</span>
              </div>

              {availableStores.length === 0 ? (
                <div className="text-xs text-gray-500 bg-gray-50 dark:bg-[#1a1b20] border border-dashed border-gray-300 dark:border-[#2e2f36] rounded-xl p-3.5">
                  {t('groupRbac.noStoresHint')}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
                  {availableStores.map((store) => {
                    const checked = selectedStoreIds.includes(store.id);
                    return (
                      <div
                        key={store.id}
                        onClick={() => toggleStoreId(store.id)}
                        className={`flex items-center justify-between gap-2 p-3 rounded-xl border cursor-pointer transition-colors ${
                          checked
                            ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-500/10'
                            : 'border-gray-200 dark:border-[#2a2b32] bg-white dark:bg-[#1a1b20] hover:border-emerald-400'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${checked ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-gray-300 dark:border-gray-600'}`}>
                            {checked && <Check size={11} />}
                          </div>
                          <span className="text-xs font-semibold text-gray-900 dark:text-white truncate">{store.name}</span>
                        </div>
                        <StatusBadge status={store.status} />
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* Members Management (Create & Members mode) */}
          {mode !== 'update' && mode !== 'info' && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-bold text-blue-500 tracking-wider uppercase">
                  {mode === 'create' ? t('groupRbac.step4Title') : t('groupFormModal.membersManagement')}
                </h3>
                {mode === 'members' && members.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMembers(members.filter((m) => m.id === user?.id && !isAdmin))}
                    className="text-xs text-red-500 hover:text-red-600 font-semibold transition-colors"
                  >
                    {t('groupFormModal.removeAllMembers')}
                  </button>
                )}
              </div>

              <div className="relative" ref={dropdownRef}>
                <div
                  className="flex items-center gap-3 bg-white dark:bg-[#1e1f24] border border-gray-300 dark:border-[#26272b] rounded-xl px-4 py-2.5 cursor-pointer"
                  onClick={() => setShowSuggestions(!showSuggestions)}
                >
                  <UserPlus size={17} className="text-gray-500 shrink-0" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setShowSuggestions(true);
                    }}
                    onClick={(e) => e.stopPropagation()}
                    onFocus={() => setShowSuggestions(true)}
                    placeholder={t('groupFormModal.searchPlaceholder')}
                    className="flex-1 bg-transparent text-sm text-gray-900 dark:text-white placeholder-gray-400 outline-none cursor-text"
                  />
                  {showSuggestions ? <ChevronUp size={17} className="text-gray-500" /> : <ChevronDown size={17} className="text-gray-500" />}
                </div>

                {showSuggestions && (
                  <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-[#1e1f24] border border-gray-200 dark:border-[#26272b] rounded-xl shadow-2xl max-h-44 overflow-y-auto z-10 custom-scrollbar">
                    {filteredUsers.length > 0 ? (
                      filteredUsers.map((u) => (
                        <div key={u.id} onClick={() => handleSelectUser(u)} className="flex flex-col px-4 py-2 hover:bg-gray-50 dark:hover:bg-[#2a2b30] cursor-pointer border-b border-gray-100 dark:border-[#26272b] last:border-0">
                          <span className="text-sm font-medium text-gray-900 dark:text-gray-200">{u.full_name || t('groupFormModal.noName')}</span>
                          <span className="text-xs text-gray-500">{u.email}</span>
                        </div>
                      ))
                    ) : (
                      <div className="px-4 py-3 text-sm text-gray-500 text-center">{t('groupFormModal.noUsersFound')}</div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {members.map((member) => {
                  const isCurrentUser = member.id === user?.id;
                  const canRemove = isAdmin || !isCurrentUser;
                  return (
                    <div key={member.id} className="flex items-center gap-2 bg-blue-50 dark:bg-[#1a233a] border border-blue-200 dark:border-[#2a3b63] rounded-full pl-1 pr-3 py-1">
                      <img src={member.avatar} alt="avatar" className="w-5 h-5 rounded-full object-cover" />
                      <span className="text-xs text-blue-700 dark:text-[#a5c6f7] font-medium">
                        {member.name} {isCurrentUser ? t('groupFormModal.you') : ''}
                      </span>
                      {canRemove && (
                        <button onClick={() => handleRemoveMember(member.id)} className="text-blue-600 dark:text-[#a5c6f7] hover:text-blue-800 dark:hover:text-white ml-1">
                          <X size={12} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        {formError && (
          <div className="px-6 pb-3">
            <p className="text-red-500 text-sm font-medium">{formError}</p>
          </div>
        )}

        {/* Footer */}
        <div className="p-5 border-t border-gray-200 dark:border-[#26272b] flex items-center justify-end gap-3 shrink-0 bg-gray-50 dark:bg-[#131417]">
          <button
            onClick={onClose}
            className="text-sm font-semibold text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white px-4 py-2"
          >
            {mode === 'info' && !canUpdate ? t('userFormModal.close') : t('groupFormModal.cancel')}
          </button>
          {(mode !== 'info' || canUpdate) && (
            <button
              onClick={handleSubmit}
              disabled={isSubmitting}
              className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-xl text-sm font-bold shadow-md transition-all disabled:opacity-50"
            >
              {isSubmitting ? t('groupFormModal.saving') : (mode === 'create' ? t('groupFormModal.btnCreate') : mode === 'members' ? t('groupFormModal.btnUpdateMembers') : mode === 'info' ? t('groupFormModal.btnUpdateInfo') : t('groupFormModal.btnUpdate'))}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default GroupFormModal;
