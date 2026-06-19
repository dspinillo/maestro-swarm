import { MessageSquare, TerminalSquare } from 'lucide-react';
import { observer } from 'mobx-react-lite';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@renderer/utils/utils';
import { useAppSettingsKey } from '@renderer/features/settings/use-app-settings-key';
import { useIsActiveTask } from '@renderer/features/tasks/hooks/use-is-active-task';
import { useTabGroupContext } from '@renderer/features/tasks/tabs/tab-group-context';
import {
  useConversations,
  useTaskViewContext,
  useWorkspace,
  useWorkspaceId,
  useWorkspaceViewModel,
} from '@renderer/features/tasks/task-view-context';
import { PaneSizingProvider } from '@renderer/lib/pty/pane-sizing-context';
import { PtyPane } from '@renderer/lib/pty/pty-pane';
import { TerminalSearchOverlay } from '@renderer/lib/pty/terminal-search-overlay';
import { useTerminalSearch } from '@renderer/lib/pty/use-terminal-search';
import { supportsTranscriptChat } from '@shared/core/conversations/transcript/providers';
import { ContextBar } from './context-bar';
import type { ConversationStore } from './conversation-manager';
import { TranscriptView } from './transcript/transcript-view';

type ConversationViewMode = 'chat' | 'terminal';

export const ConversationsPanel = observer(function ConversationsPanel() {
  const { taskId } = useTaskViewContext();
  const taskView = useWorkspaceViewModel();
  const conversations = useConversations();
  const workspace = useWorkspace();
  const workspaceId = useWorkspaceId();
  const { value: interfaceSettings } = useAppSettingsKey('interface');
  const { groupId, tabManager: tm } = useTabGroupContext();
  const isActive = useIsActiveTask(taskId);
  const remoteConnectionId = workspace.sshConnectionId;

  const autoFocus = isActive && taskView.focusedRegion === 'main';

  // Build session ID list for PaneSizingProvider (all open conversation tabs).
  const allSessionIds = useMemo(() => {
    return tm.resolvedTabs
      .filter((t) => t.kind === 'conversation')
      .map((t) => conversations.sessions.get(t.store.data.id)?.sessionId)
      .filter((id): id is string => Boolean(id));
  }, [tm.resolvedTabs, conversations.sessions]);

  const activeConversation: ConversationStore | undefined = tm.activeConversation;
  const activeSession = activeConversation
    ? (conversations.sessions.get(activeConversation.data.id) ?? null)
    : null;
  const activeSessionId = activeSession?.sessionId ?? null;

  // Chat-first view, read from the Claude transcript JSONL; the terminal stays
  // available behind a toggle. Only Claude conversations have a transcript.
  const activeConversationId = activeConversation?.data.id ?? null;
  const chatAvailable = supportsTranscriptChat(activeConversation?.data.providerId);
  const [viewMode, setViewMode] = useState<ConversationViewMode>('chat');
  useEffect(() => {
    setViewMode(chatAvailable ? 'chat' : 'terminal');
  }, [activeConversationId, chatAvailable]);
  const effectiveMode: ConversationViewMode = chatAvailable ? viewMode : 'terminal';

  const containerRef = useRef<HTMLDivElement>(null);
  const terminalContainerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<{ focus: () => void }>(null);
  const focusPendingRef = useRef(false);

  const {
    isSearchOpen,
    searchQuery,
    searchStatus,
    searchInputRef,
    closeSearch,
    handleSearchQueryChange,
    stepSearch,
  } = useTerminalSearch({
    terminal: activeSession?.pty?.terminal,
    containerRef: terminalContainerRef,
    enabled: Boolean(activeSession?.pty),
    onCloseFocus: () => terminalRef.current?.focus(),
  });

  useEffect(() => {
    if (!autoFocus) return;
    if (terminalRef.current) {
      terminalRef.current.focus();
      focusPendingRef.current = false;
    } else {
      containerRef.current?.focus();
      focusPendingRef.current = true;
    }
  }, [autoFocus, activeSessionId]);

  const sessionStatus = activeSession?.status;
  useEffect(() => {
    if (sessionStatus === 'ready' && focusPendingRef.current) {
      focusPendingRef.current = false;
      terminalRef.current?.focus();
    }
  }, [sessionStatus]);

  const onInterruptPress = activeConversation ? () => activeConversation.clearWorking() : undefined;
  const hideContextBarTrigger = interfaceSettings?.hideContextBar ?? false;

  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-0 flex-1">
        <div
          ref={containerRef}
          tabIndex={-1}
          className="flex h-full min-w-0 flex-1 flex-col outline-none"
          onFocus={() => {
            if (isActive) taskView.setFocusedRegion('main');
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              // focus left the panel — no region change needed
            }
          }}
        >
          <PaneSizingProvider paneId={`conversations-${groupId}`} sessionIds={allSessionIds}>
            <div className="flex min-h-0 flex-1 flex-col">
              {chatAvailable ? (
                <div className="flex shrink-0 items-center gap-1 border-b border-border px-2 py-1">
                  <ViewModeToggle mode={effectiveMode} onChange={setViewMode} />
                </div>
              ) : null}
              <div className="relative flex min-h-0 flex-1">
                {/* Terminal stays mounted for session continuity; hidden in chat mode. */}
                {activeSessionId && activeSession?.status === 'ready' && activeSession.pty ? (
                  <div
                    ref={terminalContainerRef}
                    className={cn(
                      'relative flex h-full min-h-0 flex-1',
                      effectiveMode === 'chat' && 'hidden'
                    )}
                  >
                    <TerminalSearchOverlay
                      isOpen={isSearchOpen}
                      fullWidth
                      searchQuery={searchQuery}
                      searchStatus={searchStatus}
                      searchInputRef={searchInputRef}
                      onQueryChange={handleSearchQueryChange}
                      onStep={stepSearch}
                      onClose={closeSearch}
                    />
                    <PtyPane
                      ref={terminalRef}
                      sessionId={activeSessionId}
                      pty={activeSession.pty}
                      className="h-full w-full"
                      onInterruptPress={onInterruptPress}
                      mapShiftEnterToCtrlJ
                      remoteConnectionId={remoteConnectionId}
                      workspaceId={workspaceId}
                    />
                  </div>
                ) : null}
                {effectiveMode === 'chat' ? (
                  <div className="absolute inset-0">
                    <TranscriptView
                      conversationId={activeConversationId}
                      sessionId={activeSessionId}
                      ready={Boolean(activeSession?.status === 'ready' && activeSession.pty)}
                      working={activeConversation?.status === 'working'}
                    />
                  </div>
                ) : null}
              </div>
            </div>
          </PaneSizingProvider>
        </div>
      </div>
      <ContextBar conversationId={tm.activeConversationId} hideTrigger={hideContextBarTrigger} />
    </div>
  );
});

function ViewModeToggle({
  mode,
  onChange,
}: {
  mode: ConversationViewMode;
  onChange: (mode: ConversationViewMode) => void;
}) {
  const options: { value: ConversationViewMode; label: string; icon: typeof MessageSquare }[] = [
    { value: 'chat', label: 'Chat', icon: MessageSquare },
    { value: 'terminal', label: 'Terminal', icon: TerminalSquare },
  ];
  return (
    <div className="inline-flex rounded-md border border-border p-0.5">
      {options.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          onClick={() => onChange(value)}
          className={cn(
            'flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium transition-colors',
            mode === value
              ? 'bg-background-secondary text-foreground'
              : 'text-foreground-muted hover:text-foreground'
          )}
        >
          <Icon className="h-3.5 w-3.5" />
          {label}
        </button>
      ))}
    </div>
  );
}
