import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import axiosClient from '../services/axiosClient';
import useGenerationStore from '../store/useGenerationStore';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { backgroundStreams, messageCache } from '../utils/chatCaches';
import { useChatFiles, getBase64 } from './useChatFiles';
import { useChatValidation } from './useChatValidation';
import { useChatHistory } from './useChatHistory';
import { createSSEHandlers, dispatchSSEEvent } from '../utils/sseHandlers';

const fetchWithAuthRetry = async (url, options = {}) => {
  const language = localStorage.getItem('language') || localStorage.getItem('i18nextLng') || 'en';
  const mergedOptions = {
    ...options,
    headers: {
      'Accept-Language': language,
      ...(options.headers || {})
    }
  };
  let response = await fetch(url, mergedOptions);
  if (response.status === 401) {
    const refreshRes = await fetch(`${import.meta.env.VITE_API_URL}/refresh-token`, {
      method: 'POST',
      credentials: 'include'
    });
    if (refreshRes.ok) {
      response = await fetch(url, mergedOptions);
    }
  }
  return response;
};

export const useChatStream = (
  sessionId,
  selectedModel,
  setSelectedModel,
  apiKeyChanged,
  setGroqModels,
  setGeminiModels,
  setOpenrouterModels,
  chatType = 'personal',
  activeGroup = null
) => {
  const navigate = useNavigate();
  const { t } = useTranslation();

  const [input, setInput] = useState('');
  const [messages, setMessages] = useState([]);
  const [localError, setLocalError] = useState('');
  const [editingIndex, setEditingIndex] = useState(null);
  const [editInput, setEditInput] = useState('');
  const [isReconnecting, setIsReconnecting] = useState(false);

  const currentSessionIdRef = useRef(sessionId);
  const [activeSessionId, setActiveSessionId] = useState(sessionId);
  const activeSessionIdRef = useRef(sessionId);
  const isReloadingRef = useRef(false);

  const {
    selectedFiles, setSelectedFiles, isDragging, handleDragOver, handleDragLeave, handleDrop, removeFile
  } = useChatFiles();

  const {
    providerStatus, isApiKeyMissing, setIsApiKeyMissing
  } = useChatValidation(apiKeyChanged, setGroqModels, setGeminiModels, setOpenrouterModels, setSelectedModel, chatType);

  const {
    chatPage, hasMoreMessages, isFetchingMore, loadMoreMessages
  } = useChatHistory(sessionId, messages, setMessages, isReloadingRef, currentSessionIdRef);

  const generatingSessions = useGenerationStore(state => state.generatingSessions);
  const isLoading = generatingSessions.has(activeSessionId)
    || generatingSessions.has(sessionId)
    || (!sessionId && generatingSessions.has('new'));

  useEffect(() => {
    currentSessionIdRef.current = sessionId;
    activeSessionIdRef.current = sessionId;
    setActiveSessionId(sessionId);

    setInput('');
    setSelectedFiles([]);

  }, [sessionId]);

  const isUnmountedRef = useRef(false);
  useEffect(() => {
    isUnmountedRef.current = false;
    return () => { isUnmountedRef.current = true; };
  }, []);

  useEffect(() => {
    const onChunkUpdated = (e) => {
      if (e.detail.sessionId === currentSessionIdRef.current) {
        setMessages(e.detail.messages);
      }
    };
    window.addEventListener('stream-chunk-updated', onChunkUpdated);
    return () => window.removeEventListener('stream-chunk-updated', onChunkUpdated);
  }, [setMessages]);

  const abortControllerRef = useRef(null);
  const readerRef = useRef(null);
  const textareaRef = useRef(null);
  const isStoppedRef = useRef(false);

  const handleStop = () => {
    isStoppedRef.current = true;

    const stopKey = activeSessionIdRef.current || sessionId || 'new';
    const currentController = useGenerationStore.getState().generatingSessions.get(stopKey);
    if (currentController) {
      currentController.abort();
    } else if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    if (readerRef.current) {
      readerRef.current.cancel().catch(() => { });
      readerRef.current = null;
    }

    useGenerationStore.getState().stopGeneration(stopKey);
    const targetSessionId = activeSessionIdRef.current;
    if (targetSessionId) {

      const currentMsgs = latestMessages.current;
      if (currentMsgs && currentMsgs.length > 0) {
        let updatedMsgs = [...currentMsgs];
        if (currentMsgs[currentMsgs.length - 1].role === 'ai') {
          const stopLabel = `\n\n${t('chat.generationStoppedByUser')}`;
          const truncatedContent = currentMsgs[currentMsgs.length - 1].content + stopLabel;

          updatedMsgs[updatedMsgs.length - 1] = {
            ...updatedMsgs[updatedMsgs.length - 1],
            content: truncatedContent
          };

          setMessages(updatedMsgs);

          setTimeout(async () => {
            try {
              await axiosClient.put(`/chat-sessions/${targetSessionId}/truncate-last-message`, {
                content: truncatedContent
              });
            } catch (error) {
              console.error('Error truncating AI message:', error);
            }
          }, 300);
        } else {
          const stopLabel = `*${t('chat.generationStoppedByUser')}*`;
          const newAiMessage = { role: 'ai', content: stopLabel };
          updatedMsgs = [...currentMsgs, newAiMessage];

          setMessages(updatedMsgs);

          (async () => {
            try {
              await axiosClient.put(`/chat-sessions/${targetSessionId}/truncate-last-message`, {
                content: stopLabel
              });
            } catch (error) {
              console.error('Error saving AI stop message:', error);
              toast.error('Lỗi đồng bộ dữ liệu: ' + error.message);
            }
          })();
        }

        messageCache.set(targetSessionId, updatedMsgs);
      }
    }
  };

  const handleSend = async (customMessage, isEdit = false, editIdx = null) => {
    const textToSend = typeof customMessage === 'string' ? customMessage : input;
    if ((!textToSend.trim() && selectedFiles.length === 0) || isLoading) return;

    let newSessionId = null;
    let isDetached = false;
    let isDone = false;
    let didAutoNavigate = false;

    const localStoppedRef = { current: false };
    isStoppedRef.current = false;
    const controller = new AbortController();

    controller.signal.addEventListener('abort', () => {
      localStoppedRef.current = true;
      if (!isStoppedRef.current) {
        isDetached = true;
      }
    });

    abortControllerRef.current = controller;
    const originalSessionId = sessionId;
    useGenerationStore.getState().addGeneration(originalSessionId || 'new', controller);

    if (chatType === 'internal' && !activeGroup?.id) {
      toast.error(t('ragNav.selectInternalGroupError'));
      useGenerationStore.getState().removeGeneration(originalSessionId || 'new');
      return;
    }

    if (isApiKeyMissing) {
      const userMsg = { role: 'user', content: typeof customMessage === 'string' ? customMessage : input };
      const isEnglish = /^[\x00-\x7F\s\p{P}]*$/u.test(userMsg.content.trim());
      const replyText = isEnglish
        ? 'No API key found. Please configure a free Groq, Gemini, or OpenRouter API key and try again.'
        : 'Chưa cấu hình API Key. Vui lòng nhập API Key miễn phí (Gemini, Groq hoặc OpenRouter) ở nút chọn Model và thử lại.';
      setMessages((prev) => [...prev, userMsg, { role: 'ai', content: replyText }]);
      setInput('');
      setSelectedFiles([]);
      useGenerationStore.getState().removeGeneration(originalSessionId || 'new');
      return;
    }

    let finalContent = textToSend.trim();
    let backendContent = textToSend.trim();

    if (selectedFiles.length > 0 && !isEdit) {
      let filesMarkdown = '';
      let backendMarkdown = '';
      for (const file of selectedFiles) {
        const safeName = file.name.replace(/[\\]/g, '_');
        if (file.type.startsWith('image/')) {
          const base64 = await getBase64(file);
          filesMarkdown += `![${safeName}](${base64})\n\n`;
          backendMarkdown += `[🖼️ Hình ảnh đính kèm: ${safeName}]\n\n`;
        } else {
          filesMarkdown += `[📎 File đính kèm: ${safeName}]\n\n`;
          backendMarkdown += `[📎 File đính kèm: ${safeName}]\n\n`;
        }
      }
      finalContent = finalContent ? `${filesMarkdown}${finalContent}` : filesMarkdown.trim();
      backendContent = backendContent ? `${backendMarkdown}${backendContent}` : backendMarkdown.trim();
    }

    const userMessage = { role: 'user', content: finalContent };

    let currentMessages = isEdit ? [...messages.slice(0, editIdx)] : [...messages];
    currentMessages.push(userMessage);
    setMessages([...currentMessages]);
    if (isEdit) {
      setEditingIndex(null);
    }

    setInput('');
    setSelectedFiles([]);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    setLocalError('');

    let streamTimeout;
    let isTimeout = false;

    try {
      const resetTimeout = () => {
        if (streamTimeout) clearTimeout(streamTimeout);
        streamTimeout = setTimeout(() => {
          isTimeout = true;
          controller.abort();
        }, 60000);
      };

      let fetchOptions = {
        method: 'POST',
        credentials: 'include',
        headers: {},
        signal: controller.signal
      };

      if (selectedFiles.length > 0 && !isEdit) {
        const formData = new FormData();
        const messageToSend = userMessage.content.replace(/!\[(.*?)\]\(data:image\/[^;]+;base64,[^\)]+\)/g, '[🖼️ Hình ảnh đính kèm: $1]');
        formData.append('message', messageToSend);
        formData.append('sessionId', sessionId || '');
        formData.append('model', selectedModel);
        formData.append('chatType', chatType);
        if (chatType === 'internal' && activeGroup?.id) {
          formData.append('groupId', activeGroup.id);
        }
        selectedFiles.forEach(f => formData.append('files', f));
        fetchOptions.body = formData;
      } else {
        fetchOptions.headers['Content-Type'] = 'application/json';
        fetchOptions.body = JSON.stringify({
          message: userMessage.content,
          sessionId: sessionId,
          model: selectedModel,
          chatType,
          groupId: chatType === 'internal' ? activeGroup?.id || null : null,
          ...(isEdit && { editIndex: editIdx })
        });
      }

      resetTimeout(); // Bắt đầu tính giờ chờ phản hồi đầu tiên
      const response = await fetchWithAuthRetry(`${import.meta.env.VITE_API_URL}/chat`, fetchOptions);

      if (!response.ok) {
        let errMsg = 'Server connection error';
        try {
          const errJson = await response.json();
          if (errJson && errJson.message) {
            errMsg = errJson.message;
          }
        } catch (_) {
          console.warn("Cannot parse JSON error response from server.");
        }
        throw new Error(errMsg);
      }

      const reader = response.body.getReader();
      readerRef.current = reader;
      const decoder = new TextDecoder('utf-8');
      let aiResponseText = '';
      let buffer = '';
      let isAiMessageAdded = false;
      isDone = false;

      const sseHandlers = createSSEHandlers({
        originalSessionId,
        newSessionIdRef: {
          get current() { return newSessionId; },
          set current(val) { newSessionId = val; }
        },
        currentMessages,
        aiTextRef: {
          get current() { return aiResponseText; },
          set current(val) { aiResponseText = val; }
        },
        isAiMessageAddedRef: {
          get current() { return isAiMessageAdded; },
          set current(val) { isAiMessageAdded = val; }
        },
        isStoppedRef: localStoppedRef,
        isDoneRef: {
          get current() { return isDone; },
          set current(val) { isDone = val; }
        },
        isUnmountedRef,
        currentSessionIdRef,
        setMessages,
        setActiveSessionId,
        backgroundStreams,
        onNewSession: (id, isActive) => {
          if (isActive) {
            activeSessionIdRef.current = id;
          }
          if (!sessionId) {
            useGenerationStore.getState().removeGeneration('new');
            useGenerationStore.getState().addGeneration(id, controller);
          }
          window.dispatchEvent(new CustomEvent('sessions-updated'));
        }
      });

      try {
        while (true) {
          const { done, value } = await reader.read();
          resetTimeout();

          if (done) {
            isDone = true;
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop();

          for (const line of lines) {
            if (line.startsWith('data: ')) {
              const dataStr = line.replace('data: ', '').trim();
              if (dataStr === '[DONE]') { isDone = true; break; }
              let parsed;
              try {
                parsed = JSON.parse(dataStr);
              } catch (e) {
                console.debug("Stream JSON parse error (Skipping):", e.message);
                continue;
              }

              if (parsed.type && parsed.data) {
                await dispatchSSEEvent(parsed.type, parsed.data, sseHandlers);
              } else {
                if (parsed.sessionId) {
                  await dispatchSSEEvent('session', { sessionId: parsed.sessionId }, sseHandlers);
                }
                if (parsed.chunk) {
                  await dispatchSSEEvent('chunk', { content: parsed.chunk }, sseHandlers);
                }
                if (parsed.error) {
                  await dispatchSSEEvent('error', { message: parsed.error }, sseHandlers);
                }
              }
            }
          }
          if (localStoppedRef.current || isDone) break;
        }
      } catch (readErr) {
        if (readErr.name !== 'AbortError' && readErr.message !== 'BodyStreamBuffer was aborted') {
          console.warn('Stream reader interrupted:', readErr.message);
          throw readErr;
        }
      } finally {
        readerRef.current = null;
      }

      didAutoNavigate = false;
      if (!isDetached && newSessionId && !sessionId && !isUnmountedRef.current && !currentSessionIdRef.current) {
        navigate(`/chat/${newSessionId}`);
        didAutoNavigate = true;
      }
    } catch (error) {
      if (isTimeout) {
        error = new Error('Yêu cầu mất quá nhiều thời gian để phản hồi (Timeout). Vui lòng thử lại.');
      } else if (error.name === 'AbortError' || error.message?.includes('aborted')) {
        return;
      }
      console.error("Error chatting:", error);

      const errorMsg = error.message || 'Đã xảy ra lỗi khi kết nối server.';

      currentMessages.push({ role: 'ai', content: `*(Lỗi: ${errorMsg})*` });
      const targetSessionId = newSessionId || originalSessionId || 'new';
      backgroundStreams.set(targetSessionId, currentMessages);

      const isActive = !isUnmountedRef.current && (currentSessionIdRef.current === originalSessionId || currentSessionIdRef.current === newSessionId);
      if (isActive) {
        setMessages([...currentMessages]);
      }
    } finally {
      if (streamTimeout) clearTimeout(streamTimeout);
      const finalTargetId = newSessionId || originalSessionId || 'new';

      if (finalTargetId) {
        if (!localStoppedRef.current && currentMessages && currentMessages.length > 0) {
          messageCache.set(finalTargetId, currentMessages);
        }

        backgroundStreams.delete(finalTargetId);
        useGenerationStore.getState().removeGeneration(finalTargetId);
      }

      const finalPath = window.location.pathname;
      const targetSessionId = newSessionId || originalSessionId;
      const isPathDetached = !didAutoNavigate && targetSessionId && finalPath !== `/chat/${targetSessionId}`;
      const shouldShowToast = isPathDetached;

      if (shouldShowToast && isDone) {
        toast.success(
          t('chat.generationComplete'),
          { duration: 7000, position: 'top-right', id: `gen-complete-${targetSessionId}` }
        );

        if (currentSessionIdRef.current === targetSessionId) {
          window.dispatchEvent(new CustomEvent('reload-messages', { detail: targetSessionId }));
        }
      }

      if (isDone) {
        window.dispatchEvent(new CustomEvent('sessions-updated'));
      }

      abortControllerRef.current = null;
    }
  };

  const handleReconnect = async (targetSessionId, initialMessages = null) => {
    const isAlreadyGenerating = useGenerationStore.getState().generatingSessions.has(targetSessionId);
    if (isAlreadyGenerating || !targetSessionId) {
      return;
    }

    isStoppedRef.current = false;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    useGenerationStore.getState().addGeneration(targetSessionId, controller);

    setIsReconnecting(true);
    await new Promise(resolve => setTimeout(resolve, 2000)); 

    controller.signal.addEventListener('abort', () => {
      if (!isStoppedRef.current) {
      }
    });

    const currentMessages = initialMessages ? [...initialMessages] : [...latestMessages.current];

    try {
      let fetchOptions = {
        method: 'GET',
        credentials: 'include',
        headers: {
          'Accept': 'text/event-stream'
        },
        signal: controller.signal
      };

      const response = await fetchWithAuthRetry(`${import.meta.env.VITE_API_URL}/chat/stream/${targetSessionId}`, fetchOptions);

      if (!response.ok) {
        throw new Error('Không thể kết nối lại luồng');
      }

      const reader = response.body.getReader();
      readerRef.current = reader;
      const decoder = new TextDecoder('utf-8');
      let aiResponseText = '';
      let isAiMessageAdded = false;
      let isDone = false;
      let buffer = '';
      let newSessionId = null;

      const sseHandlers = createSSEHandlers({
        originalSessionId: targetSessionId,
        newSessionIdRef: {
          get current() { return newSessionId; },
          set current(val) { newSessionId = val; }
        },
        currentMessages,
        aiTextRef: {
          get current() { return aiResponseText; },
          set current(val) { aiResponseText = val; }
        },
        isAiMessageAddedRef: {
          get current() { return isAiMessageAdded; },
          set current(val) { isAiMessageAdded = val; }
        },
        isStoppedRef,
        isDoneRef: {
          get current() { return isDone; },
          set current(val) { isDone = val; }
        },
        isUnmountedRef,
        currentSessionIdRef,
        setMessages,
        setActiveSessionId,
        setIsReconnecting,
        backgroundStreams,
        onNewSession: (id) => {
          activeSessionIdRef.current = id;
          window.dispatchEvent(new CustomEvent('sessions-updated'));
        }
      });

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            isDone = true;
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop();

          for (const line of lines) {
            if (line.startsWith('data: ')) {
              const dataStr = line.replace('data: ', '').trim();
              if (dataStr === '[DONE]') { isDone = true; break; }
              let parsed;
              try {
                parsed = JSON.parse(dataStr);
              } catch (e) {
                continue;
              }

              if (parsed.type && parsed.data) {
                await dispatchSSEEvent(parsed.type, parsed.data, sseHandlers);
              } else {
                if (parsed.sessionId) await dispatchSSEEvent('session', { sessionId: parsed.sessionId }, sseHandlers);
                if (parsed.chunk) await dispatchSSEEvent('chunk', { content: parsed.chunk }, sseHandlers);
                if (parsed.error) await dispatchSSEEvent('error', { message: parsed.error }, sseHandlers);
              }
            }
          }
          if (isStoppedRef.current || isDone) break;
        }
      } finally {
        readerRef.current = null;
      }
    } catch (error) {
      if (error.name !== 'AbortError' && !error.message?.includes('aborted')) {
        console.error('Error reconnecting:', error);
        window.dispatchEvent(new CustomEvent('reload-messages', { detail: targetSessionId }));
      }
    } finally {
      setIsReconnecting(false);
      if (targetSessionId) {
        if (!isStoppedRef.current && currentMessages && currentMessages.length > 0) {
          messageCache.set(targetSessionId, currentMessages);
        }
        backgroundStreams.delete(targetSessionId);
        useGenerationStore.getState().removeGeneration(targetSessionId);
      }
      abortControllerRef.current = null;
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const latestMessages = useRef(messages);
  const latestHandleSend = useRef(handleSend);

  useEffect(() => {
    latestMessages.current = messages;
    latestHandleSend.current = handleSend;
  }, [messages, handleSend]);

  useEffect(() => {
    const handleReconnectEvent = (e) => {
      const targetSessionId = e.detail.sessionId;
      const initialMessages = e.detail.messages;
      if (targetSessionId) {
        handleReconnect(targetSessionId, initialMessages);
      }
    };

    window.addEventListener('reconnect-stream', handleReconnectEvent);
    return () => window.removeEventListener('reconnect-stream', handleReconnectEvent);
  }, []);

  useEffect(() => {
    const handleRegenerateEvent = (e) => {
      const aiIndex = e.detail.index;
      const userIndex = aiIndex - 1;
      const currentMsgs = latestMessages.current;

      if (userIndex >= 0 && currentMsgs[userIndex] && currentMsgs[userIndex].role === 'user') {
        latestHandleSend.current(currentMsgs[userIndex].content, true, userIndex);
      }
    };

    window.addEventListener('regenerate-message', handleRegenerateEvent);
    return () => window.removeEventListener('regenerate-message', handleRegenerateEvent);
  }, []); 

  return {
    input, setInput,
    messages, setMessages,
    isLoading,
    isReconnecting,
    localError,
    selectedFiles, setSelectedFiles,
    editingIndex, setEditingIndex,
    editInput, setEditInput,
    providerStatus,
    isApiKeyMissing, setIsApiKeyMissing,
    isDragging,
    textareaRef,
    hasMoreMessages,
    isFetchingMore,
    loadMoreMessages,
    handleSend, handleStop, handleKeyDown,
    handleDragOver, handleDragLeave, handleDrop, removeFile
  };
};
