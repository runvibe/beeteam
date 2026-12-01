import {
  startTransition,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type PointerEvent,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { v7 } from "uuid";
import { t } from "@/i18n";
import type { BoardObjectsApi } from "@/api/board-objects";
import {
  FreeCanvas,
  type CanvasBridge,
  type CanvasContext,
} from "../board-grid/free-canvas";
import { clampCamera, freeGridBackground } from "../board-grid/free-geometry";
import type { TextSession } from "../board-text/use-board-texts";
import type { TextSummary } from "../board-text/types";
import { useCanvasSession } from "./session";
import { CanvasToolController, snap, type CanvasTool } from "./tool-controller";
import { objectRegistry, pickBinding } from "./object-registry";
import { ObjectVisual, objectBounds } from "./object-visual";
import { ObjectToolbar } from "./object-toolbar";
import { resolveConnector, anchorPoint } from "./connector-resolution";
import { binaryDraftStore } from "./binary-draft-store";
import type { ObjectController } from "./object-controller";
import {
  bufferOf,
  defaultObjectStyle,
  type ObjectBuffer,
  type Point,
  type Endpoint,
} from "./types";
import "./board-canvas.css";
import { CanvasToolbar } from "./canvas-toolbar";
type Props = ComponentProps<typeof FreeCanvas> & {
  boardId: string;
  api: BoardObjectsApi;
  textSession: TextSession;
  textTargets: TextSummary[];
  deselectText: () => void;
  readOnly: boolean;
};
type Gesture = {
  pointer: number;
  origin: Point;
  screen: Point;
  context: CanvasContext;
  mode: "create" | "move" | "resize" | "start" | "end" | "pan";
  id?: string;
  controller?: Promise<ObjectController>;
  original?: ObjectBuffer;
  checkpoint?: ObjectController;
  checkpointAt: number;
  checkpointOriginal?: ObjectBuffer;
  expected?: { version?: number; baseEpoch: number };
  panCamera?: CanvasContext["camera"];
  startBinding?: Endpoint | null;
  target: HTMLElement;
};
export function DrawingCanvas({
  boardId,
  api,
  textSession,
  textTargets,
  deselectText,
  readOnly: boardReadOnly,
  texts,
  ...props
}: Props) {
  const { session, objects, complete, error, reload } = useCanvasSession(
    boardId,
    api,
    textSession,
    boardReadOnly,
  );
  const client = useQueryClient();
  const resume = useRef<ObjectController | null>(null),
    space = useRef(false);
  async function travel(redo = false) {
    await session.travel(redo);
    void client.invalidateQueries({ queryKey: ["board-cards", boardId] });
    void client.invalidateQueries({ queryKey: ["board-texts", boardId] });
  }
  const readOnly = boardReadOnly || !session.owner;
  const [tool, setTool] = useState<CanvasTool>("select"),
    [shape, setShape] = useState<"rectangle" | "ellipse" | "diamond">(
      "rectangle",
    ),
    [selected, setSelected] = useState("");
  const [preview, setPreview] = useState<ObjectBuffer | null>(null),
    [notice, setNotice] = useState("");
  const tools = useRef(new CanvasToolController()),
    gesture = useRef<Gesture | null>(null),
    previewRef = useRef<ObjectBuffer | null>(null),
    fileInput = useRef<HTMLInputElement>(null),
    contextRef = useRef<CanvasContext>({
      camera: props.layout.camera,
      cards: props.layout.cards,
      viewport: null,
    });
  const registry = objectRegistry(
    props.byId,
    props.layout.cards,
    props.ids,
    textTargets,
    objects,
    complete && props.complete && !!texts?.complete,
  );
  const registryRef = useRef(registry);
  registryRef.current = registry;
  const touches = useRef(new Map<number, Point>()),
    pinch = useRef<{
      distance: number;
      center: Point;
      camera: CanvasContext["camera"];
    } | null>(null);
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const controller = selected ? session.find(selected) : undefined;
  const put = (b: ObjectBuffer | null) => {
    previewRef.current = b;
    setPreview(b);
  };
  const fail = () => setNotice(t("canvas.actionError"));
  const choose = (next: CanvasTool) => {
    cancel();
    resume.current = null;
    textSession.history.close();
    deselectText();
    setSelected("");
    setTool(next);
  };
  function cancel() {
    const g = gesture.current;
    gesture.current = null;
    if (g?.panCamera) {
      const world =
        g.context.viewport?.querySelector<HTMLElement>(".board-free-world");
      if (world)
        world.style.transform = `translate(${g.context.camera.x}px,${g.context.camera.y}px) scale(${g.context.camera.scale})`;
      if (g.context.viewport)
        Object.assign(
          g.context.viewport.style,
          freeGridBackground(g.context.camera),
        );
    }
    tools.current.cancel();
    put(null);
    if (g?.checkpoint) {
      if (g.checkpointOriginal)
        void g.checkpoint.checkpoint(g.checkpointOriginal).catch(fail);
      else void session.discard(g.checkpoint).catch(fail);
    }
    if (g?.target.hasPointerCapture(g.pointer))
      g.target.releasePointerCapture(g.pointer);
  }
  useEffect(
    () => () => {
      const g = gesture.current;
      if (g?.checkpoint)
        void g.checkpoint.checkpoint(
          previewRef.current ?? g.checkpoint.snapshot().buffer,
        );
    },
    [],
  );
  useEffect(() => {
    if (readOnly) cancel();
  }, [readOnly]);
  useEffect(() => {
    const blur = () => {
        space.current = false;
        cancel();
      },
      up = (e: globalThis.KeyboardEvent) => {
        if (e.code === "Space") space.current = false;
      };
    window.addEventListener("blur", blur);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("blur", blur);
      window.removeEventListener("keyup", up);
    };
  }, []);
  function world(
    e: { clientX: number; clientY: number },
    context: CanvasContext,
  ): Point {
    const r = context.viewport!.getBoundingClientRect();
    return {
      x: (e.clientX - r.left - context.camera.x) / context.camera.scale,
      y: (e.clientY - r.top - context.camera.y) / context.camera.scale,
    };
  }
  function adjust(b: ObjectBuffer, g: Gesture, p: Point, alt: boolean) {
    if (b.kind === "shape" && g.mode === "create") b.geometry.shape = shape;
    if (b.kind === "connector" && g.mode === "create") {
      if (g.startBinding) b.geometry.start = g.startBinding;
      b.geometry.end = (!alt &&
        pickBinding(
          p,
          registryRef.current,
          g.context.camera.scale,
          b.geometry.start.kind === "bound"
            ? b.geometry.start.target
            : undefined,
        )) || { kind: "free", point: { x: snap(p.x), y: snap(p.y) } };
    }
    return b;
  }
  function capture(e: PointerEvent<HTMLDivElement>, g: Gesture) {
    gesture.current = g;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
    e.stopPropagation();
  }
  function pointer(
    phase: "down" | "move" | "up" | "cancel",
    e: PointerEvent<HTMLDivElement>,
    context: CanvasContext,
  ) {
    contextRef.current = context;
    const target = e.target as HTMLElement;
    if (
      target.closest(
        "[data-text-toolbar],input,textarea,select,button,a,[contenteditable]:not([contenteditable=false])",
      ) &&
      !gesture.current
    )
      return;
    if (e.pointerType === "touch") {
      if (phase === "down")
        touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (phase === "move" && touches.current.has(e.pointerId))
        touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.current.size >= 2) {
        const [a, b] = [...touches.current.values()],
          center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          distance = Math.hypot(b.x - a.x, b.y - a.y);
        if (!pinch.current) {
          cancel();
          pinch.current = { distance, center, camera: context.camera };
        } else if (phase === "move") {
          const start = pinch.current,
            r = context.viewport!.getBoundingClientRect(),
            scale = Math.min(
              2,
              Math.max(
                0.00001,
                (start.camera.scale * distance) / Math.max(1, start.distance),
              ),
            ),
            factor = scale / start.camera.scale;
          props.act({
            type: "setFreeCamera",
            camera: clampCamera({
              scale,
              x:
                center.x -
                r.left -
                (start.center.x - r.left - start.camera.x) * factor,
              y:
                center.y -
                r.top -
                (start.center.y - r.top - start.camera.y) * factor,
            }),
          });
        }
        e.preventDefault();
        e.stopPropagation();
      }
      if (phase === "up" || phase === "cancel")
        touches.current.delete(e.pointerId);
      if (pinch.current) {
        if (!touches.current.size) pinch.current = null;
        return;
      }
    }
    if (phase === "cancel") {
      if (gesture.current?.pointer === e.pointerId) cancel();
      return;
    }
    const p = world(e, context),
      screen = { x: e.clientX, y: e.clientY };
    if (phase === "down") {
      if (gesture.current || (e.button !== 0 && e.button !== 1)) return;
      const objectId = target.closest<HTMLElement>("[data-canvas-object]")
        ?.dataset.canvasObject;
      if (target.closest("[data-board-text]") && tool === "select") {
        setSelected("");
        return;
      }
      const base: Gesture = {
        pointer: e.pointerId,
        origin: p,
        screen,
        context,
        mode: "create",
        checkpointAt: performance.now(),
        target: e.currentTarget,
      };
      if (tool === "pan" || space.current || e.button === 1) {
        capture(e, { ...base, mode: "pan" });
        return;
      }
      if (readOnly || session.history.busy || session.history.pending) return;
      if (tool === "text") {
        texts?.create(p.x, p.y);
        setTool("select");
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (tool === "select") {
        if (!objectId) {
          setSelected("");
          return;
        }
        deselectText();
        setSelected(objectId);
        textSession.history.close();
        const opening = session.open(objectId);
        const mode = (target.closest<HTMLElement>("[data-object-handle]")
          ?.dataset.objectHandle ?? "move") as Gesture["mode"];
        const g = { ...base, id: objectId, controller: opening, mode };
        capture(e, g);
        void opening
          .then((c) => {
            if (gesture.current === g) {
              g.original = bufferOf(c.snapshot().buffer);
              g.expected = {
                version: c.snapshot().base?.version,
                baseEpoch: c.snapshot().baseEpoch,
              };
              put(g.original);
            }
          })
          .catch(() => {
            cancel();
            fail();
          });
        return;
      }
      if (tool === "image") {
        fileInput.current?.click();
        return;
      }
      deselectText();
      setSelected("");
      const top = Math.max(
        0,
        ...objects.map((o) => objectBounds(o, registryRef.current).z),
        ...textTargets.map((t) => t.frame.z),
        ...Object.values(context.cards).map((c) => c.z),
      );
      tools.current.begin(
        tool,
        e.pointerId,
        p,
        screen,
        defaultObjectStyle,
        Math.min(Number.MAX_SAFE_INTEGER, top + 1),
        e.pointerType === "pen" ? e.pressure || 0.5 : 0.5,
      );
      const continued = tool === "pen" ? resume.current : null;
      resume.current = null;
      if (continued?.snapshot().buffer.kind === "stroke")
        tools.current.resume(
          continued.snapshot().buffer as Extract<
            ObjectBuffer,
            { kind: "stroke" }
          >,
        );
      const g = {
        ...base,
        ...(continued
          ? {
              checkpoint: continued,
              checkpointOriginal: bufferOf(continued.snapshot().buffer),
            }
          : {}),
        startBinding:
          tool === "connector" && !e.altKey
            ? pickBinding(p, registryRef.current, context.camera.scale)
            : null,
      };
      capture(e, g);
      put(adjust(tools.current.preview()!, g, p, e.altKey));
      return;
    }
    const g = gesture.current;
    if (!g || g.pointer !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    if (phase === "move") {
      if (g.mode === "pan") {
        g.panCamera = clampCamera({
          ...g.context.camera,
          x: g.context.camera.x + e.clientX - g.screen.x,
          y: g.context.camera.y + e.clientY - g.screen.y,
        });
        const world =
          context.viewport?.querySelector<HTMLElement>(".board-free-world");
        if (world)
          world.style.transform = `translate(${g.panCamera.x}px,${g.panCamera.y}px) scale(${g.panCamera.scale})`;
        if (context.viewport)
          Object.assign(
            context.viewport.style,
            freeGridBackground(g.panCamera),
          );
        return;
      }
      if (
        g.context.camera.scale !== context.camera.scale ||
        g.context.camera.x !== context.camera.x ||
        g.context.camera.y !== context.camera.y
      ) {
        cancel();
        return;
      }
      if (g.mode === "create") {
        const coalesced = e.nativeEvent.getCoalescedEvents?.() ?? [
          e.nativeEvent,
        ];
        for (const sample of coalesced.length ? coalesced : [e.nativeEvent])
          tools.current.move(
            e.pointerId,
            world(sample, context),
            { x: sample.clientX, y: sample.clientY },
            e.pointerType === "pen" ? sample.pressure || 0.5 : 0.5,
          );
        const b = tools.current.preview();
        if (b) {
          adjust(b, g, p, e.altKey);
          put(b);
          if (tool === "pen" && performance.now() - g.checkpointAt >= 500) {
            g.checkpointAt = performance.now();
            if (!g.checkpoint) g.checkpoint = session.create(b, true);
            else void g.checkpoint.checkpoint(b).catch(fail);
          }
        }
        if (
          tools.current.samples.length >= 8192 ||
          tools.current.limited ||
          (previewRef.current &&
            new TextEncoder().encode(JSON.stringify(previewRef.current))
              .length > 500000)
        ) {
          finish(g);
          setNotice(t("canvas.segmentLimit"));
        }
        return;
      }
      if (!g.original) return;
      const b = bufferOf(g.original),
        dx = p.x - g.origin.x,
        dy = p.y - g.origin.y;
      if ("frame" in b.geometry) {
        const f = b.geometry.frame,
          old = objectBounds(g.original, registryRef.current);
        if (g.mode === "resize") {
          f.w = Math.max(12, Math.min(9600, snap(old.w + dx)));
          f.h =
            b.kind === "image" && b.geometry.lockAspect
              ? Math.max(12, Math.min(9600, snap((f.w * old.h) / old.w)))
              : Math.max(12, Math.min(9600, snap(old.h + dy)));
        } else {
          f.x = snap(old.x + dx);
          f.y = snap(old.y + dy);
        }
      } else if (b.kind === "arrow" || b.kind === "connector") {
        if (g.mode === "start" || g.mode === "end") {
          const other = b.geometry[g.mode === "start" ? "end" : "start"];
          b.geometry[g.mode] = (b.kind === "connector" &&
            !e.altKey &&
            pickBinding(
              p,
              registryRef.current,
              context.camera.scale,
              other.kind === "bound" ? other.target : undefined,
            )) || { kind: "free", point: { x: snap(p.x), y: snap(p.y) } };
        } else
          for (const side of ["start", "end"] as const) {
            const end = b.geometry[side];
            if (end.kind === "free") {
              end.point.x = snap(end.point.x + dx);
              end.point.y = snap(end.point.y + dy);
            }
          }
      }
      put(b);
    } else if (phase === "up") finish(g);
  }
  function finish(g: Gesture) {
    const b = previewRef.current;
    if (g.panCamera)
      startTransition(() =>
        props.act({ type: "setFreeCamera", camera: g.panCamera! }),
      );
    gesture.current = null;
    put(null);
    if (g.mode === "create") {
      const created = tools.current.finish(g.pointer);
      if (b && created) {
        const c = g.checkpoint;
        if (c) session.complete(c, b);
        else session.create(b);
        setSelected(c?.draftId ?? [...session.controllers.keys()].at(-1) ?? "");
        setTool(b.kind === "stroke" ? "pen" : "select");
      } else if (g.checkpoint) void session.discard(g.checkpoint).catch(fail);
    } else if (
      b &&
      g.controller &&
      g.original &&
      JSON.stringify(b) !== JSON.stringify(g.original)
    )
      void g.controller
        .then((c) => {
          if (!readOnlyRef.current && !session.edit(c, b, g.expected))
            setNotice(t("canvas.gestureChanged"));
        })
        .catch(fail);
    if (g.target.hasPointerCapture(g.pointer))
      g.target.releasePointerCapture(g.pointer);
  }
  async function ingest(files: File[], point?: Point) {
    if (readOnly || session.history.busy || session.history.pending) return;
    if (files.length > 10) {
      setNotice(t("canvas.batchLimit"));
      return;
    }
    const context = contextRef.current,
      r = context.viewport?.getBoundingClientRect(),
      origin = point ?? {
        x: ((r?.width ?? 800) / 2 - context.camera.x) / context.camera.scale,
        y: ((r?.height ?? 600) / 2 - context.camera.y) / context.camera.scale,
      };
    for (const [index, file] of files.entries())
      try {
        if (
          !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
          file.size > 10 * 1024 * 1024
        )
          throw Error("invalid_image");
        const bitmap = await createImageBitmap(file);
        const width = bitmap.width,
          height = bitmap.height;
        bitmap.close();
        if (width > 8192 || height > 8192 || width * height > 16000000)
          throw Error("invalid_dimensions");
        const id = v7(),
          stored = await binaryDraftStore.put(id, file),
          scale = Math.min(1, 480 / Math.max(width, height));
        const b: ObjectBuffer = {
          kind: "image",
          geometry: {
            frame: {
              x: snap(origin.x + index * 24),
              y: snap(origin.y + index * 24),
              w: Math.max(12, snap(width * scale)),
              h: Math.max(12, snap(height * scale)),
              z: Math.min(
                Number.MAX_SAFE_INTEGER,
                registryRef.current.maxZ + index + 1,
              ),
            },
            assetId: "",
            alt: file.name,
            lockAspect: true,
          },
          style: { ...defaultObjectStyle },
        };
        const c = await session.image(b, {
          id,
          ...stored,
          name: file.name,
          type: file.type,
        });
        setSelected(c.draftId);
        setTool("select");
      } catch {
        setNotice(t("canvas.imageRejected", { name: file.name }));
      }
  }
  const bridge: CanvasBridge = {
    complete: complete && !!texts?.complete,
    frames: [
      ...(texts?.frames ?? []),
      ...objects.map((o) => objectBounds(o, registryRef.current)),
    ],
    placing: false,
    doubleClick: tool === "select",
    create: (x, y) => {
      setSelected("");
      texts?.create(x, y);
    },
    pointer,
    drop: (e, context) => {
      if (
        (e.target as HTMLElement).closest(
          "input,textarea,[contenteditable=true]",
        )
      )
        return;
      if (e.dataTransfer.files.length) {
        e.preventDefault();
        void ingest(Array.from(e.dataTransfer.files), world(e, context));
      }
    },
    paste: (e, context) => {
      if (
        (e.target as HTMLElement).closest(
          "input,textarea,[contenteditable=true]",
        )
      )
        return;
      const files = Array.from(e.clipboardData.files);
      if (files.length) {
        contextRef.current = context;
        e.preventDefault();
        void ingest(files);
      }
    },
    key: (e) => {
      if (e.nativeEvent.isComposing) return;
      const editing = (e.target as HTMLElement).closest(
        "input,textarea,[contenteditable=true],select",
      );
      if (editing && !(e.target as HTMLElement).matches("[data-text-editor]"))
        return;
      if (e.key === "Escape") {
        cancel();
        setTool("select");
        setSelected("");
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        ["z", "y"].includes(e.key.toLowerCase())
      ) {
        if (!readOnly) {
          e.preventDefault();
          e.stopPropagation();
          void travel(e.key.toLowerCase() === "y" || e.shiftKey);
        }
        return;
      }
      if (editing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (
        e.code === "Space" &&
        !(e.target as HTMLElement).closest("[data-id]")
      ) {
        space.current = true;
        e.preventDefault();
        return;
      }
      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        controller &&
        !readOnly
      ) {
        e.preventDefault();
        void session.remove(controller).catch(fail);
        return;
      }
      if (
        selected &&
        controller &&
        ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) &&
        !readOnly
      ) {
        const b = bufferOf(controller.snapshot().buffer);
        if ("frame" in b.geometry) {
          e.preventDefault();
          b.geometry.frame.x = snap(
            b.geometry.frame.x +
              (e.key === "ArrowLeft" ? -12 : e.key === "ArrowRight" ? 12 : 0),
          );
          b.geometry.frame.y = snap(
            b.geometry.frame.y +
              (e.key === "ArrowUp" ? -12 : e.key === "ArrowDown" ? 12 : 0),
          );
          session.edit(controller, b);
        }
        return;
      }
      const shortcut: Record<string, CanvasTool> = {
        v: "select",
        h: "pan",
        t: "text",
        p: "pen",
        r: "shape",
        o: "shape",
        l: "arrow",
        a: "arrow",
        c: "connector",
      };
      if (shortcut[e.key.toLowerCase()]) {
        e.preventDefault();
        if (e.key.toLowerCase() === "r") setShape("rectangle");
        if (e.key.toLowerCase() === "o") setShape("ellipse");
        choose(shortcut[e.key.toLowerCase()]);
      }
    },
    controls: (center) => (
      <CanvasToolbar
        tool={tool}
        shape={shape}
        selected={selected}
        objects={objects}
        readOnly={readOnly}
        busy={session.history.busy}
        pendingDirection={session.history.pendingRedo}
        undo={!!session.history.undoStack.length}
        redo={!!session.history.redoStack.length}
        setShape={setShape}
        choose={(value) =>
          value === "image" ? fileInput.current?.click() : choose(value)
        }
        travel={(redo) => void travel(redo)}
        select={(id) => {
          setSelected(id);
          deselectText();
          if (id) void session.open(id).catch(fail);
        }}
        createCenter={(value) => {
          choose(value);
          if (value === "text") {
            center();
            setTool("select");
            return;
          }
          const context = contextRef.current,
            r = context.viewport?.getBoundingClientRect(),
            p = {
              x: snap(
                ((r?.width ?? 800) / 2 - context.camera.x) /
                  context.camera.scale,
              ),
              y: snap(
                ((r?.height ?? 600) / 2 - context.camera.y) /
                  context.camera.scale,
              ),
            };
          const z = Math.min(
            Number.MAX_SAFE_INTEGER,
            Math.max(
              0,
              ...objects.map((o) => objectBounds(o, registryRef.current).z),
              ...Object.values(context.cards).map((c) => c.z),
              ...textTargets.map((t) => t.frame.z),
            ) + 1,
          );
          tools.current.begin(value, 0, p, p, defaultObjectStyle, z, 0.5);
          tools.current.move(
            0,
            { x: p.x + 120, y: p.y + 120 },
            { x: p.x + 120, y: p.y + 120 },
            0.5,
          );
          const b = tools.current.finish(0);
          if (b) {
            if (b.kind === "shape") b.geometry.shape = shape;
            const c = session.create(b);
            setSelected(c.draftId);
            setTool("select");
          }
        }}
      />
    ),
    render: (camera, cards) => {
      contextRef.current = { ...contextRef.current, camera, cards };
      const drawn = objects.map((o) =>
          gesture.current?.id === o.id && preview ? { ...o, ...preview } : o,
        ),
        registry = objectRegistry(
          props.byId,
          cards,
          props.ids,
          textTargets,
          drawn,
          complete && props.complete && !!texts?.complete,
        );
      registryRef.current = registry;
      return (
        <>
          {texts?.render(camera, cards)}
          {drawn
            .filter(
              (o) =>
                !gesture.current?.checkpoint ||
                o.id !== gesture.current.checkpoint.draftId,
            )
            .map((o) => {
              const f = objectBounds(o, registry),
                chosen =
                  selected === o.id || selected === session.find(o.id)?.draftId;
              if (
                (o.kind === "connector" || o.kind === "arrow") &&
                resolveConnector(o, registry).visibility !== "visible"
              )
                return null;
              if (
                !chosen &&
                (f.x * camera.scale + camera.x + f.w * camera.scale < -300 ||
                  f.y * camera.scale + camera.y + f.h * camera.scale < -300 ||
                  f.x * camera.scale + camera.x > window.innerWidth + 300 ||
                  f.y * camera.scale + camera.y > window.innerHeight + 300)
              )
                return null;
              const line =
                o.kind === "arrow" || o.kind === "connector"
                  ? resolveConnector(o, registry)
                  : null;
              return (
                <li
                  key={o.id}
                  data-canvas-object={o.id}
                  className={`canvas-object${chosen ? " is-selected" : ""}${line ? " is-line" : ""}`}
                  style={
                    {
                      left: f.x,
                      top: f.y,
                      width: f.w,
                      height: f.h,
                      zIndex: f.z,
                      "--handle-scale": 1 / camera.scale,
                    } as React.CSSProperties
                  }
                  tabIndex={0}
                  aria-label={t(`canvas.${o.kind}`)}
                  onFocus={() => {
                    setSelected(o.id);
                    void session.open(o.id).catch(fail);
                  }}
                >
                  <ObjectVisual
                    buffer={o}
                    registry={registry}
                    api={api}
                    id={o.id}
                    scale={camera.scale}
                  />
                  {chosen &&
                    !readOnly &&
                    (line ? (
                      (["start", "end"] as const).map((side) => (
                        <span
                          key={side}
                          data-object-handle={side}
                          style={{
                            left: line[side].point.x - f.x,
                            top: line[side].point.y - f.y,
                          }}
                        />
                      ))
                    ) : (
                      <span data-object-handle="resize" />
                    ))}
                </li>
              );
            })}
          {preview &&
            gesture.current?.mode === "create" &&
            (() => {
              const f = objectBounds(preview, registry);
              return (
                <li
                  className="canvas-object canvas-preview"
                  style={{
                    left: f.x,
                    top: f.y,
                    width: f.w,
                    height: f.h,
                    zIndex: f.z,
                  }}
                >
                  <ObjectVisual
                    buffer={preview}
                    registry={registry}
                    api={api}
                    id="preview"
                    scale={camera.scale}
                  />
                </li>
              );
            })()}
          {tool === "connector" &&
            registry.entries
              .filter((v) => v.state === "visible")
              .map((v) =>
                (["top", "right", "bottom", "left"] as const).map((side) => {
                  const p = anchorPoint(v.frame, side, 0.5);
                  return (
                    <li
                      className="canvas-port"
                      key={`${v.target.kind}:${v.target.id}:${side}`}
                      style={{
                        left: p.x,
                        top: p.y,
                        transform: `translate(-50%,-50%) scale(${1 / camera.scale})`,
                      }}
                    />
                  );
                }),
              )}
        </>
      );
    },
  };
  const filtered = objects.filter(
    (o) =>
      o.kind === "connector" &&
      resolveConnector(o, registry).visibility === "filtered",
  ).length;
  return (
    <>
      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        hidden
        onChange={(e) => {
          void ingest(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      <FreeCanvas {...props} texts={bridge} />
      {controller && !controller.snapshot().base?.deletedAt && (
        <ObjectToolbar
          controller={controller}
          session={session}
          registry={registryRef.current}
          readOnly={readOnly}
          onContinue={() => {
            choose("pen");
            resume.current = controller;
            setNotice(t("canvas.continueHelp"));
          }}
        />
      )}
      {filtered > 0 && (
        <p role="status">{t("canvas.filtered", { count: filtered })}</p>
      )}
      {(notice || error || session.history.error) && (
        <p role="alert">
          {notice || t("canvas.actionError")}{" "}
          <button
            onClick={() => {
              setNotice("");
              void reload();
            }}
          >
            {t("common.tryAgain")}
          </button>
        </p>
      )}
    </>
  );
}
