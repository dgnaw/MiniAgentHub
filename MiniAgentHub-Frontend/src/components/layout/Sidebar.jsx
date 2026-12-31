import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import useAuthStore from '../../store/authStore';
import useSidebarStore from '../../store/sidebarStore';
import useGenerationStore from '../../store/useGenerationStore';
import useChatModeStore from '../../store/chatModeStore';
import { MessageSquare, Settings, Users, User, LogOut, MoreVertical, Pencil, Trash2, Check, X, Menu, PanelLeftClose, PanelLeftOpen, Share2, Copy, ChevronDown, ChevronRight, Download, Clock, Loader2, Database, Building2, ShieldCheck } from 'lucide-react';
import { useNavigate, useLocation, useParams } from 'react-router-dom';
import axiosClient from '../../services/axiosClient';
import useThemeStore from '../../store/themeStore';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import ConfirmModal from '../modals/ConfirmModal';
import html2canvas from 'html2canvas';
import ExportModal from '../modals/ExportModal';

function Sidebar() {
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const role = useAuthStore((state) => state.role);
  const permissions = useAuthStore((state) => state.permissions) || [];
  const { isCollapsed, toggleSidebar } = useSidebarStore();
  const generatingSessions = useGenerationStore((state) => state.generatingSessions);
  const { chatType, activeGroup, myGroups, setPersonalMode, setInternalGroup, setMyGroups } = useChatModeStore();
  const [isInternalExpanded, setIsInternalExpanded] = useState(true);
  const [isAdminExpanded, setIsAdminExpanded] = useState(true);

  const navigate = useNavigate();
  const location = useLocation();
  const { id: currentSessionId } = useParams();
  const { t } = useTranslation();
  
  useThemeStore();

  const [isInGroup, setIsInGroup] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const [activeMenuId, setActiveMenuId] = useState(null);
  const [menuPosition, setMenuPosition] = useState({ top: 0, left: 0 });
  const [editingSessionId, setEditingSessionId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  
  const [exportConfig, setExportConfig] = useState({ isOpen: false, session: null });
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [confirmConfig, setConfirmConfig] = useState({ isOpen: false, type: '', data: null });
  const [shareSessionId, setShareSessionId] = useState(null);
  const [isHistoryExpanded, setIsHistoryExpanded] = useState(true);
  const [showCollapsedHistory, setShowCollapsedHistory] = useState(false);
  const [collapsedHistoryPos, setCollapsedHistoryPos] = useState({ top: 0, left: 0 });

  useEffect(() => {
    const handleClickOutside = () => {
      setActiveMenuId(null);
      setShowCollapsedHistory(false);
    };
    const handleSessionsCleared = () => setSessions([]);
    
    document.addEventListener('click', handleClickOutside);
    window.addEventListener('sessions-cleared', handleSessionsCleared);
    
    return () => {
      document.removeEventListener('click', handleClickOutside);
      window.removeEventListener('sessions-cleared', handleSessionsCleared);
    };
  }, []);

  const fetchMyGroups = async () => {
    try {
      const res = await axiosClient.get('/groups/my-groups');
      const list = res.data || [];
      setMyGroups(list);
    } catch (error) {
      console.error('Error fetching my internal groups:', error);
    }
  };

  const fetchSessions = async (reset = false) => {
    try {
      const targetPage = reset ? 1 : page;
      if (reset) setIsLoadingMore(false);
      
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: '20',
        chatType: chatType || 'personal',
        _t: String(Date.now())
      });
      if (chatType === 'internal' && activeGroup?.id) {
        params.set('groupId', activeGroup.id);
      }

      const res = await axiosClient.get(`/chat-sessions?${params.toString()}`);
      const data = res.data || (Array.isArray(res) ? res : []);
      const totalPages = res.totalPages || 1;
      
      if (reset) {
        setSessions(data);
        setPage(1);
        setHasMore(totalPages > 1);
      } else {
        setSessions(prev => {
           const newSessions = [...prev, ...data];
           return newSessions.filter((s, index, self) => index === self.findIndex(t => t.id === s.id));
        });
        setHasMore(targetPage < totalPages);
      }
    } catch (error) {
      console.error("Error fetching chat list:", error);
    }
  };

  useEffect(() => {
    if (page > 1) {
      fetchSessions(false).finally(() => setIsLoadingMore(false));
    }
  }, [page]);

  useEffect(() => {
    if (user?.id) {
      fetchSessions(true);
    }
    
    const handleUpdate = () => fetchSessions(true);
    window.addEventListener('sessions-updated', handleUpdate);
    return () => window.removeEventListener('sessions-updated', handleUpdate);
  }, [user, chatType, activeGroup?.id]);

  useEffect(() => {
    if (user?.id) {
      fetchMyGroups();
    }
    const handleGroupsUpdate = () => fetchMyGroups();
    window.addEventListener('groups-updated', handleGroupsUpdate);
    return () => window.removeEventListener('groups-updated', handleGroupsUpdate);
  }, [user?.id]);

  useEffect(() => {
    const checkUserGroups = async () => {
      try {
        const response = await axiosClient.get(`/users/${user.id}`);
        
        const responseData = response.data || response; 
        
        const userData = responseData.user || responseData;
        const permissionsFromServer = responseData.permissions || [];

        useAuthStore.setState(state => {
          const currentRoleFromServer = userData.Role?.name || userData.role || (userData.role_id === 1 ? 'Admin' : 'User');
          const updatedUser = {
            ...state.user,
            email: userData.email,
            full_name: userData.full_name,
            phone: userData.phone,
            address: userData.address,
            role_id: userData.role_id,
            role: currentRoleFromServer
          };

          const isUserChanged = JSON.stringify(state.user) !== JSON.stringify(updatedUser);
          
          const statePermsSorted = [...(state.permissions || [])].sort();
          const serverPermsSorted = [...permissionsFromServer].sort();
          const isPermissionsChanged = JSON.stringify(statePermsSorted) !== JSON.stringify(serverPermsSorted);

          if (isUserChanged || isPermissionsChanged) {
            const isRoleChanged = state.user?.role !== currentRoleFromServer;
            if (isRoleChanged && state.user?.role === 'Admin' && currentRoleFromServer !== 'Admin') {
               setTimeout(() => {
                  toast.error(t('sidebar.roleChanged'));
                  logout();
                  navigate('/login');
               }, 300);
               return state;
            }
            return { 
              user: updatedUser,
              permissions: permissionsFromServer
            };
          }
          return state;
        });

        const userGroups = userData.Groups || userData.groups || [];
        
        if (userGroups.length > 0) {
          setIsInGroup(true);
        } else {
          setIsInGroup(false);
        }
      } catch (error) {
        console.error("Error checking user groups:", error);
      }
    };

    if (user?.id) {
      checkUserGroups();
    }
  }, [user?.id]);

  useEffect(() => {
    if (shareSessionId) {
      axiosClient.put(`/chat-sessions/${shareSessionId}/share`).catch(err => {
        console.error("Error enabling public mode for chat:", err);
      });
    }
  }, [shareSessionId]);

  const handleLogout = () => {
    setConfirmConfig({ isOpen: true, type: 'logout', data: null });
  };

  const getNavClass = (path, compact = false) => {
    const isActive = location.pathname === path;
    const baseClass = isActive 
      ? "bg-blue-50 dark:bg-[#1a233a] text-blue-600 dark:text-blue-400"
      : "text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-[#1a1a1a] hover:text-gray-900 dark:hover:text-gray-200";
    return `flex items-center gap-3 ${isCollapsed ? 'lg:justify-center lg:gap-0 lg:px-0 px-3' : 'px-3'} w-full ${compact ? 'py-2' : 'py-2.5'} rounded-lg cursor-pointer transition-colors ${baseClass}`;
  };

  const handleDeleteSession = async (e, sessionId) => {
    e.stopPropagation();
    setActiveMenuId(null);
    setConfirmConfig({ isOpen: true, type: 'deleteSession', data: sessionId });
  };

  const executeConfirm = async () => {
    if (confirmConfig.type === 'logout') {
      try {
        await axiosClient.post('/logout');
      } catch (error) {
        console.error('Error logging out:', error);
      } finally {
        logout(); 
        navigate('/login');
        setConfirmConfig({ isOpen: false, type: '', data: null });
      }
    } else if (confirmConfig.type === 'deleteSession') {
      const sessionId = confirmConfig.data;
      try {
        await axiosClient.delete(`/chat-sessions/${sessionId}`);
        setSessions(prev => prev.filter(s => s.id !== sessionId));
        toast.success(t('sidebar.deleteSessionSuccess'));
        if (location.pathname === `/chat/${sessionId}`) {
          navigate('/');
        }
      } catch (error) {
        console.error('Error deleting session:', error);
        toast.error(t('sidebar.deleteSessionError'));
      } finally {
        setConfirmConfig({ isOpen: false, type: '', data: null });
      }
    }
  };

  const handleStartEdit = (e, session) => {
    e.stopPropagation();
    setActiveMenuId(null);
    setEditingSessionId(session.id);
    setEditTitle(session.title);
  };

  const handleSaveEdit = async (e, sessionId) => {
    e.stopPropagation();
    if (!editTitle.trim()) return;
    try {
      await axiosClient.put(`/chat-sessions/${sessionId}`, { title: editTitle.trim() });
      setSessions(prev => prev.map(s => s.id === sessionId ? { ...s, title: editTitle.trim() } : s));
      setEditingSessionId(null);
      toast.success(t('sidebar.renameSessionSuccess'));
    } catch (error) {
      console.error('Error renaming:', error);
      toast.error(t('sidebar.renameSessionError'));
    }
  };

  const handleCancelEdit = (e) => {
    e.stopPropagation();
    setEditingSessionId(null);
  };

  const handleExportSession = (e, session) => {
    e.stopPropagation();
    setActiveMenuId(null);
    setExportConfig({ isOpen: true, session: session });
  };



  return (
    <>
      {/* Mobile Top Header Bar */}
      <div className="lg:hidden fixed top-0 left-0 right-0 h-14 bg-white/90 dark:bg-[#131417]/90 backdrop-blur-md border-b border-gray-200 dark:border-[#26272b] z-30 flex items-center justify-between px-4 shadow-sm">
        <div className="flex items-center">
          <button onClick={() => setIsMobileOpen(true)} className="p-2 -ml-2 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-[#26272b] rounded-lg transition-colors">
            <Menu size={22} />
          </button>
          <span className="font-bold text-gray-900 dark:text-white ml-2 tracking-wide">Agent Hub</span>
        </div>
      </div>

      {/* Overlay tối mờ khi mở Sidebar trên Mobile */}
      {isMobileOpen && (
        <div className="lg:hidden fixed inset-0 bg-black/60 backdrop-blur-sm z-40" onClick={() => setIsMobileOpen(false)} />
      )}

      <div className={`fixed inset-y-0 left-0 z-50 transform ${isMobileOpen ? 'translate-x-0' : '-translate-x-full'} lg:relative lg:translate-x-0 transition-all duration-300 ${isCollapsed ? 'w-80 lg:w-20' : 'w-72'} bg-white dark:bg-[#0d0d0d] border-r border-gray-200 dark:border-gray-800 h-[100dvh] flex flex-col text-gray-900 dark:text-white shrink-0`}>
      <div className="px-4 pt-5 pb-3 flex items-center justify-between shrink-0">
        <div className={`flex items-center w-full ${isCollapsed ? 'lg:justify-center justify-between' : 'justify-between'}`}>
          <h2 className={`text-xl font-bold text-gray-900 dark:text-white tracking-wide truncate px-1 ${isCollapsed ? 'lg:hidden' : ''}`}>Agent Hub</h2>
          <div className="flex items-center gap-2">
            <button 
              onClick={toggleSidebar}
              className="hidden lg:flex p-2 rounded-xl text-gray-500 hover:bg-gray-100 dark:hover:bg-[#26272b] transition-colors"
              title={isCollapsed ? "Mở rộng Sidebar" : "Thu gọn Sidebar"}
            >
              {isCollapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
            </button>
            <button className="lg:hidden text-gray-500 hover:text-gray-900 dark:hover:text-white" onClick={() => setIsMobileOpen(false)}>
              <X size={20} />
            </button>
          </div>
        </div>
      </div>

      <nav
        className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-3 pb-4 space-y-1"
        onScroll={(e) => {
          if (activeMenuId) setActiveMenuId(null);
          const bottom = e.target.scrollHeight - e.target.scrollTop - e.target.clientHeight < 60;
          if (bottom && hasMore && !isLoadingMore && isHistoryExpanded && sessions.length > 0) {
            setIsLoadingMore(true);
            setPage(p => p + 1);
          }
        }}
      >
          {(user?.role === 'Admin' || permissions.includes('PERSONAL_CHAT') || permissions.includes('CHAT')) && (
            <div 
              onClick={() => { setPersonalMode(); navigate('/'); setIsMobileOpen(false); }}
              className={`flex items-center gap-3 ${isCollapsed ? 'lg:justify-center lg:gap-0 lg:px-0 px-3' : 'px-3'} w-full py-2.5 rounded-lg cursor-pointer transition-colors ${(location.pathname === '/' || location.pathname.startsWith('/chat/')) && chatType === 'personal' ? 'bg-blue-50 dark:bg-[#1a233a] text-blue-600 dark:text-blue-400' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-[#1a1a1a] hover:text-gray-900 dark:hover:text-gray-200'}`}
            >
              <MessageSquare size={18} />
              <span className={`font-medium text-sm ${isCollapsed ? 'lg:hidden' : ''}`}>{t('ragNav.personalChat')}</span>
            </div>
          )}

          {myGroups.length > 0 && (user?.role === 'Admin' || permissions.includes('INTERNAL_CHAT')) && (
            <div className="pt-1">
              <div
                onClick={() => setIsInternalExpanded(!isInternalExpanded)}
                className={`flex items-center justify-between ${isCollapsed ? 'lg:justify-center px-2' : 'px-3'} py-1.5 text-[11px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider cursor-pointer hover:text-gray-600 dark:hover:text-gray-300 transition-colors`}
              >
                <span className={`flex items-center gap-1.5 ${isCollapsed ? 'lg:hidden' : ''}`}>
                  <Building2 size={13} className="text-emerald-500" />
                  {t('ragNav.internalChat')}
                </span>
                {!isCollapsed && (isInternalExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />)}
              </div>

              {isInternalExpanded && (
                <div className="space-y-0.5">
                  {myGroups.map((grp) => {
                    const isSelected = (location.pathname === '/' || location.pathname.startsWith('/chat/')) && chatType === 'internal' && activeGroup?.id === grp.id;
                    return (
                      <div
                        key={grp.id}
                        onClick={() => {
                          setInternalGroup(grp);
                          navigate('/');
                          setIsMobileOpen(false);
                        }}
                        title={t('ragNav.groupStoresTooltip', { name: grp.name, count: grp.indexed_doc_count || 0 })}
                        className={`flex items-center justify-between gap-2 ${isCollapsed ? 'lg:justify-center lg:px-0 px-3' : 'px-3'} py-2 rounded-lg cursor-pointer transition-colors ${isSelected ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-[#1a1a1a]'}`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Database size={16} className="shrink-0 text-emerald-500" />
                          <span className={`font-medium text-sm truncate ${isCollapsed ? 'lg:hidden' : ''}`}>{grp.name}</span>
                        </div>
                        {!isCollapsed && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-gray-100 dark:bg-[#26272b] text-gray-500 dark:text-gray-400 shrink-0">
                            {grp.indexed_doc_count || 0}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Collapsible Management / System Section */}
          <div className="pt-2 mt-1 border-t border-gray-100 dark:border-gray-800/60">
            {!isCollapsed && (
              <div
                onClick={() => setIsAdminExpanded(!isAdminExpanded)}
                className="flex items-center justify-between px-3 py-1.5 text-[11px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider cursor-pointer hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
              >
                <span>{t('sidebar.management', 'Quản trị & Hệ thống')}</span>
                {isAdminExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </div>
            )}

            {(isAdminExpanded || isCollapsed) && (
              <div className="space-y-0.5">
                {(user?.role === 'Admin' || permissions.includes('DOCSTORE_VIEW')) && (
                  <div 
                    onClick={() => { navigate('/document-stores'); setIsMobileOpen(false); }}
                    className={`flex items-center gap-3 ${isCollapsed ? 'lg:justify-center lg:gap-0 lg:px-0 px-3' : 'px-3'} w-full py-2 rounded-lg cursor-pointer transition-colors ${location.pathname.startsWith('/document-stores') ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-[#1a1a1a] hover:text-gray-900 dark:hover:text-gray-200'}`}
                  >
                    <Database size={18} />
                    <span className={`font-medium text-sm ${isCollapsed ? 'lg:hidden' : ''}`}>{t('ragNav.documentStores')}</span>
                  </div>
                )}

                {(user?.role === 'Admin' || permissions.includes('USER_R') || permissions.includes('USER_U')) && (
                  <div 
                    onClick={() => { navigate('/users'); setIsMobileOpen(false); }}
                    className={getNavClass('/users', true)}
                  >
                    <User size={18} />
                    <span className={`font-medium text-sm ${isCollapsed ? 'lg:hidden' : ''}`}>{t('sidebar.users')}</span>
                  </div>
                )}

                {(user?.role === 'Admin' || permissions.includes('GROUP_R') || permissions.includes('GROUP_U') || permissions.includes('GROUP_C') || permissions.includes('GROUP_D')) && (
                  <div 
                    onClick={() => { navigate('/groups'); setIsMobileOpen(false); }}
                    className={getNavClass('/groups', true)}
                  >
                    <Users size={18} />
                    <span className={`font-medium text-sm ${isCollapsed ? 'lg:hidden' : ''}`}>{t('sidebar.group')}</span>
                  </div>
                )}

                {user?.role === 'Admin' && (
                  <div 
                    onClick={() => { navigate('/audit-logs'); setIsMobileOpen(false); }}
                    className={getNavClass('/audit-logs', true)}
                  >
                    <ShieldCheck size={18} />
                    <span className={`font-medium text-sm ${isCollapsed ? 'lg:hidden' : ''}`}>{t('auditLogs.menuTitle')}</span>
                  </div>
                )}

                <div 
                  onClick={() => { navigate('/settings'); setIsMobileOpen(false); }}
                  className={getNavClass('/settings', true)}
                >
                  <Settings size={18} />
                  <span className={`font-medium text-sm ${isCollapsed ? 'lg:hidden' : ''}`}>{t('sidebar.setting')}</span>
                </div>
              </div>
            )}
          </div>

          {sessions.length > 0 && (
            <div className="mt-2 pt-2 border-t border-gray-100 dark:border-gray-800/60">
              <div className={`justify-center w-full ${isCollapsed ? 'hidden lg:flex' : 'hidden'}`}>
                <button 
                  onClick={(e) => {
                    e.stopPropagation();
                    if (showCollapsedHistory) {
                      setShowCollapsedHistory(false);
                    } else {
                      const rect = e.currentTarget.getBoundingClientRect();
                      setCollapsedHistoryPos({ top: rect.top, left: rect.right + 12 });
                      setShowCollapsedHistory(true);
                    }
                  }}
                  className={`p-2.5 rounded-xl transition-colors ${showCollapsedHistory ? 'bg-blue-50 dark:bg-[#1a233a] text-blue-600 dark:text-blue-400' : 'text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#26272b]'}`}
                  title={t('sidebar.history')}
                >
                  <Clock size={20} />
                </button>
              </div>

              <div className={`flex-col ${isCollapsed ? 'flex lg:hidden' : 'flex'}`}>
                  <div 
                    className="py-1.5 px-3 text-[11px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider flex items-center justify-between cursor-pointer hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
                    onClick={() => setIsHistoryExpanded(!isHistoryExpanded)}
                  >
                    <span className="flex items-center gap-1.5">
                      <Clock size={13} className="opacity-70" />
                      {t('sidebar.history')}
                      <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded-full bg-gray-100 dark:bg-[#26272b] text-gray-500 dark:text-gray-400">
                        {sessions.length}
                      </span>
                    </span>
                    {isHistoryExpanded ? <ChevronDown size={14} className="opacity-70" /> : <ChevronRight size={14} className="opacity-70" /> }
                  </div>
                  
                  {isHistoryExpanded && (
                <div className="space-y-0.5 mt-1">
                {sessions.map((session) => (
                  <div 
                    key={session.id}
                    onClick={() => { navigate(`/chat/${session.id}`); setIsMobileOpen(false); }}
                    className={`relative group ${getNavClass(`/chat/${session.id}`, true)}`}
                    title={session.title}
                  >
                    <MessageSquare size={15} className="shrink-0 text-gray-400" />
                    
                    {editingSessionId === session.id ? (
                      <div className={`flex items-center gap-2 flex-1 w-full ${isCollapsed ? 'lg:hidden' : ''}`} onClick={e => e.stopPropagation()}>
                        <input
                          type="text"
                          value={editTitle}
                          onChange={e => setEditTitle(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') handleSaveEdit(e, session.id);
                            if (e.key === 'Escape') handleCancelEdit(e);
                          }}
                          className="flex-1 bg-white dark:bg-[#131417] text-sm text-gray-900 dark:text-white px-2 py-1 rounded outline-none border border-blue-500 w-full min-w-0"
                          autoFocus
                        />
                        <button onClick={e => handleSaveEdit(e, session.id)} className="text-green-500 hover:text-green-600 shrink-0"><Check size={16}/></button>
                        <button onClick={e => handleCancelEdit(e)} className="text-red-500 hover:text-red-600 shrink-0"><X size={16}/></button>
                      </div>
                    ) : (
                      <>
                        <span className={`font-medium text-sm truncate flex-1 ${isCollapsed ? 'lg:hidden' : ''}`}>{session.title}</span>
                        
                        {generatingSessions.has(session.id) && session.id !== currentSessionId && (
                          <Loader2 size={14} className={`animate-spin text-blue-500 shrink-0 ${isCollapsed ? 'lg:hidden' : ''} mr-1`} />
                        )}

                        <div className={`opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity flex items-center shrink-0 ${activeMenuId === session.id ? 'opacity-100' : ''} ${isCollapsed ? 'lg:hidden' : ''}`}>
                          <button 
                            onClick={(e) => {
                              e.stopPropagation();
                              if (activeMenuId === session.id) {
                                setActiveMenuId(null);
                              } else {
                                const rect = e.currentTarget.getBoundingClientRect();
                                let left = rect.right + 8;
                                if (left + 144 > window.innerWidth) {
                                  left = rect.left - 144 - 8;
                                }

                                const positionStyle = { left };
                                const menuHeight = 180;
                                if (rect.top + menuHeight > window.innerHeight) {
                                  positionStyle.bottom = window.innerHeight - rect.bottom;
                                } else {
                                  positionStyle.top = rect.top;
                                }

                                setMenuPosition(positionStyle);
                                setActiveMenuId(session.id);
                              }
                            }}
                            className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors rounded"
                          >
                            <MoreVertical size={14} />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
                  {isLoadingMore && (
                    <div className="py-2 text-center text-xs text-gray-500">
                      Đang tải thêm...
                    </div>
                  )}
                </div>
              )}
              </div>
            </div>
          )}
      </nav>

      {user && (
        <div className={`p-4 border-t border-gray-200 dark:border-gray-800 flex items-center ${isCollapsed ? 'lg:justify-center' : 'justify-between'} shrink-0`}>
          <div className={`flex items-center gap-3 min-w-0 flex-1 ${isCollapsed ? 'lg:px-0' : 'px-2'}`}>
            <div className="w-10 h-10 shrink-0 rounded-full bg-gray-100 dark:bg-[#2a2a2a] flex items-center justify-center text-gray-500 dark:text-gray-400 border border-gray-200 dark:border-gray-700">
              <User size={20} />
            </div>
            
            <div className={`flex flex-col text-left overflow-hidden min-w-0 ${isCollapsed ? 'lg:hidden' : ''}`}>
              <span className="text-gray-900 dark:text-white text-sm font-semibold truncate">
                {user.full_name}
              </span>
              <span className="text-blue-500 text-[10px] tracking-widest uppercase font-bold truncate">
                {user?.role ? t(`roles.${user.role}`) : ''}
              </span>
            </div>
          </div>

          <button 
            onClick={handleLogout}
            className={`text-gray-400 dark:text-gray-500 hover:text-red-500 dark:hover:text-red-400 p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-[#1a1a1a] transition-colors shrink-0 ml-1 ${isCollapsed ? 'lg:hidden' : ''}`}
            title={t('sidebar.logoutTitle')}
          >
            <LogOut size={18} />
          </button>
        </div>
      )}
      </div>
      
      <ConfirmModal
        isOpen={confirmConfig.isOpen}
        title={confirmConfig.type === 'logout' ? t('sidebar.logoutTitle') : t('sidebar.delete')}
        message={confirmConfig.type === 'logout' ? t('sidebar.logoutConfirm') : t('sidebar.deleteSessionConfirm')}
        onConfirm={executeConfirm}
        onClose={() => setConfirmConfig({ isOpen: false, type: '', data: null })}
        confirmText={confirmConfig.type === 'logout' ? t('sidebar.logoutTitle') : t('sidebar.delete')}
        cancelText={t('confirmModal.cancel')}
      />

      {/* Collapsed History Popup */}
      {showCollapsedHistory && isCollapsed && createPortal(
        <div 
          className="fixed w-64 max-h-[60vh] overflow-y-auto bg-white dark:bg-[#1a1b20] border border-gray-200 dark:border-[#26272b] rounded-xl shadow-2xl py-2 z-[100] custom-scrollbar"
          style={{ top: collapsedHistoryPos.top, left: collapsedHistoryPos.left }}
          onClick={e => e.stopPropagation()}
        >
          <div className="px-4 py-2 text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">
            {t('sidebar.history')}
          </div>
          {sessions.map(session => (
            <div 
              key={session.id}
              onClick={() => { navigate(`/chat/${session.id}`); setIsMobileOpen(false); setShowCollapsedHistory(false); }}
              className="group relative w-full text-left px-4 py-2.5 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#26272b] flex items-center gap-3 transition-colors cursor-pointer"
            >
              <MessageSquare size={16} className="text-gray-400 shrink-0" />
              
              {editingSessionId === session.id ? (
                <div className="flex items-center gap-2 flex-1 w-full" onClick={e => e.stopPropagation()}>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={e => setEditTitle(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') handleSaveEdit(e, session.id);
                      if (e.key === 'Escape') handleCancelEdit(e);
                    }}
                    className="flex-1 bg-white dark:bg-[#131417] text-sm text-gray-900 dark:text-white px-2 py-1 rounded outline-none border border-blue-500 w-full min-w-0"
                    autoFocus
                  />
                  <button onClick={e => handleSaveEdit(e, session.id)} className="text-green-500 hover:text-green-600 shrink-0"><Check size={16}/></button>
                  <button onClick={e => handleCancelEdit(e)} className="text-red-500 hover:text-red-600 shrink-0"><X size={16}/></button>
                </div>
              ) : (
                <>
                  <span className="truncate flex-1">{session.title}</span>
                  {generatingSessions.has(session.id) && session.id !== currentSessionId && (
                    <Loader2 size={14} className="animate-spin text-blue-500 shrink-0 mr-1" />
                  )}
                  <div className={`opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity flex items-center shrink-0 ${activeMenuId === session.id ? 'opacity-100' : ''}`}>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        if (activeMenuId === session.id) {
                          setActiveMenuId(null);
                        } else {
                          const rect = e.currentTarget.getBoundingClientRect();
                          let left = rect.right + 8;
                          if (left + 144 > window.innerWidth) {
                            left = rect.left - 144 - 8;
                          }

                          const positionStyle = { left };
                          const menuHeight = 180;
                          if (rect.top + menuHeight > window.innerHeight) {
                            positionStyle.bottom = window.innerHeight - rect.bottom;
                          } else {
                            positionStyle.top = rect.top;
                          }

                          setMenuPosition(positionStyle);
                          setActiveMenuId(session.id);
                        }
                      }}
                      className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors rounded"
                    >
                      <MoreVertical size={14} />
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>,
        document.body
      )}

      {/* Active Session Menu Portal */}
      {activeMenuId && (() => {
        const activeSession = sessions.find(s => s.id === activeMenuId);
        if (!activeSession) return null;
        return createPortal(
          <div 
            className="fixed w-36 bg-white dark:bg-[#1a1b20] border border-gray-200 dark:border-[#26272b] rounded-lg shadow-xl py-1 z-[110]"
            style={menuPosition}
            onClick={e => e.stopPropagation()}
          >
            {activeSession.chat_type !== 'internal' && (
              <button 
                onClick={(e) => { e.stopPropagation(); setActiveMenuId(null); setShareSessionId(activeSession.id); }}
                className="w-full text-left px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-[#26272b] flex items-center gap-2 transition-colors"
              >
                <Share2 size={14} /> {t('sidebar.share')}
              </button>
            )}
            <button 
              onClick={(e) => { handleStartEdit(e, activeSession); }}
              className="w-full text-left px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-[#26272b] flex items-center gap-2 transition-colors"
            >
              <Pencil size={14} /> {t('sidebar.rename')}
            </button>
            <button 
              onClick={(e) => { handleExportSession(e, activeSession); }}
              className="w-full text-left px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-[#26272b] flex items-center gap-2 transition-colors"
            >
              <Download size={14} /> {t('sidebar.export')}
            </button>
            <div className="border-t border-gray-100 dark:border-[#333] my-1" />
            <button 
              onClick={(e) => { handleDeleteSession(e, activeSession.id); }}
              className="w-full text-left px-3 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 flex items-center gap-2 transition-colors"
            >
              <Trash2 size={14} /> {t('sidebar.delete')}
            </button>
          </div>,
          document.body
        );
      })()}

      {/* Export Modal */}
      <ExportModal 
        isOpen={exportConfig.isOpen} 
        session={exportConfig.session} 
        onClose={() => setExportConfig({ isOpen: false, session: null })} 
      />

      {shareSessionId && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm transition-opacity p-4" onClick={() => setShareSessionId(null)}>
          <div className="bg-white dark:bg-[#1a1b20] border border-gray-200 dark:border-[#26272b] rounded-2xl w-full max-w-md p-6 shadow-2xl relative animate-in fade-in zoom-in duration-200" onClick={e => e.stopPropagation()}>
            <button onClick={() => setShareSessionId(null)} className="absolute top-4 right-4 text-gray-500 hover:text-gray-900 dark:hover:text-white transition-colors">
              <X size={20} />
            </button>
            <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">{t('sidebar.shareSession')}</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">{t('sidebar.shareDesc')}</p>
            <div className="flex items-center gap-2 mb-2">
              <input
                type="text"
                readOnly
                value={`${window.location.origin}/shared/chat/${shareSessionId}`}
                className="flex-1 bg-gray-50 dark:bg-[#131417] border border-gray-300 dark:border-[#333] rounded-lg px-3 py-2.5 text-sm text-gray-900 dark:text-white outline-none"
              />
              <button
                onClick={() => {
                  navigator.clipboard.writeText(`${window.location.origin}/shared/chat/${shareSessionId}`);
                  toast.success(t('sidebar.copied'));
                }}
                className="bg-[#3b82f6] hover:bg-[#2563eb] text-white px-4 py-2.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 shrink-0"
              >
                <Copy size={16} />
                {t('sidebar.copyLink')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default Sidebar;