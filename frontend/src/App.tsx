import { SettingsWorkspace } from "./features/settings-workspace";
import { useLocale, t as tr } from "@/i18n";
import { ApiCompatibilityBanner } from "./components/api-compatibility";

import { motion, MotionConfig } from "motion/react";
import {
  pageMotionIdentity,
  usePageEntrance,
} from "./components/motion-settings";
import { useRouteEntity } from "./routing/entity-route";
import { QueryState } from "./components/shared";
import {
  useRestorePosition,
  useLocation,
  isKnownRoute,
} from "./routing/location";
import { NavigationRail } from "./components/navigation-rail";
import { useFocusSource } from "./components/use-focus-source";
import { useUi } from "./state/ui";
import { Button } from "./components/ui/button";
import { AppPath } from "./components/context-path";
import { MobileContextPath } from "./components/mobile-context-path";
import { DetailContainerContext } from "./components/detail-layout/use-detail-mobile";
import { lazy, Suspense, useLayoutEffect, useRef, useState } from "react";
import { HeaderFiltersContext } from "./components/header-filters";
import { Boards } from "./features/boards";
import { TaskPage } from "./features/tasks";
import { Agents, AgentPage } from "./features/agents";
import { Teams, TeamPage } from "./features/teams";
import { ChatWorkspace } from "./features/chat-side-panel";
import { SessionsSidebar } from "./features/sessions-sidebar";
import { ContentPanelClose } from "./features/content-panel-controls";
import { HiveNavigation } from "./features/hive-navigation";
import { isHiveArea } from "./state/hive-navigation";
import { useChatPanel } from "./state/chat-panel";
import { ManagedVoiceProvider } from "./features/managed-voice-chat";
import "./App.css";
import "./navigation.css";
import "./scrollbars.css";
const CreatePage = lazy(() => import("./features/create/create-page").then(m => ({ default: m.CreatePage })));
const NotePage = lazy(() => import("./features/notes/note-page").then(m => ({ default: m.NotePage })));
export function App({ homeEnabled = false }: { homeEnabled?: boolean } = {}) {
  useLocale();
  useFocusSource();
  const [filterTarget, setFilterTarget] = useState<HTMLDivElement | null>(null);
  const [detailContainer, setDetailContainer] = useState<HTMLDivElement | null>(
    null,
  );
  useRestorePosition();
  const routeEntity = useRouteEntity();
  const url = useLocation();
  const path = url.split("?")[0];
  const home = path === "/home";
  const settings = path === "/settings" || path.startsWith("/settings/");
  const creationKind = /^\/create\/(agents|teams|boards|tasks|notes)\/?$/.exec(path)?.[1] as import("./features/create/create-page").CreationKind | undefined;
  const noteId = /^\/notes\/([^/]+)\/?$/.exec(path)?.[1];
  const newNoteBoard = /^\/boards\/([^/]+)\/notes\/new\/?$/.exec(path)?.[1];
  const dedicated = settings || !!creationKind || !!noteId || !!newNoteBoard;
  const params = new URLSearchParams(url.split("?")[1]);
  const previousPath = useRef(path);
  useLayoutEffect(() => {
    const chat = useChatPanel.getState();
    if (home) chat.setContentOpen(false, "home");
    else if (previousPath.current !== path || chat.contentHiddenForHome)
      chat.setContentOpen(true);
    previousPath.current = path;
  }, [path, home]);
  const knownRoute = isKnownRoute(url);
  const pageIdentity = pageMotionIdentity(url, routeEntity.data?.id);
  const pageAnimation = usePageEntrance(pageIdentity);
  const { taskId, agentId, teamId } = useUi();
  const contentOpen = useChatPanel((state) => state.contentOpen);
  const area = useUi((s) => s.area),
    setArea = useUi((s) => s.setArea);
  const hive = isHiveArea(area);
  return (
    <ManagedVoiceProvider>
      <MotionConfig reducedMotion="user">
        <HeaderFiltersContext.Provider value={filterTarget}>
          <div className="app-shell icon-navigation">
            <NavigationRail homeEnabled={homeEnabled} />
            {settings && <SettingsWorkspace />}
            {(creationKind || noteId || newNoteBoard) && <section className="creation-workspace" aria-label={tr(creationKind ? "creation.create" : "notes.note")}>
              <Suspense fallback={<div role="status">{tr("common.loading")}</div>}>
                {creationKind ? <CreatePage key={url} kind={creationKind} /> : <NotePage key={params.get("draftId") ?? noteId ?? newNoteBoard} noteId={noteId} boardId={newNoteBoard} statusId={params.get("statusId") ?? undefined} draftId={params.get("draftId") ?? undefined} />}
              </Suspense>
            </section>}
            <div className="workspace-preserved" hidden={dedicated}>
              <DetailContainerContext.Provider value={detailContainer}>
                <ChatWorkspace sessions={<SessionsSidebar />}>
                  <div
                    className="main-shell"
                    id="content-panel"
                    hidden={home || !contentOpen}
                    data-workspace-panel="content"
                    data-hive={hive || undefined}
                    ref={setDetailContainer}
                  >
                    <ApiCompatibilityBanner />
                    <header className="topbar" data-dock-handle="content">
                      {hive && <HiveNavigation />}
                      <AppPath />
                      <MobileContextPath />
                      <div
                        className="header-filter-slot"
                        ref={setFilterTarget}
                      />
                      <ContentPanelClose />
                    </header>
                    <motion.main
                      id="main-content"
                      animate={pageAnimation}
                      data-page-identity={pageIdentity}
                    >
                      {!knownRoute ? (
                        <div>
                          <h1>{tr("common.pageNotFound")}</h1>
                          <Button onClick={() => setArea("boards")}>
                            {tr("common.goToBoards")}
                          </Button>
                        </div>
                      ) : routeEntity.active &&
                        (routeEntity.isPending ||
                          (routeEntity.error && !routeEntity.data)) ? (
                        <QueryState query={routeEntity}>{null}</QueryState>
                      ) : taskId ? (
                        <TaskPage />
                      ) : agentId ? (
                        <AgentPage />
                      ) : teamId ? (
                        <TeamPage />
                      ) : area === "home" || settings ? null : area ===
                        "boards" ? (
                        <Boards />
                      ) : area === "agents" ? (
                        <Agents />
                      ) : (
                        <Teams />
                      )}
                    </motion.main>
                  </div>
                </ChatWorkspace>
              </DetailContainerContext.Provider>
            </div>
          </div>
        </HeaderFiltersContext.Provider>
      </MotionConfig>
    </ManagedVoiceProvider>
  );
}
export default App;
import "./operations.css";
