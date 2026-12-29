/** Looks a visitor can pick. The colours are in app/globals.css under the same id. */
export const themes = [
  {
    id: "lights",
    name: "City of Lights",
    urdu: "روشنیوں کا شہر",
    mode: "dark",
    chrome: "#0b2733",
    swatch: ["#0f303d", "#ffc01f", "#e6237b"],
  },
  {
    id: "clifton",
    name: "Clifton Morning",
    urdu: "کلفٹن کی صبح",
    mode: "light",
    chrome: "#ffffff",
    swatch: ["#d9efec", "#0a7277", "#ffc01f"],
  },
  {
    id: "chai",
    name: "Dhaba Chai",
    urdu: "ڈھابے کی چائے",
    mode: "light",
    chrome: "#fffaf0",
    swatch: ["#f3e2c6", "#8a4720", "#0c676c"],
  },
  {
    id: "w11",
    name: "W-11 Minibus",
    urdu: "ڈبلیو گیارہ",
    mode: "dark",
    chrome: "#2e0a24",
    swatch: ["#3a102e", "#ff5fa5", "#ffc01f"],
  },
] as const;
export type Theme = (typeof themes)[number];
export const themeKey = "kp-theme";

/** Runs before the page is drawn, so a saved theme never flashes. "light" is what older visits saved. */
export const themeScript = `try{var t=${JSON.stringify(
  Object.fromEntries(themes.map((t) => [t.id, [t.mode, t.chrome]])),
)},s=localStorage.getItem("${themeKey}");if(s==="light")s="clifton";if(t[s]){var r=document.documentElement;r.dataset.theme=s;r.dataset.mode=t[s][0];document.querySelector('meta[name="theme-color"]')?.setAttribute("content",t[s][1])}}catch{}`;

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme.id;
  root.dataset.mode = theme.mode;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.chrome);
  try {
    localStorage.setItem(themeKey, theme.id);
  } catch {}
}
