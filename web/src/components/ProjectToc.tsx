import { useState } from "react";
import { projectAnchorId } from "./projectAnchor";

export interface TocItem {
  projectId: number;
  name: string;
}

export interface TocSection {
  label: string;
  items: TocItem[];
}

interface Props {
  sections: TocSection[];
}

/**
 * The panel is 20rem wide (fits ~20 full-width Japanese characters at
 * text-sm) and is pinned just left of the centred max-w-2xl column:
 * that column's left edge is at calc(50% - 21rem), so the panel starts a
 * further 1rem + 20rem to the left. It is only shown once the viewport is
 * wide enough for that offset to stay on screen (2 x (21 + 1 + 20)rem =
 * 86rem = 1376px); below that the hamburger drawer takes over, so exactly
 * one of the two is ever visible.
 */
// Underscores are Tailwind's escape for spaces inside arbitrary values;
// `calc(50%-42rem)` without them is invalid CSS and silently drops the rule.
const PANEL_POSITION = "left-[calc(50%_-_42rem)] w-80";
const SHOW_PANEL = "hidden min-[1376px]:block";
const SHOW_HAMBURGER = "min-[1376px]:hidden";

function scrollToProject(projectId: number): void {
  document.getElementById(projectAnchorId(projectId))?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** Drawer variant (mobile) — a plain tappable menu inside the slide-out panel. */
function DrawerTocList({ sections, onNavigate }: { sections: TocSection[]; onNavigate: () => void }) {
  return (
    <nav className="flex flex-col gap-4">
      {sections.map((section) => (
        <div key={section.label} className="flex flex-col gap-1">
          <p className="mb-1 text-xs font-semibold text-slate-500">{section.label}</p>
          {section.items.map((item) => (
            <button
              key={item.projectId}
              type="button"
              className="rounded-md px-2 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-100"
              onClick={() => {
                scrollToProject(item.projectId);
                onNavigate();
              }}
            >
              {item.name}
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}

/**
 * Desktop variant — no card or border box around it. Just a hairline rail
 * with muted labels; hovering an item darkens its text and slides a solid
 * marker over that segment of the rail.
 */
function RailTocList({ sections }: { sections: TocSection[] }) {
  return (
    <nav className="flex flex-col gap-5">
      {sections.map((section) => (
        <div key={section.label}>
          <p className="mb-2 pl-4 text-[11px] font-medium tracking-wide text-slate-400">{section.label}</p>
          {/* Each item owns its slice of the rail, so hovering darkens exactly
              that segment — no absolutely-positioned marker that the panel's
              own overflow could clip. */}
          {section.items.map((item) => (
            <button
              key={item.projectId}
              type="button"
              className="block w-full border-l border-slate-200 py-2 pl-4 text-left text-sm leading-snug text-slate-500 transition-colors duration-150 hover:border-slate-800 hover:text-slate-900"
              onClick={() => scrollToProject(item.projectId)}
            >
              {item.name}
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}

/**
 * Project index. On wide screens it sits in the empty margin beside the
 * centred content (fixed, so the page flow is untouched); on narrower ones
 * there's no margin to spare, so it collapses behind a hamburger button that
 * opens it as a drawer. Both the button and the panel start below the app's
 * tab bar, which spans the top of every screen.
 */
export default function ProjectToc({ sections }: Props) {
  const [open, setOpen] = useState(false);
  if (sections.length === 0) return null;

  return (
    <>
      <aside
        // top-28 clears the tab bar and the "career-log-bot" heading, landing
        // level with the action buttons; max-h leaves a matching 1rem gap at
        // the bottom of the viewport.
        className={`fixed top-28 max-h-[calc(100vh-8rem)] overflow-y-auto ${PANEL_POSITION} ${SHOW_PANEL}`}
      >
        <RailTocList sections={sections} />
      </aside>

      <button
        type="button"
        aria-label="案件の目次を開く"
        aria-expanded={open}
        // Round, and away from the right edge at the bottom: as a square
        // white box pinned near the top-right edge it read as a scrollbar.
        // Filled dark with white bars, matching the page's primary action
        // buttons (「記録を追加」).
        className={`fixed bottom-6 right-5 z-40 rounded-full bg-slate-900 p-4 shadow-lg transition-colors hover:bg-slate-700 ${SHOW_HAMBURGER}`}
        onClick={() => setOpen(true)}
      >
        <span className="flex flex-col gap-1">
          <span className="block h-[3px] w-6 rounded-full bg-white" />
          <span className="block h-[3px] w-6 rounded-full bg-white" />
          <span className="block h-[3px] w-6 rounded-full bg-white" />
        </span>
      </button>

      {open && (
        <div className={`fixed inset-0 z-50 ${SHOW_HAMBURGER}`}>
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="absolute right-0 top-0 flex h-full w-72 flex-col overflow-y-auto bg-white p-4 shadow-xl">
            <button
              type="button"
              className="mb-3 self-end rounded-md px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
              onClick={() => setOpen(false)}
            >
              閉じる
            </button>
            <DrawerTocList sections={sections} onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}
    </>
  );
}
