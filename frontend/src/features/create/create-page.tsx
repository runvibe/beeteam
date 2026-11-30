import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { v7 } from "uuid";
import { useApi, useEntity } from "@/api/context";
import { useApiCompatibility } from "@/api/compatibility";
import { Button } from "@/components/ui/button";
import { useLocale, t as tr } from "@/i18n";
import { useDraftOwnership } from "@/state/draft-ownership";
import {
  currentUrl,
  goBack,
  navigate,
  replaceCanonicalUrl,
  safeOrigin,
  useLocation,
} from "@/routing/location";
import { AgentForm } from "./agent-form";
import { BoardForm } from "./board-form";
import {
  CreationController,
  type CreationDraftKind,
  type CreationKind,
  type DestinationField,
  type ParentDraft,
} from "./creation-controller";
import { creationDraftStore, type CreationStore } from "./creation-draft-store";
import {
  buildCreation,
  initialFields,
  validateCreation,
  type Fields,
  type FormErrors,
} from "./creation-fields";
import { CreationLayout } from "./creation-layout";
import {
  boardTaskMode,
  checkReferences,
  contextualFields,
} from "./creation-references";
import {
  applyChildResult,
  checkParent,
  childKind,
  creationDestination,
  creationKinds,
  draftPath,
  noteDestination,
  readCreationRoute,
  returnDestination,
  type CreationRoute,
} from "./creation-routing";
import { sendCreation } from "./creation-submit";
import { CreationSummary } from "./creation-summary";
import { ResourcePicker } from "./resource-picker";
import { SimilarNames } from "./similar-names";
import { StatusChoice, TaskForm } from "./task-form";
import { TeamForm } from "./team-form";
import { useCreationLeave } from "./use-creation-leave";

export type { CreationKind };

const listKeys = new Set([
  "agents",
  "teams",
  "boards",
  "tasks",
  "statuses",
  "board-view",
  "board",
  "members",
  "board-cards",
  "board-cards-first",
  "creation-drafts",
]);
const copyableParams = [
  "boardId",
  "teamId",
  "statusId",
  "from",
  "parentKind",
  "parentDraftId",
  "targetField",
];

export function CreatePage({
  kind,
  store = creationDraftStore,
}: {
  kind: CreationKind;
  store?: CreationStore;
}) {
  useLocale();
  const url = useLocation();
  const route = readCreationRoute(creationKinds[kind], url);
  if (!route.draftId) return <GiveDraftId url={url} />;
  return (
    <DraftPage
      key={`${kind}:${route.draftId}`}
      kind={kind}
      draftId={route.draftId}
      route={route}
      store={store}
    />
  );
}

function GiveDraftId({ url }: { url: string }) {
  const [id] = useState(() => v7());
  useEffect(() => {
    const [path, raw] = url.split("?");
    const query = new URLSearchParams(raw);
    const params = new URLSearchParams({ draftId: id });
    for (const key of copyableParams) {
      const value = query.get(key);
      if (value) params.set(key, value);
    }
    replaceCanonicalUrl(`${path}?${params}`);
  }, [id, url]);
  return null;
}

function DraftPage({
  kind,
  draftId,
  route,
  store,
}: {
  kind: CreationKind;
  draftId: string;
  route: CreationRoute;
  store: CreationStore;
}) {
  const api = useApi();
  const client = useQueryClient();
  const info = useApiCompatibility();
  const singular = creationKinds[kind];
  const [initialRoute] = useState(route);
  const [controller] = useState(
    () =>
      new CreationController<Fields>(
        store,
        async (envelope) => {
          const created = await sendCreation(api, envelope);
          void client.invalidateQueries({
            predicate: (query) => listKeys.has(String(query.queryKey[0])),
          });
          return created;
        },
        singular,
        draftId,
        initialFields(
          singular,
          ["backlog", "todo", "doing", "review", "done"].map((column) =>
            tr(`creation.defaults.${column}`),
          ),
        ),
        initialRoute.parent,
        initialRoute.returnTo,
      ),
  );
  const saved = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
  );
  const ownership = useDraftOwnership(singular, draftId, controller.settle);
  const ownsDraft = ownership.status === "owner";
  const { fields } = saved;
  const leave = useCreationLeave(controller);
  const [loading, setLoading] = useState(true);
  const [contextUnavailable, setContextUnavailable] = useState(false);
  const [issues, setIssues] = useState<FormErrors>({});
  const [handoffFailed, setHandoffFailed] = useState(false);
  const [noteChecking, setNoteChecking] = useState(false);
  const [noteError, setNoteError] = useState(false);
  const [validParent, setValidParent] = useState<ParentDraft>();
  const [childPrepared, setChildPrepared] = useState(false);
  const [initAttempt, setInitAttempt] = useState(0);
  const navigating = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const origin = safeOrigin(saved.origin ?? initialRoute.returnTo);
  const openBoard = useEntity(
    "boards",
    "boardId" in fields ? fields.boardId : "",
  );
  const displayedTaskMode =
    fields.kind === "task" &&
    openBoard.isSuccess &&
    openBoard.data.id === fields.boardId
      ? boardTaskMode(openBoard.data)
      : undefined;
  const taskModeReady = fields.kind !== "task" || !!displayedTaskMode;
  const busy =
    saved.phase === "sending" ||
    saved.phase === "validating" ||
    noteChecking ||
    childPrepared;
  const locked =
    !ownsDraft ||
    busy ||
    saved.phase === "uncertain" ||
    saved.phase === "completed";
  const canDiscard = !busy && !saved.envelope && saved.phase !== "completed";
  const capability =
    kind === "teams" || kind === "tasks"
      ? "creation.direct-human"
      : kind === "notes"
        ? "boards.notes"
        : undefined;
  const supported = capability
    ? info.supports(capability)
    : !!api.manualCreation;
  const capabilityError = !!capability && info.status === "error";
  const capabilityChecking = !!capability && info.status === "checking";

  useEffect(() => {
    if (!ownsDraft) return;
    let alive = true;
    async function setup() {
      try {
        const opened = await controller.open();
        const draft = controller.getSnapshot();
        if (opened && !controller.restored && !draft.dirty) {
          const context = await contextualFields(
            api,
            draft.fields,
            initialRoute,
          );
          if (alive) {
            setContextUnavailable(context.unavailable);
            if (context.fields !== draft.fields)
              await controller.update(context.fields, false);
          }
        }
        const parent = controller.getSnapshot().parent;
        if (
          alive &&
          parent &&
          (await checkParent(store, parent, singular, draftId))
        )
          setValidParent(parent);
      } catch {
        if (alive) setContextUnavailable(true);
      } finally {
        if (alive) setLoading(false);
      }
    }
    void setup();
    return () => {
      alive = false;
    };
  }, [
    api,
    controller,
    draftId,
    singular,
    store,
    initialRoute,
    initAttempt,
    ownsDraft,
  ]);

  useEffect(() => {
    if (![404, 409, 412].includes(saved.error?.status ?? 0)) return;
    const errorCode = saved.error?.code;
    const fields = saved.fields;
    let alive = true;
    void client.invalidateQueries({
      predicate: (query) => listKeys.has(String(query.queryKey[0])),
    });
    void checkReferences(api, fields)
      .then(({ issues }) => {
        if (!alive) return;
        if (
          errorCode === "coordination_mode_mismatch" &&
          fields.kind === "task"
        )
          issues.boardId = "boardModeChanged";
        if (errorCode === "duplicate_status" && fields.kind === "board")
          issues.statuses = "duplicateColumns";
        if (Object.keys(issues).length) setIssues(issues);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [api, client, saved.error, saved.fields]);

  const isCurrent = () =>
    active.current &&
    currentUrl().split("?")[0].replace(/\/$/, "") === `/create/${kind}` &&
    readCreationRoute(singular, currentUrl()).draftId === draftId;

  const back = () =>
    leave.request(() => {
      if (validParent)
        navigate(
          returnDestination(
            singular,
            { ...initialRoute, returnTo: origin },
            validParent,
          ),
          true,
        );
      else goBack(returnDestination(singular, initialRoute));
    });

  const openReceipt = async () => {
    const record = controller.getSnapshot();
    const receipt = record.receipt;
    if (
      !ownsDraft ||
      !receipt ||
      navigating.current ||
      !isCurrent() ||
      leave.hasPending()
    )
      return;
    navigating.current = true;
    setHandoffFailed(false);
    try {
      let target = creationDestination(receipt, origin);
      if (record.parent) {
        const parent = await checkParent(
          store,
          record.parent,
          singular,
          draftId,
        );
        const fields =
          parent &&
          applyChildResult(parent.fields, record.parent.field, receipt.id);
        if (fields && parent && isCurrent() && !leave.hasPending()) {
          await store.save(record.parent.kind, record.parent.id, {
            ...parent,
            fields,
            dirty: true,
            child: undefined,
          });
          target = returnDestination(
            singular,
            { ...initialRoute, returnTo: origin },
            record.parent,
          );
        }
      }
      if (!isCurrent() || leave.hasPending()) return;
      leave.immediately(() => navigate(target, true));
      if (!isCurrent()) await controller.closeReceipt();
    } catch {
      if (isCurrent()) setHandoffFailed(true);
    } finally {
      navigating.current = false;
    }
  };
  useEffect(() => {
    if (
      !loading &&
      saved.phase === "completed" &&
      !leave.pending &&
      !handoffFailed
    )
      void openReceipt();
  });

  const createRelated = async (field: DestinationField) => {
    const dependency = childKind(singular, field);
    if (!dependency || locked) return;
    setChildPrepared(true);
    try {
      const previous = controller.getSnapshot().child;
      const id =
        previous?.field === field && previous.kind === dependency
          ? previous.id
          : v7();
      if (
        (await controller.prepareChild({ kind: dependency, id, field })) &&
        isCurrent()
      ) {
        const parent = {
          kind: singular as ParentDraft["kind"],
          id: draftId,
          field,
        };
        leave.immediately(() =>
          navigate(draftPath(dependency, id, { parent, origin })),
        );
      }
    } finally {
      if (isCurrent()) setChildPrepared(false);
    }
  };

  const form = useRef<HTMLFormElement>(null);
  const validate = (next: FormErrors) => {
    setIssues(next);
    const first = Object.keys(next)[0];
    if (first)
      requestAnimationFrame(() => {
        const field = Array.from(
          form.current?.querySelectorAll<HTMLElement>(
            "[data-creation-field]",
          ) ?? [],
        ).find((element) => element.dataset.creationField === first);
        if (field) {
          const details = field.closest("details");
          if (details) details.open = true;
          field.focus();
        } else
          form.current
            ?.querySelector<HTMLElement>("[data-creation-invalid]")
            ?.focus();
      });
    return !first;
  };
  const update = (next: Fields) => {
    setIssues({});
    setNoteError(false);
    void controller.update(next);
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      locked ||
      !supported ||
      capabilityError ||
      !taskModeReady ||
      !validate(validateCreation(fields))
    )
      return;
    if (fields.kind === "note") {
      setNoteChecking(true);
      setNoteError(false);
      try {
        const result = await checkReferences(api, fields);
        if (
          !validate(result.issues) ||
          !isCurrent() ||
          leave.hasPending() ||
          !(await controller.discard())
        )
          return;
        if (isCurrent() && !leave.hasPending())
          leave.immediately(() =>
            navigate(
              noteDestination(fields.boardId, fields.statusId, draftId, origin),
              true,
            ),
          );
      } catch {
        if (isCurrent()) setNoteError(true);
      } finally {
        if (isCurrent()) setNoteChecking(false);
      }
      return;
    }
    await controller.submit(async (confirmationId) => {
      if (capability) {
        const latest = await info.refetch();
        if (latest.error || !latest.data?.capabilities.includes(capability))
          return null;
      }
      const checked = await checkReferences(api, fields, displayedTaskMode);
      if (!validate(checked.issues)) {
        void client.invalidateQueries({
          predicate: (query) => listKeys.has(String(query.queryKey[0])),
        });
        return null;
      }
      const ready =
        fields.kind === "task" && checked.statusId
          ? { ...fields, statusId: checked.statusId }
          : fields;
      return buildCreation(ready, confirmationId, checked.board?.autonomyMode);
    });
  }

  return (
    <CreationLayout kind={kind} back={back}>
      {leave.pending && (
        <section
          className="creation-feedback"
          role="status"
          aria-label={tr("creation.leaveHeading")}
        >
          <p>{tr("creation.leaveHeading")}</p>
          <div className="creation-footer-actions">
            <Button type="button" onClick={() => void leave.proceed(false)}>
              {tr("creation.keepDraft")}
            </Button>
            {canDiscard && (
              <Button
                type="button"
                variant="outline"
                onClick={() => void leave.proceed(true)}
              >
                {tr("creation.discardDraft")}
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={leave.stay}>
              {tr("creation.stay")}
            </Button>
          </div>
        </section>
      )}
      {saved.storageError && (
        <div className="creation-feedback" role="alert">
          <p>{tr("creation.storageFailed")}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void controller.keep()}
          >
            {tr("common.tryAgain")}
          </Button>
        </div>
      )}
      {ownership.status === "other" || ownership.status === "unavailable" ? (
        <div className="creation-feedback" role="status">
          <p>
            {tr(
              ownership.status === "other"
                ? "drafts.inUse"
                : "drafts.lockUnavailable",
            )}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={ownership.retry}
          >
            {tr("common.tryAgain")}
          </Button>
        </div>
      ) : loading || capabilityChecking || !ownsDraft ? (
        <p role="status">{tr("creation.loading")}</p>
      ) : (
        <>
          {!saved.envelope && (capabilityError || !supported) && (
            <div className="creation-feedback" role="alert">
              <p>
                {tr(
                  capabilityError
                    ? "creation.capabilityFailed"
                    : capability === "boards.notes"
                      ? "creation.notesUnavailable"
                      : capability
                        ? "creation.directUnavailable"
                        : "creation.unavailable",
                )}
              </p>
              {capability && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void info.refetch()}
                >
                  {tr("common.tryAgain")}
                </Button>
              )}
            </div>
          )}
          {contextUnavailable && (
            <div className="creation-feedback" role="status">
              <p>{tr("creation.contextUnavailable")}</p>
              {!saved.dirty && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setInitAttempt((attempt) => attempt + 1)}
                >
                  {tr("common.tryAgain")}
                </Button>
              )}
            </div>
          )}
          {validParent && (
            <p className="creation-hint">{tr("creation.dependencyHint")}</p>
          )}
          {!saved.dirty && !saved.envelope && !validParent && (
            <RecoveredDrafts store={store} kind={singular} id={draftId} />
          )}
          <form ref={form} noValidate onSubmit={(event) => void submit(event)}>
            <fieldset
              className="creation-stack creation-form"
              disabled={locked}
            >
              {fields.kind === "agent" && (
                <AgentForm fields={fields} issues={issues} update={update} />
              )}
              {fields.kind === "team" && (
                <TeamForm
                  fields={fields}
                  issues={issues}
                  update={update}
                  createRelated={(field) => void createRelated(field)}
                  iconsSupported={info.supports("teams.role-icons")}
                  disabled={locked}
                />
              )}
              {fields.kind === "board" && (
                <BoardForm
                  fields={fields}
                  issues={issues}
                  update={update}
                  createRelated={(field) => void createRelated(field)}
                />
              )}
              {fields.kind === "task" && (
                <TaskForm
                  fields={fields}
                  issues={issues}
                  update={update}
                  mode={displayedTaskMode}
                  createRelated={(field) => void createRelated(field)}
                />
              )}
              {fields.kind === "note" && (
                <>
                  <ResourcePicker
                    resource="boards"
                    field="boardId"
                    label={tr("creation.board")}
                    value={fields.boardId}
                    issue={issues.boardId}
                    update={(boardId) =>
                      update({ ...fields, boardId, statusId: "" })
                    }
                    createRelated={() => void createRelated("boardId")}
                    required
                  />
                  {!!fields.boardId && (
                    <StatusChoice
                      boardId={fields.boardId}
                      statusId={fields.statusId}
                      issue={issues.statusId}
                      update={(statusId) => update({ ...fields, statusId })}
                      allowFinal
                    />
                  )}
                </>
              )}
            </fieldset>
            <footer className="creation-footer">
              {fields.kind !== "note" && <CreationSummary fields={fields} />}
              {!locked && <SimilarNames fields={fields} />}
              {!!Object.keys(issues).length && (
                <p
                  tabIndex={-1}
                  data-creation-invalid
                  role="alert"
                  className="creation-field-error"
                >
                  {tr("creation.fieldErrors")}
                </p>
              )}
              {(noteError || saved.phase === "rejected") && (
                <div className="creation-feedback" role="alert">
                  <p>{tr("creation.creationFailed")}</p>
                  {saved.error?.message && <p>{saved.error.message}</p>}
                </div>
              )}
              {saved.phase === "uncertain" && (
                <div className="creation-feedback" role="status">
                  <p>{tr("creation.uncertain")}</p>
                  <Button type="button" onClick={() => void controller.retry()}>
                    {tr("creation.verify")}
                  </Button>
                </div>
              )}
              {saved.phase === "completed" && (
                <div className="creation-feedback" role="status">
                  <p>
                    {tr(
                      handoffFailed
                        ? "creation.returnFailed"
                        : "creation.completed",
                    )}
                  </p>
                  <Button type="button" onClick={() => void openReceipt()}>
                    {tr("creation.openCreated")}
                  </Button>
                </div>
              )}
              {busy && (
                <p role="status">
                  {tr(
                    saved.phase === "sending"
                      ? "creation.sending"
                      : "creation.checking",
                  )}
                </p>
              )}
              {!locked && (
                <Button
                  type="submit"
                  disabled={!supported || capabilityError || !taskModeReady}
                >
                  {tr(
                    fields.kind === "note"
                      ? "creation.openNoteEditor"
                      : "creation.create",
                  )}
                </Button>
              )}
            </footer>
          </form>
        </>
      )}
    </CreationLayout>
  );
}

function RecoveredDrafts({
  store,
  kind,
  id,
}: {
  store: CreationStore;
  kind: CreationDraftKind;
  id: string;
}) {
  const result = useQuery({
    queryKey: ["creation-drafts", kind, id],
    queryFn: () => store.list(kind),
    staleTime: 0,
  });
  const drafts = (result.data ?? [])
    .filter(
      (draft) =>
        draft.id !== id &&
        draft.workflow === "manual-creation" &&
        !draft.corrupt &&
        (draft.dirty || draft.pending || draft.completed),
    )
    .sort((left, right) => right.id.localeCompare(left.id));
  const unreadable = result.data?.some(
    ({ id: draftId, corrupt }) => draftId !== id && corrupt,
  );
  return (
    <>
      {unreadable && (
        <p role="status" className="creation-hint">
          {tr("drafts.corruptDrafts")}
        </p>
      )}
      {drafts.length > 0 && (
        <details className="creation-optional">
          <summary>{tr("creation.savedDrafts")}</summary>
          <ul className="creation-recovery">
            {drafts.map(({ id, title, origin, completed }) => {
              return (
                <li key={id}>
                  <span>{title.trim() || tr("creation.untitledDraft")}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      navigate(
                        draftPath(kind, id, {
                          origin: safeOrigin(origin ?? null),
                        }),
                        true,
                      )
                    }
                  >
                    {tr(
                      completed
                        ? "creation.openCreated"
                        : "creation.resumeDraft",
                    )}
                  </Button>
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </>
  );
}
