import { useEffect, useRef } from "react";
import {
  ArrowLeft,
  Archive,
  AudioLines,
  Database,
  Languages,
  Palette,
  Plug,
  Shield,
  SlidersHorizontal,
} from "lucide-react";
import { navigate, navigationHref, useLocation } from "@/routing/location";
import { t, useLocale } from "@/i18n";
import { AppearanceSettings } from "@/components/appearance-settings";
import { LanguageControl } from "@/components/language-control";
import { ApiCompatibilityDetails } from "@/components/api-compatibility";
import { CookiePreferences } from "@/analytics/consent-controls";
import { ChatAccessSettings } from "./chat-access-settings";
import { VoiceSettings } from "./voice-settings";
import { ArchivedConversationsSettings } from "./archived-conversations-settings";
import { DataTransferPanel } from "./data-transfer";
import "./settings-workspace.css";

const settingsPages = [
  {
    id: "appearance",
    labelKey: "settings.appearance",
    icon: Palette,
    component: AppearanceSettings,
  },
  {
    id: "chat",
    labelKey: "settings.chatAccessSection",
    icon: SlidersHorizontal,
    component: ChatAccessSettings,
  },
  {
    id: "voice",
    labelKey: "settings.voicePage",
    icon: AudioLines,
    component: VoiceSettings,
  },
  {
    id: "archived",
    labelKey: "settings.archivedConversations",
    icon: Archive,
    component: ArchivedConversationsSettings,
  },
  {
    id: "language",
    labelKey: "settings.languagePage",
    icon: Languages,
    component: LanguageControl,
  },
  {
    id: "privacy",
    labelKey: "settings.privacyPage",
    icon: Shield,
    component: CookiePreferences,
  },
  {
    id: "connection",
    labelKey: "settings.connectionPage",
    icon: Plug,
    component: ApiCompatibilityDetails,
  },
  {
    id: "data",
    labelKey: "transfer.exportAndImportData",
    icon: Database,
    component: DataTransferPanel,
  },
] as const;

export function SettingsWorkspace() {
  useLocale();
  const url = useLocation();
  const sectionId = url.split("?")[0].split("/")[2] || "appearance";
  const selected = settingsPages.find((section) => section.id === sectionId);
  const heading = useRef<HTMLHeadingElement>(null);
  const navigation = useRef<HTMLElement>(null);
  useEffect(() => {
    heading.current?.focus();
    navigation.current
      ?.querySelector<HTMLElement>('[aria-current="page"]')
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [sectionId]);
  const Page = selected?.component;
  return (
    <div className="settings-workspace">
      <aside className="settings-sidebar">
        <a
          className="settings-back"
          href={navigationHref("/home")}
          onClick={(event) => {
            if (
              event.button ||
              event.ctrlKey ||
              event.metaKey ||
              event.shiftKey ||
              event.altKey
            )
              return;
            event.preventDefault();
            navigate("/home");
          }}
        >
          <ArrowLeft aria-hidden="true" />
          {t("settings.backToApp")}
        </a>
        <h2>{t("transfer.globalSettings")}</h2>
        <nav ref={navigation} aria-label={t("settings.navigation")}>
          {settingsPages.map(({ id, labelKey, icon: Icon }) => (
            <a
              key={id}
              href={navigationHref(`/settings/${id}`)}
              aria-current={sectionId === id ? "page" : undefined}
              onClick={(event) => {
                if (
                  event.button ||
                  event.ctrlKey ||
                  event.metaKey ||
                  event.shiftKey ||
                  event.altKey
                )
                  return;
                event.preventDefault();
                navigate(`/settings/${id}`);
              }}
            >
              <Icon aria-hidden="true" />
              <span>{t(labelKey)}</span>
            </a>
          ))}
        </nav>
      </aside>
      <main className="settings-page" id="settings-content">
        <header>
          <h1 ref={heading} tabIndex={-1}>
            {selected ? t(selected.labelKey) : t("common.pageNotFound")}
          </h1>
          {sectionId === "data" && (
            <p className="small-note">
              {t(
                "transfer.portableArchiveOfThisBeeTeamInstallationImportRequiresAn",
              )}
            </p>
          )}
        </header>
        <div className="settings-page-content" key={sectionId}>
          {Page && <Page />}
        </div>
      </main>
    </div>
  );
}
