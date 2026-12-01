/** Snapshot the whole card, even when dragging starts on its title link. */
export function noteDragPreview(card: HTMLElement, transfer: DataTransfer, clientX: number, clientY: number) {
  const rect = card.getBoundingClientRect();
  const appearance = getComputedStyle(card);
  const preview = card.cloneNode(true) as HTMLElement;
  preview.classList.remove("note-card-origin");
  preview.classList.add("note-card-drag-preview");
  preview.removeAttribute("data-note-id");
  preview.removeAttribute("data-task-id");
  preview.removeAttribute("data-board-task-id");
  preview.removeAttribute("data-parent-id");
  preview.removeAttribute("id");
  preview.querySelectorAll("[id]").forEach(node => node.removeAttribute("id"));
  preview.setAttribute("aria-hidden", "true");
  preview.inert = true;
  Object.assign(preview.style, {
    position: "fixed", left: `${rect.left}px`, top: `${rect.top}px`,
    width: `${rect.width}px`, height: `${rect.height}px`, margin: "0",
    backgroundColor: appearance.backgroundColor, color: appearance.color,
    borderRadius: appearance.borderRadius, opacity: "1", pointerEvents: "none",
  });
  document.body.appendChild(preview);
  transfer.setDragImage(preview, Math.max(0, Math.min(rect.width, clientX - rect.left)), Math.max(0, Math.min(rect.height, clientY - rect.top)));
  // Keep the snapshot stable until the browser captures it, then remove the DOM copy.
  const frame = requestAnimationFrame(() => preview.remove());
  return () => { cancelAnimationFrame(frame); preview.remove(); };
}
