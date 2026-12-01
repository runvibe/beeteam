import { useRef } from "react";
import type { BoardCard } from "@/api/notes";
import { t } from "@/i18n";
import { entity } from "./data";
import { sizes, type Size } from "./order";
import { DropdownMenu } from "radix-ui";
import { Check, Ellipsis } from "lucide-react";
import { destination } from "@/routing/location";
import { openCardLink, openCardBody } from "@/routing/card-navigation";
import { RecordedProgress } from "@/components/recorded-progress";
import { surfaceTarget } from "./surface-interaction";
export function GridCard({
  card,
  size,
  statusName,
  enabled,
  preset,
  begin,
  tile,
}: {
  card: BoardCard;
  size: Size | "custom";
  statusName?: string;
  enabled: boolean;
  preset?: (s: Size) => void;
  begin: (mode: "move" | "resize") => void;
  tile: () => HTMLElement | null;
}) {
  const menuFocus = useRef<HTMLElement | null>(null);
  const v = entity(card);
  const href = destination(
    card.kind === "task" ? `/tasks/${card.task.slug}` : `/notes/${v.id}`,
  );
  return (
    <article
      onClick={(e) => {
        if (surfaceTarget(e.target)) openCardBody(e, href);
      }}
    >
      <button
        type="button"
        className="board-grid-drag-handle"
        data-grid-drag-handle
        disabled={!enabled}
        aria-label={t("boards.gridMove", { title: v.title })}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onKeyDown={(e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            tile()?.focus({ preventScroll: true });
            begin("move");
          }
        }}
      >
        <span aria-hidden />
      </button>
      <div className="board-grid-tools">
        <span>{t(card.kind === "task" ? "tasks.task" : "notes.note")}</span>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              aria-label={t("boards.gridActions", {
                title: v.title,
              })}
            >
              <Ellipsis />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              onClick={(e) => e.stopPropagation()}
              onCloseAutoFocus={(e) => {
                if (menuFocus.current) {
                  e.preventDefault();
                  menuFocus.current.focus({ preventScroll: true });
                  menuFocus.current = null;
                }
              }}
              className="board-grid-menu"
              align="end"
            >
              {preset && (
                <DropdownMenu.Label>
                  {size === "custom"
                    ? t("boards.gridCustom")
                    : t("boards.gridSize")}
                </DropdownMenu.Label>
              )}
              {preset &&
                sizes.map((s) => (
                  <DropdownMenu.CheckboxItem
                    disabled={!enabled}
                    checked={size === s}
                    key={s}
                    onSelect={() => preset?.(s)}
                  >
                    {t(`boards.gridSize_${s}`)}
                    <DropdownMenu.ItemIndicator>
                      <Check size={14} />
                    </DropdownMenu.ItemIndicator>
                  </DropdownMenu.CheckboxItem>
                ))}
              {preset && <DropdownMenu.Separator />}
              {(["move", "resize"] as const).map((mode) => (
                <DropdownMenu.Item
                  key={mode}
                  disabled={!enabled}
                  onSelect={() => {
                    menuFocus.current = tile();
                    begin(mode);
                  }}
                >
                  {t(
                    mode === "move" ? "boards.gridMove" : "boards.gridResize",
                    { title: v.title },
                  )}
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
      <a href={href} onClick={openCardLink}>
        {v.title}
      </a>
      <span className="board-grid-status">{statusName}</span>
      <p>{card.kind === "note" ? card.note.excerpt : card.task.description}</p>
      {card.kind === "task" && size !== "small" && (
        <RecordedProgress
          percent={card.task.progress.percent}
          label={v.title}
        />
      )}
    </article>
  );
}
