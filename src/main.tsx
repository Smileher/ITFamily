import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { installDiagnostics } from "./diagnostics";
import "./style.css";
import "./reference-layout.css";

installDiagnostics();
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
