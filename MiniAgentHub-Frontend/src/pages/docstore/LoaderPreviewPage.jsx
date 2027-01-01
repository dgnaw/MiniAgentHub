import React, { useState, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Sidebar from '../../components/layout/Sidebar';
import axiosClient from '../../services/axiosClient';
import toast from 'react-hot-toast';
import { ArrowLeft, Upload, Eye, Save, Scissors, FileText, Loader2, X, CheckCircle2, AlertCircle } from 'lucide-react';

const ALLOWED_EXTS = new Set(['.pdf', '.docx', '.txt', '.md', '.csv']);
const MAX_FILE_SIZE = 25 * 1024 * 1024;
const BATCH_SIZE = 5;

const LoaderPreviewPage = () => {
  const { t } = useTranslation();
  const { storeId } = useParams();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);

  const [fileItems, setFileItems] = useState([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const [splitterType, setSplitterType] = useState('recursive');
  const [chunkSize, setChunkSize] = useState(1200);
  const [chunkOverlap, setChunkOverlap] = useState(200);
  const [customSeparator, setCustomSeparator] = useState('');
  const [previewLimit, setPreviewLimit] = useState(20);

  const [previewChunks, setPreviewChunks] = useState([]);
  const [previewFileName, setPreviewFileName] = useState('');
  const [totalChunks, setTotalChunks] = useState(0);
  const [totalChars, setTotalChars] = useState(0);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [batchProgress, setBatchProgress] = useState({ done: 0, total: 0 });
  const [expandedChunk, setExpandedChunk] = useState(null);

  const addFiles = (incomingList) => {
    const incoming = Array.from(incomingList || []);
    if (incoming.length === 0) return;

    const validItems = [];
    for (const f of incoming) {
      const ext = `.${(f.name.split('.').pop() || '').toLowerCase()}`;
      if (!ALLOWED_EXTS.has(ext)) {
        toast.error(`${f.name}: ${t('docstore.allowedTypes')}`);
        continue;
      }
      if (f.size > MAX_FILE_SIZE) {
        toast.error(`${f.name}: max 25MB`);
        continue;
      }
      validItems.push({
        id: `${f.name}-${f.size}-${f.lastModified}-${Math.random().toString(36).slice(2, 7)}`,
        file: f,
        status: 'pending',
        chunksCount: 0,
        error: ''
      });
    }

    if (validItems.length > 0) {
      setFileItems((prev) => {
        const next = [...prev, ...validItems];
        if (prev.length === 0) setActiveIndex(0);
        return next;
      });
      setPreviewChunks([]);
      setPreviewFileName('');
    }
  };

  const removeFileItem = (idx) => {
    setFileItems((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (activeIndex >= next.length) {
        setActiveIndex(Math.max(0, next.length - 1));
      }
      return next;
    });
  };

  const validateChunkParams = () => {
    const size = Number(chunkSize);
    const overlap = Number(chunkOverlap);
    if (!Number.isFinite(size) || size < 100 || size > 8000) {
      toast.error(t('docstore.chunkSizeErr'));
      return false;
    }
    if (!Number.isFinite(overlap) || overlap < 0 || overlap >= size) {
      toast.error(t('docstore.chunkOverlapErr'));
      return false;
    }
    return true;
  };

  const appendSplitterConfig = (fd) => {
    fd.append('splitterType', splitterType);
    fd.append('chunkSize', String(chunkSize));
    fd.append('chunkOverlap', String(chunkOverlap));
    if (splitterType === 'markdown' && customSeparator.length > 0) {
      fd.append('customSeparator', customSeparator);
    }
  };

  const handlePreview = async () => {
    const targetItem = fileItems[activeIndex] || fileItems[0];
    if (!targetItem) {
      toast.error(t('docstore.pickFilePreviewErr'));
      return;
    }
    if (!validateChunkParams()) return;

    const fd = new FormData();
    fd.append('file', targetItem.file);
    appendSplitterConfig(fd);
    fd.append('previewLimit', String(Math.max(1, Math.min(100, Number(previewLimit) || 20))));

    setIsPreviewing(true);
    try {
      const res = await axiosClient.post(`/document-stores/${storeId}/loaders/preview`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 60000
      });
      const data = res.data || {};
      setPreviewChunks(data.chunks || []);
      setPreviewFileName(targetItem.file.name);
      setTotalChunks(data.total_chunks || 0);
      setTotalChars(data.total_chars || 0);
      toast.success(t('docstore.previewSuccess', { shown: data.chunks?.length || 0, total: data.total_chunks || 0 }));
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || t('docstore.previewError'));
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleProcessAndSave = async () => {
    const pendingItems = fileItems.filter((item) => item.status !== 'done');
    if (pendingItems.length === 0) {
      toast.error(t('docstore.pickFileSaveErr'));
      return;
    }
    if (!validateChunkParams()) return;

    setIsProcessing(true);
    setBatchProgress({ done: 0, total: pendingItems.length });

    let totalOk = 0;
    let totalFail = 0;

    try {
      for (let start = 0; start < pendingItems.length; start += BATCH_SIZE) {
        const batch = pendingItems.slice(start, start + BATCH_SIZE);
        const batchIds = new Set(batch.map((b) => b.id));

        setFileItems((prev) =>
          prev.map((it) => (batchIds.has(it.id) ? { ...it, status: 'processing', error: '' } : it))
        );

        const fd = new FormData();
        batch.forEach((b) => fd.append('files', b.file));
        appendSplitterConfig(fd);

        try {
          const res = await axiosClient.post(`/document-stores/${storeId}/loaders/process-batch`, fd, {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: 180000
          });
          const data = res.data || {};
          const succeededMap = new Map((data.succeeded || []).map((s) => [s.original_name, s]));
          const failedMap = new Map((data.failed || []).map((f) => [f.original_name, f.error]));

          totalOk += (data.succeeded || []).length;
          totalFail += (data.failed || []).length;

          setFileItems((prev) =>
            prev.map((it) => {
              if (!batchIds.has(it.id)) return it;
              const okInfo = succeededMap.get(it.file.name);
              if (okInfo) {
                return { ...it, status: 'done', chunksCount: okInfo.total_chunks || 0, error: '' };
              }
              return {
                ...it,
                status: 'error',
                error: failedMap.get(it.file.name) || t('docstore.processError')
              };
            })
          );
        } catch (batchErr) {
          const errMsg = batchErr.response?.data?.message || batchErr.message || t('docstore.processError');
          totalFail += batch.length;
          setFileItems((prev) =>
            prev.map((it) => (batchIds.has(it.id) ? { ...it, status: 'error', error: errMsg } : it))
          );
        }

        setBatchProgress({ done: Math.min(pendingItems.length, start + batch.length), total: pendingItems.length });
      }

      if (totalFail === 0) {
        toast.success(
          pendingItems.length === 1
            ? t('docstore.processSuccess')
            : t('docstore.batchAllSuccess', { count: totalOk })
        );
        navigate(`/document-stores/${storeId}`);
      } else {
        toast.error(t('docstore.batchPartialSuccess', { ok: totalOk, fail: totalFail }));
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const hasFiles = fileItems.length > 0;
  const progressPct = batchProgress.total > 0 ? Math.round((batchProgress.done / batchProgress.total) * 100) : 0;

  return (
    <div className="flex h-[100dvh] bg-gray-50 dark:bg-[#131417] text-gray-900 dark:text-white overflow-hidden">
      <Sidebar />

      <main className="flex-1 overflow-y-auto custom-scrollbar p-6 pt-20 lg:p-8">
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gray-200 dark:border-[#2c2d34]">
            <div className="flex items-center gap-3">
              <button
                onClick={() => navigate(`/document-stores/${storeId}`)}
                className="p-2 rounded-xl bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] hover:bg-gray-100 dark:hover:bg-[#2a2b30]"
              >
                <ArrowLeft size={16} />
              </button>
              <div>
                <h1 className="text-xl font-bold">{t('docstore.loaderPageTitle')}</h1>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {t('docstore.loaderPageDesc')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handlePreview}
                disabled={isPreviewing || isProcessing || !hasFiles}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] hover:bg-gray-100 dark:hover:bg-[#2a2b30] text-sm font-semibold disabled:opacity-50"
              >
                {isPreviewing ? <Loader2 size={15} className="animate-spin" /> : <Eye size={15} className="text-blue-500" />}
                {t('docstore.previewChunksBtn')}
              </button>
              <button
                onClick={handleProcessAndSave}
                disabled={isProcessing || isPreviewing || !hasFiles}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
              >
                {isProcessing ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                {isProcessing
                  ? t('docstore.batchProgress', { done: batchProgress.done, total: batchProgress.total })
                  : `${t('docstore.processSaveBtn')}${fileItems.length > 1 ? ` (${fileItems.length})` : ''}`}
              </button>
            </div>
          </div>

          {isProcessing && batchProgress.total > 0 && (
            <div className="bg-white dark:bg-[#1e1f23] border border-emerald-500/30 rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-emerald-600 dark:text-emerald-400">
                  {t('docstore.batchProgress', { done: batchProgress.done, total: batchProgress.total })}
                </span>
                <span>{progressPct}%</span>
              </div>
              <div className="w-full h-2 bg-gray-200 dark:bg-[#2a2b32] rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4 space-y-5">
              <div className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#2e2f36] rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold flex items-center gap-2">
                    <Upload size={16} className="text-emerald-500" />
                    {t('docstore.step1Upload')}
                  </h2>
                  {hasFiles && !isProcessing && (
                    <button
                      type="button"
                      onClick={() => {
                        setFileItems([]);
                        setPreviewChunks([]);
                        setPreviewFileName('');
                      }}
                      className="text-xs text-red-500 hover:underline"
                    >
                      {t('docstore.clearAllFiles')}
                    </button>
                  )}
                </div>

                <div
                  onClick={() => !isProcessing && fileInputRef.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    if (!isProcessing) addFiles(e.dataTransfer.files);
                  }}
                  className={`border-2 border-dashed rounded-xl p-5 text-center cursor-pointer transition-colors bg-gray-50/70 dark:bg-[#16171b] ${
                    isDragging ? 'border-emerald-500 bg-emerald-50/40 dark:bg-emerald-500/10' : 'border-gray-300 dark:border-[#3a3b42] hover:border-emerald-500'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".pdf,.docx,.txt,.md,.csv"
                    className="hidden"
                    onChange={(e) => {
                      addFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <div className="flex flex-col items-center gap-1.5">
                    <Upload size={24} className="text-emerald-500" />
                    <span className="text-sm font-medium">
                      {hasFiles ? t('docstore.selectedFilesCount', { count: fileItems.length }) : t('docstore.clickToPickFile')}
                    </span>
                    <span className="text-xs text-gray-500">{t('docstore.allowedTypes')}</span>
                  </div>
                </div>

                {hasFiles && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] text-gray-500">{t('docstore.clickFileToPreview')}</p>
                    <div className="max-h-56 overflow-y-auto custom-scrollbar space-y-1.5 pr-1">
                      {fileItems.map((item, idx) => {
                        const isSelected = idx === activeIndex;
                        return (
                          <div
                            key={item.id}
                            onClick={() => setActiveIndex(idx)}
                            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition-colors ${
                              isSelected
                                ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-500/10'
                                : 'border-gray-200 dark:border-[#2e2f36] bg-gray-50/60 dark:bg-[#16171b] hover:border-gray-300 dark:hover:border-[#444]'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              {item.status === 'processing' ? (
                                <Loader2 size={14} className="animate-spin text-blue-500 shrink-0" />
                              ) : item.status === 'done' ? (
                                <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
                              ) : item.status === 'error' ? (
                                <AlertCircle size={14} className="text-red-500 shrink-0" />
                              ) : (
                                <FileText size={14} className="text-gray-400 shrink-0" />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="font-medium truncate" title={item.file.name}>{item.file.name}</div>
                                <div className="text-[10px] text-gray-500 truncate">
                                  {(item.file.size / 1024).toFixed(1)} KB
                                  {item.status === 'done' ? ` · ${item.chunksCount} ${t('docstore.chunkLabel').toLowerCase()}` : ''}
                                  {item.status === 'error' ? ` · ${item.error}` : ''}
                                </div>
                              </div>
                            </div>
                            {!isProcessing && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removeFileItem(idx);
                                }}
                                className="p-1 text-gray-400 hover:text-red-500 rounded shrink-0"
                              >
                                <X size={13} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#2e2f36] rounded-2xl p-5 space-y-4">
                <h2 className="text-sm font-bold flex items-center gap-2">
                  <Scissors size={16} className="text-blue-500" />
                  {t('docstore.step2Splitter')}
                </h2>

                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">
                    {t('docstore.splitterTypeLabel')}
                  </label>
                  <select
                    value={splitterType}
                    onChange={(e) => setSplitterType(e.target.value)}
                    disabled={isProcessing}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-[#131417] border border-gray-200 dark:border-[#333] text-sm outline-none focus:border-blue-500"
                  >
                    <option value="recursive">{t('docstore.splitterRecursive')}</option>
                    <option value="markdown">{t('docstore.splitterMarkdown')}</option>
                  </select>
                  <p className="text-[11px] text-gray-500 mt-1">
                    {splitterType === 'recursive' ? t('docstore.splitterRecursiveDesc') : t('docstore.splitterMarkdownDesc')}
                  </p>
                </div>

                {splitterType === 'markdown' && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">
                      {t('docstore.customSepLabel')}
                    </label>
                    <input
                      type="text"
                      value={customSeparator}
                      onChange={(e) => setCustomSeparator(e.target.value)}
                      disabled={isProcessing}
                      placeholder={t('docstore.customSepPlaceholder')}
                      className="w-full px-3.5 py-2 rounded-xl bg-gray-50 dark:bg-[#131417] border border-gray-200 dark:border-[#333] text-sm outline-none focus:border-blue-500"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">
                      {t('docstore.chunkSizeLabel')}
                    </label>
                    <input
                      type="number"
                      min={100}
                      max={8000}
                      value={chunkSize}
                      onChange={(e) => setChunkSize(Number(e.target.value))}
                      disabled={isProcessing}
                      className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#131417] border border-gray-200 dark:border-[#333] text-sm outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">
                      {t('docstore.chunkOverlapLabel')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={2000}
                      value={chunkOverlap}
                      onChange={(e) => setChunkOverlap(Number(e.target.value))}
                      disabled={isProcessing}
                      className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#131417] border border-gray-200 dark:border-[#333] text-sm outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">
                    {t('docstore.previewLimitLabel')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={previewLimit}
                    onChange={(e) => setPreviewLimit(Number(e.target.value))}
                    disabled={isProcessing}
                    className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#131417] border border-gray-200 dark:border-[#333] text-sm outline-none focus:border-blue-500"
                  />
                </div>
              </div>
            </div>

            <div className="lg:col-span-8 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    {t('docstore.previewResultHeader')}
                  </h2>
                  {previewFileName && (
                    <p className="text-xs text-blue-600 dark:text-blue-400 mt-0.5">
                      {t('docstore.previewingFile', { name: previewFileName })}
                    </p>
                  )}
                </div>
                {totalChunks > 0 && (
                  <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    {t('docstore.previewShowing', { shown: previewChunks.length, total: totalChunks, chars: totalChars.toLocaleString() })}
                  </span>
                )}
              </div>

              {isPreviewing ? (
                <div className="py-24 flex flex-col items-center justify-center gap-3 bg-white dark:bg-[#1e1f23] rounded-2xl border border-gray-200 dark:border-[#2e2f36]">
                  <Loader2 size={28} className="animate-spin text-blue-500" />
                  <span className="text-sm text-gray-500">{t('docstore.previewLoading')}</span>
                </div>
              ) : previewChunks.length === 0 ? (
                <div className="py-24 text-center bg-white dark:bg-[#1e1f23] rounded-2xl border border-dashed border-gray-300 dark:border-[#333] px-6">
                  <Scissors size={36} className="mx-auto text-gray-400 mb-3" />
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                    {t('docstore.previewEmpty')}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {previewChunks.map((chunk) => (
                    <div
                      key={chunk.chunk_no}
                      onClick={() => setExpandedChunk(chunk)}
                      className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#2e2f36] hover:border-blue-500 rounded-xl p-4 cursor-pointer transition-all h-56 flex flex-col justify-between overflow-hidden shadow-sm"
                    >
                      <div className="flex items-center justify-between text-xs mb-2 shrink-0">
                        <span className="font-bold text-blue-600 dark:text-blue-400">#{chunk.chunk_no}</span>
                        <span className="text-gray-400">{chunk.page_content?.length || 0} {t('docstore.charsUnit')}</span>
                      </div>
                      <p className="text-xs text-gray-700 dark:text-gray-300 whitespace-pre-wrap overflow-hidden line-clamp-[9] flex-1">
                        {chunk.page_content}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {expandedChunk && (
        <div className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setExpandedChunk(null)}>
          <div className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] rounded-2xl max-w-2xl w-full max-h-[80vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-200 dark:border-[#2e2f36]">
              <span className="font-bold text-sm">{t('docstore.chunkLabel')} #{expandedChunk.chunk_no} ({expandedChunk.page_content?.length || 0} {t('docstore.charsUnit')})</span>
              <button onClick={() => setExpandedChunk(null)} className="p-1.5 rounded-full hover:bg-gray-100 dark:hover:bg-white/10">
                <X size={16} />
              </button>
            </div>
            <div className="p-5 overflow-y-auto custom-scrollbar text-sm whitespace-pre-wrap text-gray-800 dark:text-gray-200">
              {expandedChunk.page_content}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default LoaderPreviewPage;
