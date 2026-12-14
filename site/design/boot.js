// The explorer and its isolated canvas use the same language and appearance as the selected story.
(() => {
  const query = new URLSearchParams(location.search);
  const language = query.get("lang") || localStorage.getItem("homeswift.design.language") || "en";
  const chosen = ["en", "fr", "es", "pt"].includes(language) ? language : "en";
  // No theme chosen here yet: the system's. Always a concrete one, so the toggle and the page agree from the start.
  const asked = query.get("theme") || localStorage.getItem("homeswift.design.theme");
  const theme = asked === "dark" || asked === "light" ? asked : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  let preferences = {};
  try { preferences = JSON.parse(localStorage.getItem("homeswift.preferences") || "{}"); } catch {}
  // common.js applies these preferences when it loads: with the theme in them it keeps data-theme rather than removing it.
  localStorage.setItem("homeswift.preferences", JSON.stringify({ ...preferences, language: chosen, theme }));
  document.documentElement.dataset.theme = theme;
})();
