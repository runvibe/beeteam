import { DropdownMenu } from "radix-ui";
import { Plus, Users, Bot, Columns3, CheckSquare, FileText } from "lucide-react";
import { Button } from "./ui/button";
import { t, useLocale } from "@/i18n";
import { navigate, destination } from "@/routing/location";
import "./create-menu.css";

export function CreateMenu({ boardId, statusId }: { boardId?: string; statusId?: string }) {
  useLocale();
  const items = boardId
    ? [{ kind: "tasks", labelKey: "creation.newTask", icon: CheckSquare }, { kind: "notes", labelKey: "creation.newNote", icon: FileText }]
    : [{ kind: "teams", labelKey: "creation.newTeam", icon: Users }, { kind: "agents", labelKey: "creation.newAgent", icon: Bot }, { kind: "boards", labelKey: "creation.newBoard", icon: Columns3 }, { kind: "tasks", labelKey: "creation.newTask", icon: CheckSquare }, { kind: "notes", labelKey: "creation.newNote", icon: FileText }];
  return <DropdownMenu.Root>
    <DropdownMenu.Trigger asChild><Button variant="ghost" size="icon" aria-label={t("creation.create")} title={t("creation.create")}><Plus size={17} /></Button></DropdownMenu.Trigger>
    <DropdownMenu.Portal><DropdownMenu.Content className="create-menu" side="right" align="start" sideOffset={8}>
      {items.map(({ kind, labelKey, icon: Icon }) => <DropdownMenu.Item key={kind} onSelect={() => {
        const params = new URLSearchParams();
        if (boardId) params.set("boardId", boardId);
        if (statusId) params.set("statusId", statusId);
        const route = boardId && kind === "notes" ? `/boards/${boardId}/notes/new` : `/create/${kind}`;
        const target = destination(route);
        navigate(target + (params.size ? `&${params}` : ""));
      }}><Icon size={15} /><span>{t(labelKey as Parameters<typeof t>[0])}</span></DropdownMenu.Item>)}
    </DropdownMenu.Content></DropdownMenu.Portal>
  </DropdownMenu.Root>;
}
