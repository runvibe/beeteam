import { useState } from "react";
import { t } from "@/i18n";
import type { ObjectController } from "./object-controller";
import type { CanvasSession } from "./session";
import {
  bufferOf,
  type ObjectBuffer,
  type Endpoint,
  type BoardObject,
} from "./types";
import { colors, objectBounds, ObjectVisual } from "./object-visual";
import { anchorPoint, resolveEndpoint } from "./connector-resolution";
import type { objectRegistry } from "./object-registry";
import { snap } from "./tool-controller";
export function ObjectToolbar({
  controller: c,
  session,
  registry,
  readOnly,
  onContinue,
}: {
  controller: ObjectController;
  session: CanvasSession;
  registry: ReturnType<typeof objectRegistry>;
  readOnly: boolean;
  onContinue: () => void;
}) {
  const s = c.snapshot(),
    b = s.buffer;
  const [remote, setRemote] = useState<BoardObject>(),
    [error, setError] = useState(false);
  const edit = (fn: (draft: ObjectBuffer) => void) => {
    const next = bufferOf(b);
    fn(next);
    session.edit(c, next);
  };
  const run = async (fn: () => Promise<unknown>) => {
    try {
      setError(false);
      await fn();
    } catch {
      setError(true);
    }
  };
  const f = objectBounds(b, registry);
  return (
    <div className="canvas-properties" data-text-toolbar>
      <strong>{t(`canvas.${b.kind}`)}</strong>
      <span role="status">
        {t(`canvas.save.${s.incomplete ? "incomplete" : s.phase}`)}
      </span>
      {error && <span role="alert">{t("canvas.actionError")}</span>}
      {!s.durable && <span role="alert">{t("canvas.notDurable")}</span>}
      {s.incomplete ? (
        <>
          <button disabled={readOnly} onClick={onContinue}>
            {t("canvas.continue")}
          </button>
          <button disabled={readOnly} onClick={() => session.complete(c, b)}>
            {t("canvas.saveSegment")}
          </button>
          <button
            disabled={readOnly}
            onClick={() => void run(() => session.discard(c))}
          >
            {t("canvas.discard")}
          </button>
        </>
      ) : (
        <>
          <fieldset
            disabled={
              readOnly ||
              session.history.busy ||
              !!session.history.pending ||
              c.locked() ||
              s.phase === "conflict"
            }
          >
            {b.kind !== "image" && (
              <>
                <label>
                  {t("canvas.color")}
                  <select
                    value={b.style.color}
                    onChange={(e) =>
                      edit((d) => {
                        d.style.color = e.target.value;
                      })
                    }
                  >
                    {Object.keys(colors).map((k) => (
                      <option key={k} value={k}>
                        {t(`boardText.${k}`)}
                      </option>
                    ))}
                  </select>
                </label>
                {b.kind === "shape" && (
                  <label>
                    {t("canvas.fill")}
                    <select
                      value={b.style.fill}
                      onChange={(e) =>
                        edit((d) => {
                          d.style.fill = e.target.value;
                        })
                      }
                    >
                      {["none", ...Object.keys(colors)].map((k) => (
                        <option key={k} value={k}>
                          {t(k === "none" ? "canvas.none" : `boardText.${k}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  {t("canvas.width")}
                  <select
                    value={b.style.width}
                    onChange={(e) =>
                      edit((d) => {
                        d.style.width = Number(e.target.value);
                      })
                    }
                  >
                    {[1, 2, 4, 8].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("canvas.dash")}
                  <select
                    value={b.style.dash}
                    onChange={(e) =>
                      edit((d) => {
                        d.style.dash = e.target.value as "solid" | "dashed";
                      })
                    }
                  >
                    {["solid", "dashed"].map((k) => (
                      <option key={k} value={k}>
                        {t(`canvas.${k}`)}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            <label>
              {t("canvas.opacity")}
              <select
                value={b.style.opacity}
                onChange={(e) =>
                  edit((d) => {
                    d.style.opacity = Number(e.target.value);
                  })
                }
              >
                {[0.15, 0.4, 1].map((n) => (
                  <option key={n} value={n}>
                    {n * 100}%
                  </option>
                ))}
              </select>
            </label>
            {"frame" in b.geometry &&
              (["x", "y", "w", "h"] as const).map((k) => (
                <label key={k}>
                  {t(`canvas.${k}`)}
                  <input
                    type="number"
                    step="12"
                    value={f[k]}
                    onChange={(e) => {
                      const value = Number(e.target.value);
                      if (!Number.isFinite(value)) return;
                      edit((d) => {
                        if ("frame" in d.geometry) {
                          const next =
                            k === "w" || k === "h"
                              ? Math.max(12, Math.min(9600, snap(value)))
                              : snap(value);
                          if (
                            d.kind === "image" &&
                            d.geometry.lockAspect &&
                            (k === "w" || k === "h")
                          ) {
                            const other = k === "w" ? "h" : "w";
                            d.geometry.frame[other] = Math.max(
                              12,
                              Math.min(9600, snap((next * f[other]) / f[k])),
                            );
                          }
                          d.geometry.frame[k] = next;
                        }
                      });
                    }}
                  />
                </label>
              ))}
            {b.kind === "shape" && (
              <label>
                {t("canvas.shape")}
                <select
                  value={b.geometry.shape}
                  onChange={(e) =>
                    edit((d) => {
                      if (d.kind === "shape")
                        d.geometry.shape = e.target
                          .value as typeof d.geometry.shape;
                    })
                  }
                >
                  {["rectangle", "ellipse", "diamond"].map((k) => (
                    <option key={k} value={k}>
                      {t(`canvas.${k}`)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {b.kind === "image" && (
              <>
                <label>
                  {t("canvas.alt")}
                  <input
                    value={b.geometry.alt}
                    maxLength={2000}
                    onChange={(e) =>
                      edit((d) => {
                        if (d.kind === "image") d.geometry.alt = e.target.value;
                      })
                    }
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={b.geometry.lockAspect}
                    onChange={(e) =>
                      edit((d) => {
                        if (d.kind === "image")
                          d.geometry.lockAspect = e.target.checked;
                      })
                    }
                  />
                  {t("canvas.aspect")}
                </label>
              </>
            )}
            {(b.kind === "arrow" || b.kind === "connector") && (
              <>
                <label>
                  {t("canvas.route")}
                  <select
                    value={b.geometry.route}
                    onChange={(e) =>
                      edit((d) => {
                        if (d.kind === "arrow" || d.kind === "connector")
                          d.geometry.route = e.target.value as
                            "straight" | "elbow";
                      })
                    }
                  >
                    {["straight", "elbow"].map((k) => (
                      <option key={k} value={k}>
                        {t(`canvas.${k}`)}
                      </option>
                    ))}
                  </select>
                </label>
                {(["start", "end"] as const).map((side) => (
                  <div className="canvas-endpoint" key={side}>
                    <label>
                      {t(`canvas.${side}`)}
                      <select
                        value={b.style[side]}
                        onChange={(e) =>
                          edit((d) => {
                            d.style[side] = e.target.value as "none" | "arrow";
                          })
                        }
                      >
                        <option value="none">{t("canvas.none")}</option>
                        <option value="arrow">{t("canvas.arrow")}</option>
                      </select>
                    </label>
                    {b.kind === "connector" && (
                      <label>
                        {t("canvas.target")}
                        <select
                          value={
                            b.geometry[side].kind === "bound"
                              ? b.geometry[side].target.id
                              : ""
                          }
                          onChange={(e) =>
                            edit((d) => {
                              if (d.kind !== "connector") return;
                              const target = registry.entries.find(
                                  (v) => v.target.id === e.target.value,
                                ),
                                previous = resolveEndpoint(
                                  d.geometry[side],
                                  registry,
                                ).point;
                              d.geometry[side] = target
                                ? {
                                    kind: "bound",
                                    target: target.target,
                                    anchor: { side: "right", offset: 0.5 },
                                    fallback: anchorPoint(
                                      target.frame,
                                      "right",
                                      0.5,
                                    ),
                                  }
                                : { kind: "free", point: previous };
                            })
                          }
                        >
                          <option value="">{t("canvas.freePoint")}</option>
                          <CurrentBindingOption
                            endpoint={b.geometry[side]}
                            registry={registry}
                          />
                          {registry.entries
                            .filter(
                              (v) =>
                                v.state === "visible" &&
                                !(
                                  b.geometry[side === "start" ? "end" : "start"]
                                    .kind === "bound" &&
                                  (
                                    b.geometry[
                                      side === "start" ? "end" : "start"
                                    ] as Extract<Endpoint, { kind: "bound" }>
                                  ).target.id === v.target.id
                                ),
                            )
                            .map((v) => (
                              <option
                                key={`${v.target.kind}:${v.target.id}`}
                                value={v.target.id}
                              >
                                {v.label || t(`canvas.${v.target.kind}`)}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                    {b.geometry[side].kind === "bound" ? (
                      <label>
                        {t("canvas.anchor")}
                        <select
                          value={b.geometry[side].anchor.side}
                          onChange={(e) =>
                            edit((d) => {
                              if (d.kind !== "arrow" && d.kind !== "connector")
                                return;
                              const end = d.geometry[side];
                              if (end.kind === "bound") {
                                end.anchor.side = e.target
                                  .value as typeof end.anchor.side;
                                end.fallback = resolveEndpoint(
                                  end,
                                  registry,
                                ).point;
                              }
                            })
                          }
                        >
                          {["top", "right", "bottom", "left"].map((k) => (
                            <option key={k} value={k}>
                              {t(`canvas.${k}`)}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      (["x", "y"] as const).map((axis) => (
                        <label key={axis}>
                          {t(`canvas.${axis}`)}
                          <input
                            type="number"
                            step="12"
                            value={
                              (
                                b.geometry[side] as Extract<
                                  Endpoint,
                                  { kind: "free" }
                                >
                              ).point[axis]
                            }
                            onChange={(e) =>
                              edit((d) => {
                                if (
                                  d.kind !== "arrow" &&
                                  d.kind !== "connector"
                                )
                                  return;
                                const end = d.geometry[side];
                                if (end.kind === "free")
                                  end.point[axis] = snap(
                                    Number(e.target.value),
                                  );
                              })
                            }
                          />
                        </label>
                      ))
                    )}
                  </div>
                ))}
              </>
            )}
            <button
              onClick={() =>
                edit((d) => {
                  const top = registry.maxZ;
                  if ("frame" in d.geometry)
                    d.geometry.frame.z = Math.min(
                      Number.MAX_SAFE_INTEGER,
                      top + 1,
                    );
                  else
                    d.geometry.z = Math.min(Number.MAX_SAFE_INTEGER, top + 1);
                })
              }
            >
              {t("canvas.front")}
            </button>
            <button
              onClick={() =>
                edit((d) => {
                  if ("frame" in d.geometry) d.geometry.frame.z = 0;
                  else d.geometry.z = 0;
                })
              }
            >
              {t("canvas.back")}
            </button>
            <button onClick={() => void run(() => session.remove(c))}>
              {t("canvas.delete")}
            </button>
          </fieldset>
          {s.phase === "conflict" ? (
            <>
              <button
                onClick={() =>
                  void run(async () => {
                    setRemote(await c.remote());
                  })
                }
              >
                {t("canvas.compare")}
              </button>
              {remote && (
                <>
                  <p>{t("canvas.conflictExplanation")}</p>
                  <div className="canvas-comparison">
                    {[b, remote].map((value, i) => {
                      const frame = objectBounds(value, registry),
                        scale = Math.min(1, 160 / Math.max(frame.w, frame.h));
                      return (
                        <figure key={i}>
                          <figcaption>
                            {t(i ? "boardText.server" : "boardText.local")}
                          </figcaption>
                          <div
                            style={{
                              width: 160,
                              height: 160,
                              overflow: "hidden",
                            }}
                          >
                            <div
                              style={{
                                transform: `scale(${scale})`,
                                transformOrigin: "top left",
                                width: frame.w,
                                height: frame.h,
                              }}
                            >
                              <ObjectVisual
                                buffer={value}
                                registry={registry}
                                api={session.api}
                                id={`compare-${i}`}
                              />
                            </div>
                          </div>
                        </figure>
                      );
                    })}
                  </div>
                  <button onClick={() => void run(() => c.resolve(false))}>
                    {t("canvas.useRemote")}
                  </button>
                  <button onClick={() => void run(() => c.resolve(true))}>
                    {t("canvas.keepLocal")}
                  </button>
                </>
              )}
            </>
          ) : (
            s.phase !== "saved" && (
              <button disabled={readOnly} onClick={() => void c.flush()}>
                {t("common.tryAgain")}
              </button>
            )
          )}
        </>
      )}
    </div>
  );
}

function CurrentBindingOption({
  endpoint,
  registry,
}: {
  endpoint: Endpoint;
  registry: ReturnType<typeof objectRegistry>;
}) {
  if (
    endpoint.kind !== "bound" ||
    registry.entries.some(
      (e) =>
        e.target.id === endpoint.target.id &&
        e.target.kind === endpoint.target.kind &&
        e.state === "visible",
    )
  )
    return null;
  const state = registry.resolve(endpoint.target).state;
  return (
    <option value={endpoint.target.id} disabled>
      {t(`canvas.targetState.${state}`)} · {t(`canvas.${endpoint.target.kind}`)}{" "}
      · {endpoint.target.id}
    </option>
  );
}
