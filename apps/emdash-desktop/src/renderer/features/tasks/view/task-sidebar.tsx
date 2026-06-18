import { PanelRightClose } from 'lucide-react';
import { observer } from 'mobx-react-lite';
import {
  useTaskViewContext,
  useWorkspaceViewModel,
} from '@renderer/features/tasks/task-view-context';
import { Button } from '@renderer/lib/ui/button';
import { EmptyState } from '@renderer/lib/ui/empty-state';
import { ShowHide } from '@renderer/lib/ui/show-hide';
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/lib/ui/tooltip';
import { cn } from '@renderer/utils/utils';
import { SidebarConversationsList } from '../conversations/sidebar-conversations-list';
import { ChangesPanel } from '../diff-view/changes-panel/changes-panel';
import { PrChecksList } from '../diff-view/changes-panel/components/pr-entry/checks-list';
import { EditorFileTree } from '../editor/editor-file-tree';
import type { SidebarTab } from '../types';

// Phase 2 (Conductor-style right panel): a header with All files / Changes / Checks.
// 'conversations' stays reachable via the titlebar toggle and keeps working; it just
// isn't one of these header tabs (conversations live as center tabs in the chat-first model).
const PANEL_TABS: { id: SidebarTab; label: string }[] = [
  { id: 'files', label: 'All files' },
  { id: 'changes', label: 'Changes' },
  { id: 'checks', label: 'Checks' },
];

/** Checks tab: reuses the PR checks+comments list when the workspace has a PR. */
const ChecksTabContent = observer(function ChecksTabContent() {
  const taskView = useWorkspaceViewModel();
  const { projectId } = useTaskViewContext();
  const pr = taskView.prStore?.currentPr ?? null;
  if (!pr) {
    return (
      <EmptyState
        label="No pull request"
        description="Checks appear here once a pull request is open for this workspace."
      />
    );
  }
  return (
    <div className="h-full overflow-y-auto">
      <PrChecksList projectId={projectId} pr={pr} />
    </div>
  );
});

export const TaskSidebar = observer(function TaskSidebar() {
  const taskView = useWorkspaceViewModel();
  const { isSidebarCollapsed, sidebarTab: activeTab } = taskView;

  return (
    <div
      className="flex h-full min-h-0 flex-col overflow-hidden"
      style={isSidebarCollapsed ? { display: 'none' } : undefined}
    >
      <div className="flex h-[41px] shrink-0 items-center justify-between gap-1 border-b border-border bg-background-secondary px-2">
        <div className="flex items-center gap-1">
          {PANEL_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => taskView.setSidebarTab(tab.id)}
              className={cn(
                'rounded px-2 py-1 text-xs font-medium transition-colors',
                activeTab === tab.id
                  ? 'bg-background text-foreground'
                  : 'text-foreground-muted hover:text-foreground'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <Tooltip>
          <TooltipTrigger>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Collapse panel"
              onClick={() => taskView.setSidebarCollapsed(true)}
            >
              <PanelRightClose className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Collapse panel</TooltipContent>
        </Tooltip>
      </div>
      <div className="min-h-0 flex-1">
        <ShowHide visible={activeTab === 'conversations'}>
          <SidebarConversationsList />
        </ShowHide>
        <ShowHide visible={taskView.isChangesPanelVisible} lazy>
          <ChangesPanel />
        </ShowHide>
        <ShowHide visible={activeTab === 'files'}>
          <EditorFileTree />
        </ShowHide>
        <ShowHide visible={activeTab === 'checks'} lazy>
          <ChecksTabContent />
        </ShowHide>
      </div>
    </div>
  );
});
