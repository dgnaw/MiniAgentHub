import React, { useState, useRef, useEffect, useMemo } from 'react';
import Sidebar from '../components/layout/Sidebar';
import { Sparkles, Code, AlertCircle, X, Paperclip, ArrowDown, Database, Building2, SquarePen } from 'lucide-react';
import useThemeStore from '../store/themeStore';
import useAuthStore from '../store/authStore';
import useChatModeStore from '../store/chatModeStore';
import { useTranslation } from 'react-i18next';
import { useParams, useNavigate } from 'react-router-dom';
import AiMessage from '../components/chat/AiMessage';
import ApiKeyModal from '../components/modals/ApiKeyModal';
import GroupDocumentStoresModal from '../components/modals/GroupDocumentStoresModal';
import ModelSelector from '../components/chat/ModelSelector';
import ChatInput from '../components/chat/ChatInput';
import UserMessage from '../components/chat/UserMessage';
import { useChatStream } from '../hooks/useChatStream';
import useGenerationStore from '../store/useGenerationStore';
import DocumentViewerPanel from '../components/chat/DocumentViewerPanel';

const Dashboard = () => {
  useThemeStore();
  const user = useAuthStore((state) => state.user);
  const permissions = useAuthStore((state) => state.permissions) || [];
  const canManageGroupStores = user?.role === 'Admin' || permissions.includes('DOCSTORE_CREATE') || permissions.includes('DOCSTORE_UPDATE') || permissions.includes('GROUP_U');
  const { t } = useTranslation();
  const { id: sessionId } = useParams();
  const navigate = useNavigate();

  const MODEL_DESC_KEY_MAP = useMemo(() => ({
    'gemini:gemini-flash-latest': 'modelDescs.gemini_flash_latest',
    'gemini:gemini-flash-lite-latest': 'modelDescs.gemini_flash_lite_latest',
    'gemini:gemini-3.1-flash-lite': 'modelDescs.gemini_31_flash_lite',
    'gemini:gemma-4-31b-it': 'modelDescs.gemma_4_31b',
    'openrouter:deepseek/deepseek-r1-0528:free': 'modelDescs.or_deepseek_r1',
    'openrouter:google/gemma-3-27b-it:free': 'modelDescs.or_gemma_3_27b',
    'openrouter:meta-llama/llama-3.3-70b-instruct:free': 'modelDescs.or_llama_33_70b',
    'openrouter:qwen/qwen3-235b-a22b:free': 'modelDescs.or_qwen_3_235b',
    'qwen/qwen3-32b': 'modelDescs.groq_qwen3_32b'
  }), []);

  const defaultGroqModels = useMemo(() => [
    { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B', desc: t('dashboard.modelLlama3370b') },
    { id: 'llama-3.1-8b-instant', name: 'Llama 3.1 8B', desc: t('dashboard.modelLlama318b') },
    { id: 'qwen/qwen3-32b', name: 'Qwen 3 32B', desc: t('modelDescs.groq_qwen3_32b') }
  ], [t]);

  const defaultGeminiModels = useMemo(() => [
    { id: 'gemini:gemini-flash-latest', name: 'Gemini Flash Latest', desc: t('modelDescs.gemini_flash_latest') },
    { id: 'gemini:gemini-flash-lite-latest', name: 'Gemini Flash-Lite Latest', desc: t('modelDescs.gemini_flash_lite_latest') },
    { id: 'gemini:gemini-3.1-flash-lite', name: 'Gemini 3.1 Flash Lite', desc: t('modelDescs.gemini_31_flash_lite') },
    { id: 'gemini:gemma-4-31b-it', name: 'Gemma 4 31B IT', desc: t('modelDescs.gemma_4_31b') }
  ], [t]);

  const defaultOpenRouterModels = useMemo(() => [
    { id: 'openrouter:deepseek/deepseek-r1-0528:free', name: 'DeepSeek R1 (Free)', desc: t('modelDescs.or_deepseek_r1') },
    { id: 'openrouter:google/gemma-3-27b-it:free', name: 'Gemma 3 27B (Free)', desc: t('modelDescs.or_gemma_3_27b') },
    { id: 'openrouter:meta-llama/llama-3.3-70b-instruct:free', name: 'Llama 3.3 70B (Free)', desc: t('modelDescs.or_llama_33_70b') },
    { id: 'openrouter:qwen/qwen3-235b-a22b:free', name: 'Qwen 3 235B (Free)', desc: t('modelDescs.or_qwen_3_235b') }
  ], [t]);

  const { chatType, activeGroup } = useChatModeStore();
  const [selectedModel, setSelectedModel] = useState('gemini:gemini-flash-latest');
  const [groqModels, setGroqModels] = useState(defaultGroqModels);
  const [geminiModels, setGeminiModels] = useState(defaultGeminiModels);
  const [openrouterModels, setOpenrouterModels] = useState(defaultOpenRouterModels);
  const [isDocModalOpen, setIsDocModalOpen] = useState(false);

  const localizeModels = (models, fallbackDefaults = []) =>
    models.map((m) => {
      const mappedKey = MODEL_DESC_KEY_MAP[m.id];
      if (mappedKey) return { ...m, desc: t(mappedKey) };

      const def = fallbackDefaults.find((d) => d.id === m.id);
      if (def) return { ...m, desc: def.desc };

      if (m.desc && m.desc.includes('Cung cấp bởi')) {
        const provider = m.desc.replace('Cung cấp bởi ', '');
        return { ...m, desc: t('dashboard.providedBy', { provider }) };
      }
      return m;
    });

  const displayGroqModels = useMemo(() => localizeModels(groqModels, defaultGroqModels), [groqModels, defaultGroqModels, t]);
  const displayGeminiModels = useMemo(() => localizeModels(geminiModels, defaultGeminiModels), [geminiModels, defaultGeminiModels, t]);
  const displayOpenRouterModels = useMemo(() => localizeModels(openrouterModels, defaultOpenRouterModels), [openrouterModels, defaultOpenRouterModels, t]);
  const [apiKeyChanged, setApiKeyChanged] = useState(0);
  const [apiKeyModalConfig, setApiKeyModalConfig] = useState({ isOpen: false, type: 'groq' });
  const [showModelDropdown, setShowModelDropdown] = useState(false);
  const [fullScreenImage, setFullScreenImage] = useState(null);
  const [viewedFile, setViewedFile] = useState(null);

  const generatingSessions = useGenerationStore((state) => state.generatingSessions);
  const isGeneratingBackground = sessionId && generatingSessions.has(sessionId);

  const messagesEndRef = useRef(null);

  const {
    input, setInput,
    messages, setMessages,
    isLoading,
    isReconnecting,
    localError,
    selectedFiles, setSelectedFiles,
    editingIndex, setEditingIndex,
    editInput, setEditInput,
    isApiKeyMissing, setIsApiKeyMissing,
    isDragging,
    textareaRef,
    hasMoreMessages,
    isFetchingMore,
    loadMoreMessages,
    handleSend, handleStop, handleKeyDown,
    handleDragOver, handleDragLeave, handleDrop, removeFile
  } = useChatStream(
    sessionId,
    selectedModel,
    setSelectedModel,
    apiKeyChanged,
    setGroqModels,
    setGeminiModels,
    setOpenrouterModels,
    chatType,
    activeGroup
  );

  const openApiKeyModal = (type) => {
    setApiKeyModalConfig({ isOpen: true, type });
  };

  const chatContainerRef = useRef(null);
  const [showScrollButton, setShowScrollButton] = useState(false);
  const isAutoScrollingRef = useRef(true);
  const prevMessagesLengthRef = useRef(messages.length);

  const handleScroll = (e) => {
    const { scrollTop, scrollHeight, clientHeight } = e.target;
    const isBottom = Math.ceil(scrollHeight - scrollTop - clientHeight) <= 15;
    
    if (isAutoScrollingRef.current !== isBottom) {
      isAutoScrollingRef.current = isBottom;
      setShowScrollButton(!isBottom);
    }
  };

  const scrollToBottom = () => {
    isAutoScrollingRef.current = true;
    setShowScrollButton(false);
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const prevLastMsgRef = useRef(null);

  useEffect(() => {
    const lastMsg = messages.length > 0 ? messages[messages.length - 1] : null;
    const lastMsgChanged = lastMsg && lastMsg !== prevLastMsgRef.current;
    const isNewMessage = messages.length > prevMessagesLengthRef.current && lastMsgChanged;
    const isUserMessage = isNewMessage && lastMsg?.role === 'user';
    
    if (isUserMessage) {
      isAutoScrollingRef.current = true;
      setShowScrollButton(false);
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 50);
    } else if (isAutoScrollingRef.current && lastMsgChanged) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
    }
    
    prevMessagesLengthRef.current = messages.length;
    prevLastMsgRef.current = lastMsg;
  }, [messages, isLoading]);

  return (
    <div
      className="flex h-[100dvh] bg-gray-50 dark:bg-[#131417] text-gray-900 dark:text-white font-sans overflow-hidden transition-colors relative"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <Sidebar />

      {isDragging && (
        <div className="absolute inset-0 z-[60] bg-blue-500/10 backdrop-blur-sm border-4 border-blue-500 border-dashed m-4 rounded-3xl flex items-center justify-center pointer-events-none transition-all duration-200">
          <div className="bg-white dark:bg-[#1e1f24] p-8 rounded-2xl shadow-2xl flex flex-col items-center">
            <Paperclip size={48} className="text-blue-500 mb-4 animate-bounce" />
            <h3 className="text-2xl font-bold text-gray-900 dark:text-white">{t('dashboard.dropFileTitle')}</h3>
            <p className="text-gray-500 mt-2">{t('dashboard.dropFileDesc')}</p>
          </div>
        </div>
      )}

      <main className="flex-1 flex flex-col relative overflow-hidden">
        <header className="flex items-center justify-between gap-3 p-4 pt-16 lg:p-6 lg:pt-6 shrink-0 z-10">
          <div className="flex items-center gap-2 min-w-0">
            {chatType === 'internal' && activeGroup ? (
              <>
                <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-sm font-semibold truncate">
                  <Building2 size={15} className="shrink-0" />
                  <span className="truncate">{t('ragNav.internalBadge', { name: activeGroup.name })}</span>
                </div>
                {canManageGroupStores && (
                  <button
                    onClick={() => setIsDocModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] hover:bg-gray-100 dark:hover:bg-[#2a2b30] text-gray-700 dark:text-gray-200 text-sm font-medium transition-colors shadow-sm dark:shadow-none shrink-0"
                  >
                    <Database size={15} className="text-emerald-500" />
                    <span>{t('ragNav.storesCount', { count: activeGroup.indexed_doc_count || 0 })}</span>
                  </button>
                )}
              </>
            ) : (
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200/70 dark:border-blue-500/20 text-blue-700 dark:text-blue-400 text-xs font-semibold">
                {t('ragNav.personalChat')}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(sessionId || messages.length > 0) && (
              <button
                onClick={() => {
                  setMessages([]);
                  setViewedFile(null);
                  navigate('/');
                }}
                title={t('dashboard.newChat')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-sm font-medium transition-colors shadow-sm dark:shadow-none shrink-0 border ${
                  chatType === 'internal' && activeGroup
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600'
                    : 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600'
                }`}
              >
                <SquarePen size={15} />
                <span className="hidden sm:inline">{t('dashboard.newChat')}</span>
              </button>
            )}

            <ModelSelector
              selectedModel={selectedModel}
              setSelectedModel={setSelectedModel}
              groqModels={displayGroqModels}
              geminiModels={displayGeminiModels}
              openrouterModels={displayOpenRouterModels}
              showModelDropdown={showModelDropdown}
              setShowModelDropdown={setShowModelDropdown}
              openApiKeyModal={openApiKeyModal}
            />
          </div>
        </header>

        {messages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-start md:justify-center pt-10 md:pt-0 px-6 md:px-8 pb-48 md:pb-32 overflow-y-auto">
            <div className="text-center mb-8 md:mb-12 px-4 md:px-0">
              {chatType === 'internal' && activeGroup ? (
                <>
                  <h2 className="text-3xl md:text-4xl font-bold mb-3 md:mb-4 text-emerald-600 dark:text-emerald-400">
                    {t('ragNav.ragTitle', { name: activeGroup.name })}
                  </h2>
                  <p className="text-gray-500 dark:text-gray-400 text-base md:text-lg max-w-xl mx-auto">
                    {t('ragNav.ragSubtitle', { count: activeGroup.indexed_doc_count || 0 })}
                  </p>
                  {canManageGroupStores && (
                    <button
                      onClick={() => setIsDocModalOpen(true)}
                      className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium shadow-md transition-colors"
                    >
                      <Database size={16} />
                      {t('ragNav.attachStoresBtn')}
                    </button>
                  )}
                </>
              ) : (
                <>
                  <h2 className="text-3xl md:text-5xl font-bold mb-3 md:mb-4 text-blue-600 dark:text-[#d1e5fb]">
                    {t('dashboard.greeting', { name: user?.full_name || 'User' })}
                  </h2>
                  <p className="text-gray-500 dark:text-gray-400 text-lg">{t('dashboard.subtitle')}</p>
                </>
              )}
            </div>
            <div className="hidden md:grid md:grid-cols-2 gap-4 w-full max-w-3xl">
              <div
                onClick={() => handleSend(`${t('dashboard.card1Title')}: ${t('dashboard.card1Desc')}`)}
                className="bg-white dark:bg-[#1e1f24] hover:bg-blue-50/50 dark:hover:bg-[#25272d] border border-gray-200 dark:border-[#2a2b30] shadow-sm dark:shadow-none p-6 rounded-2xl cursor-pointer transition-colors group"
              >
                <Sparkles className="text-blue-500 dark:text-blue-400 mb-4" size={24} />
                <h3 className="text-gray-800 dark:text-gray-200 font-semibold text-lg mb-2 group-hover:text-blue-600 dark:group-hover:text-white transition-colors">{t('dashboard.card1Title')}</h3>
                <p className="text-gray-500 text-sm">{t('dashboard.card1Desc')}</p>
              </div>
              <div
                onClick={() => handleSend(`${t('dashboard.card2Title')}: ${t('dashboard.card2Desc')}`)}
                className="bg-white dark:bg-[#1e1f24] hover:bg-blue-50/50 dark:hover:bg-[#25272d] border border-gray-200 dark:border-[#2a2b30] shadow-sm dark:shadow-none p-6 rounded-2xl cursor-pointer transition-colors group"
              >
                <Code className="text-blue-500 dark:text-blue-400 mb-4" size={24} />
                <h3 className="text-gray-800 dark:text-gray-200 font-semibold text-lg mb-2 group-hover:text-blue-600 dark:group-hover:text-white transition-colors">{t('dashboard.card2Title')}</h3>
                <p className="text-gray-500 text-sm">{t('dashboard.card2Desc')}</p>
              </div>
            </div>
          </div>
        ) : (
          <div 
            className="flex-1 overflow-y-auto px-4 py-6 md:px-8 pb-32 flex flex-col space-y-6 min-h-0"
            onScroll={handleScroll}
            ref={chatContainerRef}
          >
            <div className="max-w-3xl w-full mx-auto flex flex-col space-y-6">
              {hasMoreMessages && (
                <div className="flex justify-center mt-2 mb-2">
                  <button
                    onClick={loadMoreMessages}
                    disabled={isFetchingMore}
                    className="text-xs font-medium bg-white hover:bg-gray-100 dark:bg-[#1e1f24] dark:hover:bg-[#25272d] border border-gray-200 dark:border-[#2a2b30] text-gray-600 dark:text-gray-400 px-4 py-1.5 rounded-full shadow-sm transition-colors disabled:opacity-50 flex items-center gap-2"
                  >
                    {isFetchingMore ? (
                      <>
                        <div className="w-3 h-3 border-2 border-gray-400 border-t-transparent rounded-full animate-spin"></div>
                        Đang tải...
                      </>
                    ) : (
                      'Tải thêm tin nhắn cũ'
                    )}
                  </button>
                </div>
              )}
              {messages.map((msg, index) => (
                <div key={index} className={`flex flex-col w-full group ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                  {msg.role === 'user' ? (
                    <UserMessage
                      msg={msg}
                      index={index}
                      editingIndex={editingIndex}
                      setEditingIndex={setEditingIndex}
                      editInput={editInput}
                      setEditInput={setEditInput}
                      handleSend={handleSend}
                      setFullScreenImage={setFullScreenImage}
                      setViewedFile={setViewedFile}
                    />
                  ) : (
                    <AiMessage content={msg.content} index={index} setViewedFile={setViewedFile} />
                  )}
                </div>
              ))}
              {isReconnecting && (
                <div className="flex flex-col items-start animate-in fade-in slide-in-from-bottom-3 duration-300">
                  <div className="max-w-[85%] md:max-w-[75%] rounded-2xl px-5 py-3.5 text-[15px] bg-white dark:bg-[#1e1f24] text-gray-800 dark:text-gray-200 border border-gray-200 dark:border-[#2a2b30] rounded-bl-sm flex items-center gap-3">
                    <svg className="w-4 h-4 text-amber-500 animate-spin" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
                    </svg>
                    <span className="text-sm font-medium text-amber-600 dark:text-amber-400">
                      {t('dashboard.reconnectingSession')}
                    </span>
                    <div className="flex items-center gap-1 ml-1">
                      <span className="w-1.5 h-1.5 bg-amber-500/80 rounded-full animate-bounce"></span>
                      <span className="w-1.5 h-1.5 bg-amber-500/80 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></span>
                      <span className="w-1.5 h-1.5 bg-amber-500/80 rounded-full animate-bounce" style={{ animationDelay: '0.4s' }}></span>
                    </div>
                  </div>
                </div>
              )}
              {(isLoading || isGeneratingBackground) && !isReconnecting && (!messages.length || messages[messages.length - 1].role !== 'ai') && (
                <div className="flex flex-col items-start">
                  <div className="max-w-[85%] md:max-w-[75%] rounded-2xl px-5 py-3.5 text-[15px] bg-white dark:bg-[#1e1f24] text-gray-800 dark:text-gray-200 border border-gray-200 dark:border-[#2a2b30] rounded-bl-sm flex items-center gap-3">
                    <Sparkles size={16} className="text-blue-500 animate-pulse" />
                    <span className="text-sm font-medium text-transparent bg-clip-text bg-gradient-to-r from-blue-500 to-purple-500 animate-pulse">
                      {chatType === 'internal' ? t('ragNav.queryingRag') : t('dashboard.thinking')}
                    </span>
                    <div className="flex items-center gap-1 ml-1 mt-1">
                      <span className="w-1.5 h-1.5 bg-blue-500/80 rounded-full animate-bounce"></span>
                      <span className="w-1.5 h-1.5 bg-blue-500/80 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></span>
                      <span className="w-1.5 h-1.5 bg-blue-500/80 rounded-full animate-bounce" style={{ animationDelay: '0.4s' }}></span>
                    </div>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          </div>
        )}

        <div className="absolute bottom-0 w-full p-4 md:p-6 flex flex-col items-center bg-gradient-to-t from-gray-50 via-gray-50 dark:from-[#131417] dark:via-[#131417] to-transparent">
          {showScrollButton && (
            <button
              onClick={scrollToBottom}
              className="absolute -top-4 md:-top-6 bg-white/90 dark:bg-[#1e1f24]/90 backdrop-blur-sm text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-[#2a2b30] p-2 rounded-full shadow-lg hover:bg-gray-50 dark:hover:bg-[#2a2b30] transition-all z-20 animate-in fade-in slide-in-from-bottom-5"
            >
              <ArrowDown size={20} />
            </button>
          )}

          {localError && (
            <div className="mb-4 bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 px-4 py-2 rounded-lg border border-red-200 dark:border-red-500/20 text-sm flex items-center gap-2 shadow-sm animate-pulse">
              <AlertCircle size={16} />
              {localError}
            </div>
          )}

          <ChatInput
            input={input}
            setInput={setInput}
            handleSend={handleSend}
            handleStop={handleStop}
            handleKeyDown={handleKeyDown}
            isLoading={isLoading}
            selectedFiles={selectedFiles}
            removeFile={removeFile}
            setSelectedFiles={setSelectedFiles}
            textareaRef={textareaRef}
            setFullScreenImage={setFullScreenImage}
          />

          <p className="mt-4 text-[11px] text-gray-600 font-mono tracking-wide">
            {t('dashboard.footerNote')}
          </p>
        </div>
      </main>

      {viewedFile && (
        <aside className="fixed inset-0 lg:static lg:w-[35vw] lg:min-w-[300px] lg:max-w-[600px] h-full flex-shrink-0 z-[60] lg:z-[40]">
           <DocumentViewerPanel fileInfo={viewedFile} onClose={() => setViewedFile(null)} />
        </aside>
      )}

      {fullScreenImage && (
        <div
          className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 cursor-zoom-out animate-in fade-in duration-200"
          onClick={() => setFullScreenImage(null)}
        >
          <button
            className="absolute top-4 right-4 bg-white/10 hover:bg-white/20 text-white rounded-full p-2 transition-colors"
            onClick={(e) => { e.stopPropagation(); setFullScreenImage(null); }}
          >
            <X size={24} />
          </button>
          <img
            src={fullScreenImage}
            alt="Full screen"
            className="max-w-full max-h-full object-contain rounded-lg shadow-2xl cursor-default animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      <ApiKeyModal
        isOpen={apiKeyModalConfig.isOpen}
        type={apiKeyModalConfig.type}
        user={user}
        onClose={() => setApiKeyModalConfig({ isOpen: false, type: 'groq' })}
        onSuccess={() => setApiKeyChanged(prev => prev + 1)}
      />

      <GroupDocumentStoresModal
        isOpen={isDocModalOpen}
        group={activeGroup}
        onClose={() => setIsDocModalOpen(false)}
        onSaved={() => window.dispatchEvent(new CustomEvent('groups-updated'))}
      />
    </div>
  );
};

export default Dashboard;