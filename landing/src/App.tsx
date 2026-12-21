import { ArrowUpRight, PanelsTopLeft } from "lucide-react";
import { Fragment } from "react";
import StarBorder from "./components/rb/StarBorder";
import Magnet from "./components/rb/Magnet";
import SpotlightCard from "./components/rb/SpotlightCard";
import ScrollReveal from "./components/rb/ScrollReveal";
import FadeContent from "./components/rb/FadeContent";
import TabDemo from "./TabDemo";

const STORE =
  "https://chromewebstore.google.com/detail/tidytabs/cpmlaapifmhgklniidiijogjgnnhcbmn";
const REPO = "https://github.com/SpreadSheets600/TidyTabs";

const layers = [
  {
    t: "Category",
    d: "A broad kind of page: video, code, docs, mail, shopping. Known sites come from a built-in table.",
    c: "rgba(255,122,89,0.22)",
  },
  {
    t: "Site",
    d: "Tabs of one site stay together inside a category.",
    c: "rgba(255,194,71,0.2)",
  },
  {
    t: "Topic",
    d: "Titles are compared with bge-small. Tabs of one GitHub repository always stay together.",
    c: "rgba(43,181,154,0.22)",
  },
  {
    t: "Merge",
    d: "Clusters that cover the same subject become one group, even across sites.",
    c: "rgba(143,163,255,0.22)",
  },
];

const providers = [
  [
    "Built-in",
    "None. Press Download in Settings once.",
    "Nowhere. Two small models, about 90 MB, are fetched from Hugging Face once and then run in the browser.",
  ],
  [
    "Local server",
    "Run Ollama or LM Studio, then pick a model.",
    "Your own machine.",
  ],
  ["OpenRouter", "Paste an API key.", "OpenRouter and the model you choose."],
];

const keys = [
  ["Ctrl+Shift+G", "Open TidyTabs"],
  ["Enter", "Organize, or apply the preview"],
  ["Esc", "Close the preview, then the popup"],
  ["S", "Open settings"],
  ["C", "Clear groups"],
  ["A", "Toggle auto-organize"],
];

const H2 = ({ children }: { children: React.ReactNode }) => (
  <h2 className="mb-4 max-w-2xl text-4xl font-semibold leading-[1.08] tracking-tight md:text-5xl">
    {children}
  </h2>
);

export default function App() {
  return (
    <>
      <header className="mast">
        <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5 text-[15px]">
          <a className="brand" href="#">
            <PanelsTopLeft size={26} />
            TidyTabs
          </a>
          <div className="hidden gap-6 text-dim md:flex">
            <a href="#demo" className="hover:text-ink">
              Try it
            </a>
            <a href="#how" className="hover:text-ink">
              How it groups
            </a>
            <a href="#private" className="hover:text-ink">
              Privacy
            </a>
            <a href={REPO} className="hover:text-ink">
              GitHub
            </a>
          </div>
        </nav>
        <div className="spread">
          <div className="intro">
            <div className="edition">Browser extension</div>
            <h1>
              Too many
              <br />
              tabs? <em>Sorted.</em>
            </h1>
            <p>
              Turn a crowded browser into named groups in one click. Preview the
              groups, make changes, then apply them.
            </p>
            <div className="actions">
              <a href={STORE}>
                Add to Chrome <ArrowUpRight size={18} />
              </a>
              <a href="#demo">Try the demo ↓</a>
            </div>
          </div>
          <div className="art" aria-hidden="true">
            {[
              ["Design", "Figma", "Dribbble", "Fonts"],
              ["Research", "Wikipedia", "arXiv", "Scholar"],
              ["Development", "GitHub", "Stack Overflow", "React"],
            ].map(([name, ...tabs]) => (
              <div className="folder" key={name}>
                <b>{name}</b>
                {tabs.map((t) => (
                  <span key={t}>
                    <i>{t[0]}</i>
                    {t}
                    <small>×</small>
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6">
        <section id="demo" className="pt-12">
          <H2>See the groups before you apply them.</H2>
          <p className="mb-8 max-w-xl text-dim">
            Press the button. The popup shows its suggestions first, so you can
            apply them or try again. It can also run on a schedule and from the
            right-click menu.
          </p>
          <TabDemo />
          <FadeContent blur duration={800}>
            <div className="mt-8 overflow-hidden rounded-2xl border border-line bg-navy">
              <video
                src="./preview.mp4"
                autoPlay
                loop
                muted
                playsInline
                controls
                aria-label="TidyTabs grouping a window of tabs"
                className="block h-auto w-full"
              />
            </div>
          </FadeContent>
        </section>

        <section id="how" className="pt-28">
          <H2>Four steps, no single guess.</H2>
          <p className="mb-10 max-w-xl text-dim">
            The built-in grouper works in layers, then merges, so related tabs
            end up together even when they live on different sites.
          </p>
          <div className="grid gap-4 md:grid-cols-4">
            {layers.map((l) => (
              <SpotlightCard
                key={l.t}
                className="rounded-2xl border border-line bg-navy p-6"
                spotlightColor={l.c}
              >
                <h3 className="mb-1 text-lg font-semibold">{l.t}</h3>
                <p className="text-[15px] text-dim">{l.d}</p>
              </SpotlightCard>
            ))}
          </div>
          <div className="mt-12">
            <ScrollReveal
              baseOpacity={0.15}
              blurStrength={4}
              textClassName="!text-3xl md:!text-4xl !leading-snug !font-medium"
            >
              Each group is named by Mozilla's smart-tab-topic model. If a name
              looks like gibberish, the group takes its site's name or top
              keyword instead. Tabs that fit nothing go under their site, or
              under Other.
            </ScrollReveal>
          </div>
        </section>

        <section id="private" className="pt-28">
          <H2>Choose where the model runs.</H2>
          <p className="mb-8 max-w-xl text-dim">
            Pick a provider in Settings. You decide where your tab titles go.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-[15px]">
              <thead>
                <tr className="text-left text-sm text-dim">
                  <th className="py-2 pr-6 font-medium">Provider</th>
                  <th className="py-2 pr-6 font-medium">Setup</th>
                  <th className="py-2 font-medium">Your tabs go to</th>
                </tr>
              </thead>
              <tbody>
                {providers.map(([a, b, c]) => (
                  <tr key={a} className="border-t border-line align-top">
                    <td className="py-4 pr-6 font-semibold">{a}</td>
                    <td className="py-4 pr-6">{b}</td>
                    <td className="py-4 text-dim">{c}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-6 max-w-3xl text-dim">
            For Ollama, start the server with{" "}
            <code>OLLAMA_ORIGINS="chrome-extension://*" ollama serve</code>. A
            3B+ instruct model such as <code>qwen2.5:3b</code> works well.
          </p>
        </section>

        <section className="pt-28">
          <div className="grid gap-14 md:grid-cols-2">
            <div>
              <H2>Yours to steer.</H2>
              <div className="mt-8 grid gap-6">
                <div>
                  <h3 className="mb-1 text-lg font-semibold">
                    Leaves things alone when you ask
                  </h3>
                  <p className="text-dim">
                    Pinned tabs and existing groups can be left exactly where
                    they are.
                  </p>
                </div>
                <div>
                  <h3 className="mb-1 text-lg font-semibold">
                    Edit the prompt
                  </h3>
                  <p className="text-dim">
                    Write your own instructions and save variations of them.
                  </p>
                </div>
                <div>
                  <h3 className="mb-1 text-lg font-semibold">
                    Read page details, if you want
                  </h3>
                  <p className="text-dim">
                    An optional setting uses each page's description, keywords
                    and headings for tabs whose titles say little. It asks for
                    access to open pages, and the details are read in your
                    browser.
                  </p>
                </div>
              </div>
            </div>
            <div>
              <H2>Keyboard first.</H2>
              <dl className="mt-8 grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-3">
                {keys.map(([k, d]) => (
                  <Fragment key={k}>
                    <dt>
                      <kbd>{k}</kbd>
                    </dt>
                    <dd className="text-dim">{d}</dd>
                  </Fragment>
                ))}
              </dl>
            </div>
          </div>
        </section>

        <section className="py-28">
          <div className="rounded-3xl border border-line bg-navy px-8 py-20 text-center">
            <h2 className="mx-auto mb-4 max-w-xl text-4xl font-semibold tracking-tight md:text-5xl">
              Clear the strip.
            </h2>
            <p className="mx-auto mb-8 max-w-md text-dim">
              Open source. Install it from the Chrome Web Store, or build it
              from source.
            </p>
            <Magnet
              magnetStrength={0.3}
              padding={60}
              wrapperClassName="inline-block"
            >
              <StarBorder
                as="a"
                href={STORE}
                color="#ffc247"
                backgroundColor="#ffc247"
                textColor="#241a05"
                className="font-bold"
              >
                Add to Chrome
              </StarBorder>
            </Magnet>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-6xl flex-wrap justify-between gap-3 px-6 pb-12 text-sm text-dim">
        <span>TidyTabs by SpreadSheets600</span>
        <a href={REPO} className="underline">
          Source on GitHub
        </a>
      </footer>
    </>
  );
}
