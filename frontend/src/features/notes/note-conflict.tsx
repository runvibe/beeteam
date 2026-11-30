import { useState } from "react";
import { t as tr } from "@/i18n";
import type {
  NoteSaveController,
  NoteSaveSnapshot,
} from "./note-save-controller";

export function NoteRecovery({
  controller,
  saved,
  readOnly,
}: {
  controller: NoteSaveController;
  saved: NoteSaveSnapshot;
  readOnly: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(saved.buffer.content);
      setCopied(true);
    } catch {
      download();
    }
  };
  const download = () => {
    const blob = new Blob([saved.buffer.content], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${(saved.buffer.title.trim() || tr("notes.untitled")).replace(/[^\p{L}\p{N} _.-]/gu, "_").slice(0, 100)}.md`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  const canReview = !readOnly && saved.server && !saved.server.archivedAt;
  if (saved.phase === "missing" && !saved.dirty) return null;
  return (
    <section
      className="note-recovery"
      aria-label={tr(
        saved.phase === "missing" ? "notes.yourDraft" : "notes.conflictTitle",
      )}
    >
      {saved.phase === "conflict" && (
        <>
          <h2>{tr("notes.conflictTitle")}</h2>
          <p>{tr("notes.conflictDescription")}</p>
          {saved.server && (
            <div className="note-comparison">
              <section>
                <h3>{tr("notes.serverVersion")}</h3>
                <p>{saved.server.title}</p>
                <pre>{saved.server.content}</pre>
              </section>
              <section>
                <h3>{tr("notes.yourDraft")}</h3>
                <p>{saved.buffer.title}</p>
                <pre>{saved.buffer.content}</pre>
              </section>
            </div>
          )}
          <div className="note-page-actions">
            {saved.server && (
              <button
                type="button"
                onClick={() => void controller.resolveConflict("server")}
              >
                {tr("notes.useServer")}
              </button>
            )}
            {canReview && !saved.reviewing && (
              <button type="button" onClick={controller.review}>
                {tr("notes.reviewDraft")}
              </button>
            )}
            {canReview && saved.reviewing && (
              <button
                className="note-primary"
                type="button"
                disabled={!!saved.validation}
                onClick={() => void controller.resolveConflict("draft")}
              >
                {tr("notes.saveReviewed")}
              </button>
            )}
            {!saved.server && (
              <button type="button" onClick={() => void controller.compare()}>
                {tr("notes.refreshServer")}
              </button>
            )}
          </div>
        </>
      )}
      {saved.phase === "missing" && <p>{tr("notes.missingDraft")}</p>}
      <div className="note-page-actions">
        <button type="button" onClick={() => void copy()}>
          {tr(copied ? "notes.copied" : "notes.copyMarkdown")}
        </button>
        <button type="button" onClick={download}>
          {tr("notes.downloadMarkdown")}
        </button>
      </div>
    </section>
  );
}
