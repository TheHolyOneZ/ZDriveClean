import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/geologica/full.css";
import "@fontsource-variable/sometype-mono/index.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/ui.css";
import "./styles/views.css";

document.addEventListener("contextmenu", (e) => {
  if (!(e.target as Element).closest?.("input, textarea, .selectable")) e.preventDefault();
});

async function boot() {
  if (import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)) {
    const { installMock } = await import("./mock/backend");
    installMock();
  }
  const { default: App } = await import("./App");
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

void boot();
