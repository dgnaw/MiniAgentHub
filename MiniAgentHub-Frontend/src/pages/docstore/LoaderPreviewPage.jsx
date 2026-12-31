import React, { useState, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Sidebar from '../../components/layout/Sidebar';
import axiosClient from '../../services/axiosClient';
import toast from 'react-hot-toast';
import { ArrowLeft, Upload, Eye, Save, Scissors, FileText, Loader2, X } from 'lucide-react';

const LoaderPreviewPage = () => {
  const { t } = useTranslation();
  const { storeId } = useParams();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);

  const [file, setFile] = useState(null);
  const [splitterType, setSplitterType] = useState('recursive');
  const [chunkSize, setChunkSize] = useState(1200);
  const [chunkOverlap, setChunkOverlap] = useState(200);
  const [customSeparator, setCustomSeparator] = useState('');
  const [previewLimit, setPreviewLimit] = useState(20);

  const [previewChunks, setPreviewChunks] = useState([]);
  const [totalChunks, setTotalChunks] = useState(0);
  const [totalChars, setTotalChars] = useState(0);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [expandedChunk, setExpandedChunk] = useState(null);

  const validateChunkParams = () => {
    const size = Number(chunkSize);
    const overlap = Number(chunkOverlap);
    if (!Number.isFinite(size) || size < 100 || size > 8000) {
      toast.error('Chunk Size phải nằm trong khoảng 100 đến 8000.');
      return false;
    }
    if (!Number.isFinite(overlap) || overlap < 0 || overlap >= size) {
      toast.error('Chunk Overlap phải >= 0 và nhỏ hơn Chunk Size.');
      return false;
    }
    return true;
  };

  const buildFormData = () => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('splitterType', splitterType);
    fd.append('chunkSize', String(chunkSize));
    fd.append('chunkOverlap', String(chunkOverlap));
    if (splitterType === 'markdown' && customSeparator.length > 0) {
      fd.append('customSeparator', customSeparator);
    }
    fd.append('previewLimit', String(Math.max(1, Math.min(100, Number(previewLimit) || 20))));
    return fd;
  };

  const handlePreview = async () => {
    if (!file) {
      toast.error(t('docstore.pickFilePreviewErr'));
      return;
    }
    if (!validateChunkParams()) return;
    setIsPreviewing(true);
    try {
      const res = await axiosClient.post(`/document-stores/${storeId}/loaders/preview`, buildFormData(), {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 60000
      });
      const data = res.data || {};
      setPreviewChunks(data.chunks || []);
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
    if (!file) {
      toast.error(t('docstore.pickFileSaveErr'));
      return;
    }
    if (!validateChunkParams()) return;
    setIsProcessing(true);
    try {
      await axiosClient.post(`/document-stores/${storeId}/loaders/process`, buildFormData(), {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 120000
      });
      toast.success(t('docstore.processSuccess'));
      navigate(`/document-stores/${storeId}`);
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || t('docstore.processError'));
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="flex h-screen bg-gray-50 dark:bg-[#131417] text-gray-900 dark:text-white overflow-hidden">
      <Sidebar />

      <main className="flex-1 overflow-y-auto p-6 pt-20 lg:p-8">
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
                disabled={isPreviewing || isProcessing || !file}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] hover:bg-gray-100 dark:hover:bg-[#2a2b30] text-sm font-semibold disabled:opacity-50"
              >
                {isPreviewing ? <Loader2 size={15} className="animate-spin" /> : <Eye size={15} className="text-blue-500" />}
                {t('docstore.previewChunksBtn')}
              </button>
              <button
                onClick={handleProcessAndSave}
                disabled={isProcessing || isPreviewing || !file}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
              >
                {isProcessing ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                {isProcessing ? t('docstore.processing') : t('docstore.processSaveBtn')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4 space-y-5">
              <div className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#2e2f36] rounded-2xl p-5 space-y-4">
                <h2 className="text-sm font-bold flex items-center gap-2">
                  <Upload size={16} className="text-emerald-500" />
                  {t('docstore.step1Upload')}
                </h2>
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-gray-300 dark:border-[#3a3b42] hover:border-emerald-500 rounded-xl p-5 text-center cursor-pointer transition-colors bg-gray-50/70 dark:bg-[#16171b]"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.docx,.txt,.md,.csv"
                    className="hidden"
                    onChange={(e) => {
                      const picked = e.target.files?.[0];
                      if (picked) {
                        setFile(picked);
                        setPreviewChunks([]);
                      }
                    }}
                  />
                  {file ? (
                    <div className="flex flex-col items-center gap-1.5">
                      <FileText size={26} className="text-emerald-500" />
                      <span className="text-sm font-semibold truncate max-w-full">{file.name}</span>
                      <span className="text-xs text-gray-500">{(file.size / 1024).toFixed(1)} KB — {t('docstore.clickToChangeFile')}</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1.5">
                      <Upload size={24} className="text-gray-400" />
                      <span className="text-sm font-medium">{t('docstore.clickToPickFile')}</span>
                      <span className="text-xs text-gray-500">{t('docstore.allowedTypes')}</span>
                    </div>
                  )}
                </div>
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
                    className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#131417] border border-gray-200 dark:border-[#333] text-sm outline-none focus:border-blue-500"
                  />
                </div>
              </div>
            </div>

            <div className="lg:col-span-8 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  {t('docstore.previewResultHeader')}
                </h2>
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
              <span className="font-bold text-sm">Chunk #{expandedChunk.chunk_no} ({expandedChunk.page_content?.length || 0} {t('docstore.charsUnit')})</span>
              <button onClick={() => setExpandedChunk(null)} className="p-1.5 rounded-full hover:bg-gray-100 dark:hover:bg-white/10">
                <X size={16} />
              </button>
            </div>
            <div className="p-5 overflow-y-auto text-sm whitespace-pre-wrap text-gray-800 dark:text-gray-200">
              {expandedChunk.page_content}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default LoaderPreviewPage;
