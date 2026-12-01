import { useState } from "react";
import { t } from "@/i18n";
import type { TextController } from "./save-controller";
import type { TextSession } from "./use-board-texts";
import type { TextStyle } from "./types";
export function TextToolbar({
  controller: c,
  session,
  edit,
  statuses,
  refresh,
}: {
  controller: TextController;
  session: TextSession;
  edit: () => void;
  statuses: Map<string, string>;
  refresh: () => void;
}) {
  const s = c.snapshot();
  const [converting, setConverting] = useState(false);
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [remote, setRemote] = useState<string>();
  const [error, setError] = useState("");
  const style = (patch: Partial<TextStyle>) =>
    session.edit(c, { ...s.buffer, style: { ...s.buffer.style, ...patch } });
  async function convert() {
    setBusy(true);
    try {
      const result = await c.operation("convert-to-note", {
        title,
        statusId: status,
      });
      if (result && "text" in result) {
        session.history.record({
          controller: c,
          before: s.buffer,
          after: null,
          kind: "conversion",
          time: Date.now(),
          conversion: result,
        });
        setConverting(false);
        session.emit();
        refresh();
      }
    } catch {
      setError(t("boardText.error"));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      const before = s.buffer;
      const result = await c.operation("delete");
      if (result) {
        session.history.record({
          controller: c,
          before,
          after: null,
          kind: "change",
          time: Date.now(),
        });
        session.emit();
        refresh();
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className="board-text-toolbar"
      data-text-toolbar
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <fieldset
        disabled={busy || c.locked()}
        role="toolbar"
        aria-label={t("boardText.format")}
      >
        <button onClick={edit}>{t("boardText.edit")}</button>
        <select
          aria-label={t("boardText.size")}
          value={s.buffer.style.fontSize}
          onChange={(e) => style({ fontSize: Number(e.target.value) })}
        >
          {[16, 20, 28, 40, 56].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        <button
          aria-pressed={s.buffer.style.fontWeight === 700}
          onClick={() =>
            style({ fontWeight: s.buffer.style.fontWeight === 700 ? 400 : 700 })
          }
        >
          {t("boardText.bold")}
        </button>
        <select
          aria-label={t("boardText.align")}
          value={s.buffer.style.align}
          onChange={(e) =>
            style({ align: e.target.value as TextStyle["align"] })
          }
        >
          {["left", "center", "right"].map((a) => (
            <option key={a} value={a}>
              {t(`boardText.${a}`)}
            </option>
          ))}
        </select>
        <select
          aria-label={t("boardText.color")}
          value={s.buffer.style.color}
          onChange={(e) => style({ color: e.target.value })}
        >
          {["default", "muted", "accent", "red", "amber", "green", "blue"].map(
            (a) => (
              <option key={a} value={a}>
                {t(`boardText.${a}`)}
              </option>
            ),
          )}
        </select>
        <button
          disabled={busy || !s.buffer.content.trim()}
          onClick={() => {
            session.history.close();
            setTitle(
              Array.from(
                s.buffer.content
                  .split(/\r?\n/)
                  .find((l) => l.trim())
                  ?.trim() ?? "",
              )
                .slice(0, 256)
                .join(""),
            );
            setStatus(statuses.keys().next().value ?? "");
            setConverting(!converting);
          }}
        >
          {t("boardText.convert")}
        </button>
        <button disabled={busy} onClick={() => void remove()}>
          {t("boardText.delete")}
        </button>
      </fieldset>
      {(s.phase === "offline" || s.phase === "error") && (
        <button onClick={() => void c.flush()}>{t("common.tryAgain")}</button>
      )}
      {s.phase === "conflict" && (
        <div role="alert">
          <p>{t("boardText.conflictHelp")}</p>
          <button
            onClick={() => void c.remote().then((r) => setRemote(r?.content))}
          >
            {t("boardText.compare")}
          </button>
          {remote !== undefined && (
            <>
              <pre aria-label={t("boardText.local")}>{s.buffer.content}</pre>
              <pre aria-label={t("boardText.server")}>{remote}</pre>
            </>
          )}
          <button onClick={() => void c.resolve(false)}>
            {t("boardText.useServer")}
          </button>
          <button
            disabled={remote === undefined}
            onClick={() => void c.resolve(true)}
          >
            {t("boardText.useLocal")}
          </button>
        </div>
      )}
      {converting && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void convert();
          }}
        >
          <label>
            {t("boardText.title")}
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </label>
          <label>
            {t("boardText.column")}
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              required
            >
              {[...statuses].map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <p>{t("boardText.convertHelp")}</p>
          <button
            disabled={
              busy ||
              !status ||
              !title.trim() ||
              Array.from(title.trim()).length > 256
            }
          >
            {t("boardText.convert")}
          </button>
          <button type="button" onClick={() => setConverting(false)}>
            {t("boardText.cancel")}
          </button>
        </form>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
