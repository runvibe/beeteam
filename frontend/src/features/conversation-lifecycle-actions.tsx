import { useState } from "react";
import { createPortal } from "react-dom";
import { Archive, MoreHorizontal } from "lucide-react";
import { Popover } from "radix-ui";
import type {
  ManagedAgentApi,
  ManagedConversation,
} from "@/api/managed-agents";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { ApiError } from "@/api/types";
import { Failure } from "@/components/shared";
import { useLocale, t } from "@/i18n";
import {
  conversationHasDraft,
  useArchiveCapability,
  useArchiveNotice,
  useConversationLifecycle,
  type LifecycleAction,
} from "./conversation-lifecycle-mutations";
import { useConversationVoiceActive } from "./managed-voice-chat";

export function ConversationLifecycleActions({
  api,
  conversation,
  disabled = false,
  onChanged,
  menu = false,
}: {
  api: ManagedAgentApi;
  conversation: ManagedConversation;
  disabled?: boolean;
  onChanged?: () => void;
  menu?: boolean;
}) {
  if (typeof api.archiveConversation !== "function") return null;
  return (
    <Actions
      api={api}
      conversation={conversation}
      disabled={disabled}
      onChanged={onChanged}
      menu={menu}
    />
  );
}
function Actions({
  api,
  conversation,
  disabled,
  onChanged,
  menu,
}: {
  api: ManagedAgentApi;
  conversation: ManagedConversation;
  disabled: boolean;
  onChanged?: () => void;
  menu: boolean;
}) {
  useLocale();
  const supported = useArchiveCapability(api);
  const mutate = useConversationLifecycle(api);
  const voice = useConversationVoiceActive(conversation.id);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null);
  const [confirm, setConfirm] = useState<LifecycleAction | null>(null);
  const [open, setOpen] = useState(false);
  async function run(action: LifecycleAction) {
    setBusy(true);
    setError(null);
    try {
      await mutate(action, conversation);
      setConfirm(null);
      setOpen(false);
      onChanged?.();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  function choose(action: LifecycleAction) {
    setOpen(false);
    if (
      action === "delete" ||
      (action === "archive" && conversationHasDraft(api.scope, conversation.id))
    )
      setConfirm(action);
    else void run(action);
  }
  if (!supported || conversation.canonical) return null;
  const blocked = disabled || busy || voice;
  const buttons = conversation.archivedAt ? (
    <>
      <Button
        variant="ghost"
        size="sm"
        disabled={busy}
        onClick={() => choose("restore")}
      >
        {t("settings.restoreConversation")}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        disabled={blocked}
        onClick={() => choose("delete")}
      >
        {t("settings.deleteConversation")}
      </Button>
    </>
  ) : (
    <Button
      variant="ghost"
      size="sm"
      disabled={blocked}
      onClick={() => choose("archive")}
    >
      <Archive aria-hidden />
      {t("settings.archiveConversation")}
    </Button>
  );
  return (
    <div className="conversation-lifecycle-actions">
      {menu ? (
        <Popover.Root open={open} onOpenChange={setOpen}>
          <Popover.Trigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("settings.conversationActions")}
            >
              <MoreHorizontal />
            </Button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content className="sessions-popover sessions-context-menu" align="end" sideOffset={4}>
              {buttons}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      ) : (
        buttons
      )}
      {error != null && <Failure error={lifecycleError(error)} />}
      {confirm === "delete" ? (
        <section
          className="conversation-delete-confirmation"
          aria-label={t("settings.deleteConversation")}
        >
          <p>
            {conversation.title} — {t("settings.deleteConversationHelp")}
          </p>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => setConfirm(null)}
          >
            {t("settings.cancelLifecycle")}
          </Button>
          <Button
            autoFocus
            disabled={blocked}
            onClick={() => void run("delete")}
          >
            {t("settings.confirmConversationDeletion")}
          </Button>
        </section>
      ) : (
        <Dialog
          open={confirm !== null}
          onOpenChange={(value) => {
            if (!value && !busy) setConfirm(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("settings.archiveConversation")}</DialogTitle>
              <DialogDescription>
                {conversation.title} — {t("settings.archiveDraftHelp")}
              </DialogDescription>
            </DialogHeader>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setConfirm(null)}
            >
              {t("settings.cancelLifecycle")}
            </Button>
            <Button
              disabled={blocked}
              onClick={() => confirm && void run(confirm)}
            >
              {t("settings.archiveConversation")}
            </Button>
            {error != null && <Failure error={lifecycleError(error)} />}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

export function ConversationArchiveNotice({ api }: { api: ManagedAgentApi }) {
  useLocale();
  const notice = useArchiveNotice(),
    mutate = useConversationLifecycle(api);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null);
  if (!notice.conversation || notice.scope !== api.scope) return null;
  return createPortal(
    <div role="status" className="conversation-archive-notice">
      <span>{t("settings.conversationArchived")}</span>
      <Button
        size="sm"
        variant="ghost"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError(null);
          void mutate("restore", notice.conversation!)
            .catch(setError)
            .finally(() => setBusy(false));
        }}
      >
        {t("settings.undoArchive")}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => notice.set(api.scope, null)}
      >
        {t("common.close")}
      </Button>
      {error != null && <Failure error={lifecycleError(error)} />}
    </div>,
    document.body,
  );
}

function lifecycleError(error: unknown) {
  if (error instanceof ApiError) {
    const key: Record<string, string> = {
      conversation_busy: "settings.conversationBusy",
      conversation_archived: "settings.conversationIsArchived",
      conversation_protected: "settings.conversationProtected",
      conversation_not_archived: "settings.archiveBeforeDelete",
      version_conflict: "settings.conversationChanged",
      not_found: "settings.conversationMissing",
    };
    if (key[error.code]) return new Error(t(key[error.code]));
  }
  return error;
}
