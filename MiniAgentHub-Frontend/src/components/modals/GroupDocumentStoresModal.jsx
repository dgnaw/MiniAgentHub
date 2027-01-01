import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import axiosClient from '../../services/axiosClient';
import StatusBadge from '../docstore/StatusBadge';
import toast from 'react-hot-toast';
import { X, Database, Save, ExternalLink, Loader2, Check, Maximize2 } from 'lucide-react';

const GroupDocumentStoresModal = ({ isOpen, group, onClose, onSaved }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [allStores, setAllStores] = useState([]);
  const [selectedMap, setSelectedMap] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [expandedStore, setExpandedStore] = useState(null);

  const loadData = useCallback(async () => {
    if (!group?.id) return;
    setIsLoading(true);
    try {
      const [storesRes, linkedRes] = await Promise.all([
        axiosClient.get('/document-stores'),
        axiosClient.get(`/groups/${group.id}/document-stores`)
      ]);
      setAllStores(storesRes.data || []);
      const links = linkedRes.data || [];
      const nextMap = {};
      links.forEach((l) => {
        nextMap[l.store_id] = {
          top_k: l.top_k || 5,
          description: l.description || '',
          return_source_documents: l.return_source_documents !== false
        };
      });
      setSelectedMap(nextMap);
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || t('docstore.loadError'));
    } finally {
      setIsLoading(false);
    }
  }, [group?.id, t]);

  useEffect(() => {
    if (isOpen && group?.id) {
      setAllStores([]);
      setSelectedMap({});
      loadData();
    }
  }, [isOpen, group?.id, loadData]);

  if (!isOpen || !group) return null;

  const toggleStore = (store) => {
    setSelectedMap((prev) => {
      const copy = { ...prev };
      if (copy[store.id]) {
        delete copy[store.id];
      } else {
        copy[store.id] = {
          top_k: 5,
          description: store.description || '',
          return_source_documents: true
        };
      }
      return copy;
    });
  };

  const updateConfig = (storeId, field, value) => {
    setSelectedMap((prev) => ({
      ...prev,
      [storeId]: {
        ...prev[storeId],
        [field]: value
      }
    }));
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const stores = Object.entries(selectedMap).map(([store_id, cfg]) => ({
        store_id,
        top_k: Number(cfg.top_k) || 5,
        description: cfg.description || '',
        return_source_documents: cfg.return_source_documents !== false
      }));
      await axiosClient.put(`/groups/${group.id}/document-stores`, { stores });
      toast.success(t('docstore.saveBindingSuccess'));
      if (onSaved) onSaved();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || t('docstore.saveBindingError'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-md flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] w-full max-w-2xl rounded-2xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-[#2c2d33]">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Database size={20} />
            </div>
            <div>
              <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                {t('docstore.groupModalTitle', { name: group.name })}
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t('docstore.groupModalDesc')}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-full text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10">
            <X size={18} />
          </button>
        </div>

        <div className="p-6 overflow-y-auto custom-scrollbar space-y-3 flex-1">
          {isLoading ? (
            <div className="py-12 flex justify-center text-gray-400">
              <Loader2 size={24} className="animate-spin" />
            </div>
          ) : allStores.length === 0 ? (
            <div className="py-10 text-center space-y-3 bg-gray-50 dark:bg-[#16171b] rounded-xl border border-gray-200 dark:border-[#2a2b30]">
              <p className="text-sm text-gray-500">{t('docstore.groupModalEmpty')}</p>
              <button
                onClick={() => { onClose(); navigate('/document-stores'); }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                <Database size={14} /> {t('docstore.goToDocStores')}
              </button>
            </div>
          ) : (
            allStores.map((store) => {
              const cfg = selectedMap[store.id];
              const isChecked = Boolean(cfg);
              return (
                <div
                  key={store.id}
                  className={`rounded-xl border p-4 transition-colors ${isChecked ? 'border-emerald-500 bg-emerald-50/30 dark:bg-emerald-500/5' : 'border-gray-200 dark:border-[#2e2f36] bg-gray-50/50 dark:bg-[#16171b]'}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div
                      onClick={() => toggleStore(store)}
                      className="flex items-start gap-3 cursor-pointer flex-1 min-w-0"
                    >
                      <div className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${isChecked ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-gray-300 dark:border-gray-600'}`}>
                        {isChecked && <Check size={13} />}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-sm text-gray-900 dark:text-white">{store.name}</span>
                          <StatusBadge status={store.status} />
                        </div>
                        <p className="text-xs text-gray-500 mt-0.5">
                          {t('docstore.filesCount', { count: store.loader_count || 0 })} · {t('docstore.chunksCount', { count: store.total_chunks || 0 })}
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={() => { onClose(); navigate(`/document-stores/${store.id}`); }}
                      title={t('docstore.openStoreDetail')}
                      className="p-1.5 rounded-lg text-gray-400 hover:text-emerald-500 hover:bg-gray-100 dark:hover:bg-white/5 shrink-0"
                    >
                      <ExternalLink size={15} />
                    </button>
                  </div>

                  {isChecked && (
                    <div className="mt-3 pt-3 border-t border-emerald-200/60 dark:border-emerald-500/20 space-y-3">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="block text-[11px] font-semibold text-gray-500 uppercase">
                            {t('docstore.describeKnowledge')}
                          </label>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-gray-400">
                              {(cfg.description || '').length} {t('docstore.charsUnit')}
                            </span>
                            <button
                              type="button"
                              onClick={() => setExpandedStore(store)}
                              title="Expand"
                              className="p-1 rounded-md text-gray-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-gray-100 dark:hover:bg-white/10 transition-colors"
                            >
                              <Maximize2 size={13} />
                            </button>
                          </div>
                        </div>
                        <textarea
                          rows={4}
                          value={cfg.description}
                          onChange={(e) => updateConfig(store.id, 'description', e.target.value)}
                          placeholder={t('docstore.describeKnowledgePlaceholder')}
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#131417] border border-gray-200 dark:border-[#333] text-xs leading-relaxed outline-none focus:border-emerald-500 resize-y min-h-[96px] max-h-[320px] custom-scrollbar"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <label className="inline-flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={cfg.return_source_documents !== false}
                            onChange={(e) => updateConfig(store.id, 'return_source_documents', e.target.checked)}
                            className="rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
                          />
                          {t('docstore.returnSources')}
                        </label>
                        <div className="flex items-center gap-2">
                          <label className="text-[11px] font-semibold text-gray-500 uppercase whitespace-nowrap">
                            {t('docstore.topKChunks')}
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={cfg.top_k}
                            onChange={(e) => updateConfig(store.id, 'top_k', e.target.value)}
                            className="w-16 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#131417] border border-gray-200 dark:border-[#333] text-xs text-center outline-none focus:border-emerald-500"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between px-6 py-4 border-t border-gray-200 dark:border-[#2c2d33]">
          <button
            onClick={() => { onClose(); navigate('/document-stores'); }}
            className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
          >
            <ExternalLink size={13} /> {t('docstore.manageAllStores')}
          </button>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/5"
            >
              {t('docstore.cancel')}
            </button>
            <button
              onClick={handleSave}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
            >
              {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
              {t('docstore.saveBinding')}
            </button>
          </div>
        </div>
      </div>

      {expandedStore && selectedMap[expandedStore.id] && (
        <div
          className="fixed inset-0 z-[130] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setExpandedStore(null)}
        >
          <div
            className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] w-full max-w-3xl rounded-2xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-[#2c2d33]">
              <div>
                <h4 className="text-base font-bold text-gray-900 dark:text-white">
                  {t('docstore.describeKnowledge')} — {expandedStore.name}
                </h4>
                <span className="text-xs text-gray-400">
                  {(selectedMap[expandedStore.id].description || '').length} {t('docstore.charsUnit')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setExpandedStore(null)}
                className="p-2 rounded-full text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-6 flex-1 overflow-y-auto">
              <textarea
                rows={14}
                autoFocus
                value={selectedMap[expandedStore.id].description || ''}
                onChange={(e) => updateConfig(expandedStore.id, 'description', e.target.value)}
                placeholder={t('docstore.describeKnowledgePlaceholder')}
                className="w-full h-full min-h-[320px] px-4 py-3 rounded-xl bg-gray-50 dark:bg-[#131417] border border-gray-200 dark:border-[#333] text-sm leading-relaxed text-gray-900 dark:text-white outline-none focus:border-emerald-500 custom-scrollbar resize-none"
              />
            </div>
            <div className="px-6 py-3.5 border-t border-gray-200 dark:border-[#2c2d33] flex justify-end">
              <button
                type="button"
                onClick={() => setExpandedStore(null)}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
              >
                {t('docstore.close')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default GroupDocumentStoresModal;
