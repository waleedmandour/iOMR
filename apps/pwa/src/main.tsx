import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.js";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// autoUpdate service worker (vite-plugin-pwa virtual module)
void import("virtual:pwa-register").then(({ registerSW }) => {
  registerSW({ immediate: true });
});
