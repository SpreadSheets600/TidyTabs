import { useState } from "react";
import { LayoutGroup, motion } from "motion/react";

type Group = "Typeahead" | "GPUI" | "Equicord" | "Java Lab";
const COLOR: Record<Group, string> = { Typeahead: "#ff7a59", GPUI: "#2bb59a", Equicord: "#ffc247", "Java Lab": "#8fa3ff" };

// Made-up tabs for the demo; the real grouping runs in the extension.
const TABS: { id: number; title: string; site: string; group: Group }[] = [
  { id: 1, title: "Typeahead: releases", site: "github.com", group: "Typeahead" },
  { id: 2, title: "Java Lab 4: inheritance", site: "docs.google.com", group: "Java Lab" },
  { id: 3, title: "GPUI: Element trait", site: "docs.rs", group: "GPUI" },
  { id: 4, title: "Typeahead: Cargo.toml", site: "github.com", group: "Typeahead" },
  { id: 5, title: "Equicord: plugin API", site: "github.com", group: "Equicord" },
  { id: 6, title: "Java Lab 4: exercises", site: "moodle.edu", group: "Java Lab" },
  { id: 7, title: "GPUI components", site: "github.com", group: "GPUI" },
  { id: 8, title: "Typeahead: issues", site: "github.com", group: "Typeahead" },
  { id: 9, title: "Equicord: themes", site: "equicord.org", group: "Equicord" },
  { id: 10, title: "GPUI: layout guide", site: "zed.dev", group: "GPUI" },
];
const SCRAMBLED = [3, 8, 1, 6, 5, 10, 2, 9, 4, 7].map((id) => TABS.find((t) => t.id === id)!);

function Tab({ t, tinted }: { t: (typeof TABS)[number]; tinted: boolean }) {
  return (
    <motion.li layout transition={{ type: "spring", stiffness: 380, damping: 34 }}
      className="flex items-center gap-2 rounded-lg border border-line bg-navy px-3 py-2 text-sm"
      style={tinted ? { borderColor: COLOR[t.group] + "88" } : undefined}>
      <span className="size-2 shrink-0 rounded-full" style={{ background: tinted ? COLOR[t.group] : "#566075" }} />
      <span className="truncate">{t.title}</span>
      <span className="ml-auto hidden shrink-0 text-xs text-dim sm:inline">{t.site}</span>
    </motion.li>
  );
}

export default function TabDemo() {
  const [grouped, setGrouped] = useState(false);
  const names = Object.keys(COLOR) as Group[];

  return (
    <div className="rounded-3xl border border-line bg-deep/80 p-5 backdrop-blur md:p-8">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-dim">{grouped ? "4 groups from 10 tabs" : "10 tabs, no order"}</p>
        <button onClick={() => setGrouped((g) => !g)} aria-pressed={grouped}
          className="rounded-full bg-sun px-5 py-2.5 text-[15px] font-bold text-[#241a05] transition-[filter] hover:brightness-110">
          {grouped ? "Clear groups" : "Organize tabs"}
        </button>
      </div>
      <LayoutGroup>
        {grouped ? (
          <div className="grid gap-4 md:grid-cols-2">
            {names.map((g) => (
              <motion.div layout key={g} className="rounded-2xl border border-line p-3" style={{ background: COLOR[g] + "14" }}>
                <p className="mb-2 inline-block rounded-md px-2 py-0.5 text-sm font-semibold text-[#14110a]" style={{ background: COLOR[g] }}>{g}</p>
                <ul className="grid gap-1.5">{TABS.filter((t) => t.group === g).map((t) => <Tab key={t.id} t={t} tinted />)}</ul>
              </motion.div>
            ))}
          </div>
        ) : (
          <ul className="grid gap-1.5 md:grid-cols-2">{SCRAMBLED.map((t) => <Tab key={t.id} t={t} tinted={false} />)}</ul>
        )}
      </LayoutGroup>
      <p className="mt-4 text-xs text-dim">A sample with made-up tabs to show the idea. The real grouping runs in the extension.</p>
    </div>
  );
}
