import React from "react";
import ReactDOM from "react-dom/client";
import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider } from "@mui/material/styles";
import { App } from "./App";
import { PipWindowApp } from "./components/player/PipWindowApp";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import { initPwa } from "./lib/pwa";
import { theme } from "./theme";
import "./index.css";

initPwa();

const isPipWindow =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("pip") === "1";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <ThemeProvider theme={theme} defaultMode="dark" noSsr disableTransitionOnChange>
        <CssBaseline enableColorScheme />
        {isPipWindow ? <PipWindowApp /> : <App />}
      </ThemeProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
