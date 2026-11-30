import { ArrowLeft } from "lucide-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { t as tr } from "@/i18n";
import type { CreationKind } from "./creation-controller";
import "./create.css";

const heading = {
  agents: "newAgent",
  teams: "newTeam",
  boards: "newBoard",
  tasks: "newTask",
  notes: "newNote",
} as const;

export function CreationLayout({
  kind,
  back,
  children,
}: {
  kind: CreationKind;
  back: () => void;
  children: ReactNode;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, [kind]);
  return (
    <div className="creation-page">
      <header className="creation-header">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="creation-back"
          onClick={back}
        >
          <ArrowLeft aria-hidden="true" />
          {tr("creation.back")}
        </Button>
        <h1 ref={title} tabIndex={-1}>
          {tr(`creation.${heading[kind]}`)}
        </h1>
      </header>
      {children}
    </div>
  );
}
