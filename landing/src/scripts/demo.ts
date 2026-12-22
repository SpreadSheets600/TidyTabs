type Group = { name: string; colour: string; tabs: string[] };
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Moves the board's tabs into groups (or back to a loose pile) and animates each from where it was. */
function arrange(board: HTMLElement, tabs: HTMLElement[], groups: Group[]) {
  const before = tabs.map((tab) => tab.getBoundingClientRect());
  if (groups.length) {
    board.replaceChildren(
      ...groups.map(({ name, colour, tabs: ids }) => {
        const group = document.createElement("li");
        group.className = "grp";
        group.style.setProperty("--g", `var(--${colour})`);
        const title = Object.assign(document.createElement("h3"), { textContent: name });
        const list = document.createElement("ul");
        list.append(...tabs.filter((tab) => ids.includes(tab.dataset.id!)));
        group.append(title, list);
        return group;
      }),
    );
  } else {
    board.replaceChildren(...tabs);
  }
  board.classList.toggle("tidy", groups.length > 0);
  if (still) return;
  tabs.forEach((tab, i) => {
    const now = tab.getBoundingClientRect();
    const x = before[i].left - now.left;
    const y = before[i].top - now.top;
    tab.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], {
      duration: 720,
      delay: i * 14,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: "backwards",
    });
  });
}

const board = document.querySelector<HTMLElement>("#board")!;
const boardTabs = [...board.querySelectorAll<HTMLElement>(".tab")];
const organize = document.querySelector<HTMLButtonElement>("#organize")!;
const count = document.querySelector<HTMLElement>("#count")!;
const tidy: Group[] = [
  { name: "Kyoto trip", colour: "coral", tabs: ["k1", "k2", "k3", "k4"] },
  { name: "Thesis", colour: "amber", tabs: ["t1", "t2", "t3", "t4", "t5"] },
  { name: "New kitchen", colour: "teal", tabs: ["n1", "n2", "n3"] },
  { name: "Job search", colour: "sky", tabs: ["j1", "j2", "j3"] },
  { name: "Guitar", colour: "plum", tabs: ["g1", "g2", "g3"] },
];
let grouped = false;
const toggle = () => {
  grouped = !grouped;
  arrange(board, boardTabs, grouped ? tidy : []);
  organize.textContent = grouped ? "Clear groups" : "Organize tabs";
  count.textContent = grouped ? "18 tabs in 5 groups" : "18 tabs, no groups";
};
organize.addEventListener("click", () => {
  clearTimeout(first);
  toggle();
});
const first = setTimeout(toggle, 1700);

const layers = document.querySelector<HTMLElement>("#layers")!;
const layerTabs = [...layers.querySelectorAll<HTMLElement>(".tab")];
const stages: Group[][] = [
  [
    { name: "Video", colour: "coral", tabs: ["a", "b"] },
    { name: "Code", colour: "amber", tabs: ["c", "d", "e"] },
    { name: "Docs", colour: "teal", tabs: ["f", "g"] },
  ],
  [
    { name: "YouTube", colour: "coral", tabs: ["a", "b"] },
    { name: "GitHub", colour: "amber", tabs: ["c", "d"] },
    { name: "Stack Overflow", colour: "sky", tabs: ["e"] },
    { name: "Google Docs", colour: "teal", tabs: ["f", "g"] },
  ],
  [
    { name: "Ownership", colour: "coral", tabs: ["a"] },
    { name: "Lo-fi", colour: "plum", tabs: ["b"] },
    { name: "tokio", colour: "amber", tabs: ["c", "d"] },
    { name: "Borrowing", colour: "sky", tabs: ["e"] },
    { name: "Rust notes", colour: "teal", tabs: ["f"] },
    { name: "Budget", colour: "coral", tabs: ["g"] },
  ],
  [
    { name: "Rust", colour: "teal", tabs: ["a", "c", "d", "e", "f"] },
    { name: "Other", colour: "amber", tabs: ["b", "g"] },
  ],
];
const steps = document.querySelectorAll<HTMLButtonElement>("[data-stage]");
for (const step of steps) {
  step.addEventListener("click", () => {
    steps.forEach((other) => other.setAttribute("aria-pressed", String(other === step)));
    arrange(layers, layerTabs, stages[Number(step.dataset.stage)]);
  });
}
