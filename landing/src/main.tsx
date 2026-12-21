import screenImage from "./screen.webp";
import popup from "./popup.webp";
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { Layers as Logo, ArrowUpRight } from "lucide-react";
import "@fontsource-variable/geist";
import "./site.css";
const repo = "https://github.com/SpreadSheets600/TidyTabs";
const download =
  "https://chromewebstore.google.com/detail/tidytabs/cpmlaapifmhgklniidiijogjgnnhcbmn";
function Action() {
  return (
    <a className="action" href={download}>
      Add to Chrome
      <ArrowUpRight size={18} />
    </a>
  );
}
function Site() {
  const [sorted, set] = useState(false);
  const topics = ["Travel", "Design", "Development"];
  const tabs = [
    "Kyoto rail map",
    "Figma community",
    "React docs",
    "Hotel in Kyoto",
    "Type specimens",
    "GitHub issues",
    "Train tickets",
    "Color palettes",
    "Vite guide",
  ];
  function tab(t: string) {
    return (
      <div className="tab" key={t}>
        <b>{t[0]}</b>
        {t}
      </div>
    );
  }
  return (
    <>
      <header>
        <strong>
          <Logo aria-hidden="true" size={29} />
          TidyTabs
        </strong>
        <a href={repo}>
          GitHub <ArrowUpRight size={16} />
        </a>
      </header>
      <main>
        <section className="split">
          <div className="copy">
            <h1>Give every tab a home.</h1>
            <p>
              Group open tabs by what you’re working on. Check the names and
              contents before you apply the groups.
            </p>
            <Action />
          </div>
          <article>
            <div className="strip">
              <i />
              <i />
              <i /> <small>Sample window</small>
            </div>
            <div className="tools">
              <strong>{sorted ? "3 groups" : "9 open tabs"}</strong>
              <button onClick={() => set(!sorted)}>
                {sorted ? "Reset demo" : "Group tabs"}
              </button>
            </div>
            <div className="tabs" aria-live="polite">
              {sorted
                ? topics.map((name, i) => (
                    <div className="group" key={name}>
                      <strong>{name}</strong>
                      {tabs.filter((_, j) => j % 3 === i).map(tab)}
                    </div>
                  ))
                : tabs.map(tab)}
            </div>
          </article>
        </section>
        <section className="capture">
          <h2>From preview to preferences</h2>
          <figure>
            <div>
              <a target="_blank" rel="noopener" href={popup}>
                <img
                  loading="lazy"
                  src={popup}
                  alt="TidyTabs popup showing five suggested groups"
                />
              </a>
              <a target="_blank" rel="noopener" href={screenImage}>
                <img
                  loading="lazy"
                  src={screenImage}
                  alt="TidyTabs settings with provider choices and grouping preferences"
                />
              </a>
            </div>
            <figcaption>
              Review suggested groups in the popup and choose a model in
              Settings. Open an image for full size.
            </figcaption>
          </figure>
        </section>
        <aside>
          <section className="split">
            <h2>Organize one window or all of them.</h2>
            <p>
              Keep pinned tabs and existing groups in place. Run TidyTabs from
              the right-click menu or set a schedule for regular cleanup.
            </p>
          </section>
        </aside>
        <section className="split">
          <h2>You pick where the model runs.</h2>
          <p>
            Use the in-browser model, connect a model on your machine or choose
            OpenRouter to process tab information remotely.
          </p>
        </section>
        <section className="keys">
          <h2>From the keyboard</h2>
          {[
            ["Ctrl + Shift + G", "Open TidyTabs"],
            ["Enter", "Organize or apply the preview"],
            ["Esc", "Dismiss the preview"],
          ].map(([key, label]) => (
            <div key={key}>
              <kbd>{key}</kbd>
              {label}
            </div>
          ))}
        </section>
      </main>
      <footer>
        <a href={repo}>TidyTabs on GitHub</a>
        <Action />
      </footer>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Site />);
