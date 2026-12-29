import "./world-map.css";
import land from "./land.svg?raw";

const route: [string, number, number][] = [
  ["Lantern Shelf", 146, 44],
  ["Ghost Current", 155, 34],
  ["Glass Narrows", 146, 23],
  ["Siren Bank", 158, 14],
  ["Violet Shoals", 170, 5],
  ["Wreck Alley", 164, -6],
  ["Fang Reef", 154, -15],
  ["Storm Nursery", 162, -25],
  ["Hollow Strait", 156, -37],
  ["Whale Road", 143, -46],
  ["Ember Ridge", 128, -43],
  ["Nightfall Basin", 114, -39],
  ["The Long Drop", 102, -29],
  ["Pulse Reef", 108, -15],
  ["Copper Sound", 97, -6],
  ["Silent Arch", 84, -12],
  ["Blackwater Lab", 73, -4],
  ["Mirage Bank", 60, -10],
  ["Needle Canyon", 56, -23],
  ["Leviathan Wake", 47, -35],
  ["Ashfall Deep", 34, -42],
  ["Sunken Crown", 18, -44],
  ["Cobalt Spire", 4, -35],
  ["Echo Valley", -8, -24],
  ["Lost Armada", -20, -14],
  ["Oracle Vent", -32, -4],
  ["Twilight Gate", -43, 7],
  ["Flooded Forum", -49, 20],
  ["Poseidon’s Vault", -42, 33],
  ["Atlantis", -29, 38],
];

export function mountMap(container: HTMLDialogElement, play: () => void) {
  container.setAttribute("aria-label", "World map");
  const points = route.map(([, lon, lat]) => [720 + lon * 4, 360 - lat * 4]);
  container.innerHTML = `
    <div class="atlas">
      <div class="atlas-top"><strong>WORLD <i>MAP</i></strong>
        <button type="button" class="atlas-close">Close ✕</button>
      </div>
      <div class="atlas-scroll">
        <div class="atlas-sea">
          <svg viewBox="0 0 1440 720" aria-hidden="true">
            <defs><pattern id="grid" width="60" height="60" patternUnits="userSpaceOnUse">
              <path d="M60 0H0V60" fill="none" stroke="#92dbf9" opacity=".19"/>
            </pattern></defs>
            <rect width="1440" height="720" fill="url(#grid)"/>
            <g fill="#174556" stroke="#488192" stroke-width="1.3">${land.slice(land.indexOf("<path"), land.lastIndexOf("</svg>"))}</g>
            <g fill="#80bcd2" font-size="16" letter-spacing="5" text-anchor="middle" font-family="monospace">
              <text x="268" y="350">PACIFIC</text><text x="640" y="309">ATLANTIC</text>
              <text x="1030" y="447">INDIAN</text>
            </g>
            <polyline points="${points.join(" ")}" fill="none" stroke="#69ebdb" stroke-width="3" stroke-dasharray="6 5"/>
          </svg>
          ${points.map(([x, y], i) => `<button type="button" aria-label="Level ${i + 1}, ${route[i][0]}" style="left:${x / 14.4}%;top:${y / 7.2}%">${i + 1}</button>`).join("")}
        </div>
      </div>
      <div class="atlas-info">
        <div aria-live="polite"><small></small><strong></strong></div>
        <button type="button" class="atlas-play" disabled>Play</button>
        <button type="button" aria-label="Previous level">←</button>
        <button type="button" aria-label="Next level">→</button>
      </div>
    </div>`;
  const nodes = [
    ...container.querySelectorAll<HTMLButtonElement>(".atlas-sea button"),
  ];
  const [start, prev, next] =
    container.querySelectorAll<HTMLButtonElement>(".atlas-info button");
  const viewport = container.querySelector<HTMLElement>(".atlas-scroll")!;
  let selected = 0;
  function select(index: number) {
    selected = index;
    nodes.forEach((node, i) =>
      node.setAttribute("aria-pressed", String(i === index)),
    );
    container.querySelector("small")!.textContent =
      `Level ${index + 1} / ${route.length}`;
    container.querySelector(".atlas-info strong")!.textContent =
      route[index][0];
    // Only Lantern Shelf is playable so far.
    start.hidden = index !== 0;
    prev.disabled = index === 0;
    next.disabled = index === route.length - 1;
    const node = nodes[index];
    viewport.scrollTo(
      node.offsetLeft - viewport.clientWidth / 2,
      node.offsetTop - viewport.clientHeight / 2,
    );
  }
  nodes.forEach((node, index) => (node.onclick = () => select(index)));
  start.onclick = play;
  prev.onclick = () => select(selected - 1);
  next.onclick = () => select(selected + 1);
  container.querySelector<HTMLButtonElement>(".atlas-close")!.onclick = () =>
    container.close();
  new ResizeObserver(() => select(selected)).observe(viewport);
  select(0);
  return { enable: () => (start.disabled = false) };
}
