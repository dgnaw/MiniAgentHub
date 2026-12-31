import React, { useState, useEffect, useRef } from 'react';
import { ChevronDown, ChevronLeft, Settings, Sparkles, Globe } from 'lucide-react';
import groqLogo from '../../assets/groq.webp';
import { useTranslation } from 'react-i18next';

const ModelSelector = ({
  selectedModel,
  setSelectedModel,
  groqModels = [],
  geminiModels = [],
  openrouterModels = [],
  showModelDropdown,
  setShowModelDropdown,
  openApiKeyModal
}) => {
  const { t } = useTranslation();
  const [openProvider, setOpenProvider] = useState(null);
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShowModelDropdown(false);
        setOpenProvider(null);
      }
    };
    if (showModelDropdown) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showModelDropdown, setShowModelDropdown]);

  const allModels = [...groqModels, ...geminiModels, ...openrouterModels];
  const currentModelObj = allModels.find((m) => m.id === selectedModel);

  const getFallbackLabel = () => {
    if (selectedModel?.startsWith('gemini:')) return 'Gemini';
    if (selectedModel?.startsWith('openrouter:')) return 'OpenRouter';
    return 'Groq';
  };

  const renderBadgeIcon = () => {
    if (selectedModel?.startsWith('gemini:')) {
      return <Sparkles size={15} className="text-emerald-500 shrink-0" />;
    }
    if (selectedModel?.startsWith('openrouter:')) {
      return <Globe size={15} className="text-purple-500 shrink-0" />;
    }
    return <img src={groqLogo} alt="Groq" className="h-4 w-4 object-contain shrink-0" />;
  };

  const providers = [
    {
      key: 'gemini',
      title: t('providers.geminiTitle'),
      subtitle: t('providers.geminiSubtitle'),
      colorClass: 'text-emerald-600 dark:text-emerald-400',
      hoverText: 'hover:text-emerald-500',
      icon: <Sparkles size={14} className="text-emerald-500" />,
      models: geminiModels
    },
    {
      key: 'groq',
      title: t('providers.groqTitle'),
      subtitle: t('dashboard.generalChatModels'),
      colorClass: 'text-blue-600 dark:text-blue-400',
      hoverText: 'hover:text-blue-500',
      icon: <img src={groqLogo} alt="Groq" className="h-3.5 w-3.5 object-contain" />,
      models: groqModels
    },
    {
      key: 'openrouter',
      title: t('providers.openrouterTitle'),
      subtitle: t('providers.openrouterSubtitle'),
      colorClass: 'text-purple-600 dark:text-purple-400',
      hoverText: 'hover:text-purple-500',
      icon: <Globe size={14} className="text-purple-500" />,
      models: openrouterModels
    }
  ];

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        onClick={() => setShowModelDropdown(!showModelDropdown)}
        className="flex items-center gap-2 bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] hover:bg-gray-100 dark:hover:bg-[#2a2b30] text-gray-700 dark:text-gray-300 shadow-sm dark:shadow-none px-4 py-2 rounded-full text-sm font-medium transition-colors"
      >
        {renderBadgeIcon()}
        <span className="truncate max-w-[140px] sm:max-w-none">
          {currentModelObj?.name || getFallbackLabel()}
        </span>
        <ChevronDown size={16} className="text-gray-400" />
      </button>

      {showModelDropdown && (
        <div className="absolute right-0 mt-2 w-64 bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] rounded-xl shadow-lg z-[80]">
          {providers.map((provider, idx) => (
            <div
              key={provider.key}
              className={`group relative ${idx > 0 ? 'border-t border-gray-100 dark:border-[#333]' : ''}`}
            >
              <div
                className={`px-4 py-3 hover:bg-gray-50 dark:hover:bg-[#2a2b30] cursor-pointer text-sm text-gray-700 dark:text-gray-300 transition-colors flex items-center justify-between ${idx === 0 ? 'rounded-t-xl' : ''} ${idx === providers.length - 1 ? 'rounded-b-xl' : ''}`}
                onClick={() => setOpenProvider(openProvider === provider.key ? null : provider.key)}
              >
                <div className="flex-1 min-w-0">
                  <div className={`font-medium ${provider.colorClass} mb-0.5 flex items-center gap-1.5`}>
                    {provider.icon}
                    <span className="truncate">{provider.title}</span>
                  </div>
                  <div className="text-xs text-gray-500 truncate">{provider.subtitle}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 pl-2">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      openApiKeyModal(provider.key);
                    }}
                    title={t('dashboard.setApiKey')}
                    className={`p-1 hover:bg-gray-200 dark:hover:bg-white/10 rounded transition-colors text-gray-400 ${provider.hoverText}`}
                  >
                    <Settings size={14} />
                  </button>
                  <ChevronLeft size={16} className="text-gray-400" />
                </div>
              </div>

              <div
                className={`absolute ${openProvider === provider.key ? 'block' : 'hidden md:group-hover:block'} right-0 top-full mt-2 md:mt-0 md:top-0 md:right-[calc(100%+8px)] w-64 bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] rounded-xl shadow-lg py-1 z-[90] max-h-80 overflow-y-auto custom-scrollbar`}
              >
                {provider.models.length > 0 ? (
                  provider.models.map((model) => (
                    <div
                      key={model.id}
                      onClick={() => {
                        setSelectedModel(model.id);
                        setShowModelDropdown(false);
                        setOpenProvider(null);
                      }}
                      className={`px-4 py-2.5 hover:bg-gray-50 dark:hover:bg-[#2a2b30] cursor-pointer text-sm transition-colors ${selectedModel === model.id ? 'bg-blue-50/50 dark:bg-blue-900/10' : ''}`}
                    >
                      <div className={`font-medium ${selectedModel === model.id ? provider.colorClass : 'text-gray-700 dark:text-gray-300'}`}>
                        {model.name}
                      </div>
                      <div className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5 leading-snug">
                        {model.desc}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="px-4 py-3 text-center space-y-2">
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {t('providers.apiKeyNotConfigured', { provider: provider.title })}
                    </p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowModelDropdown(false);
                        setOpenProvider(null);
                        openApiKeyModal(provider.key);
                      }}
                      className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      {t('dashboard.setApiKey')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ModelSelector;
