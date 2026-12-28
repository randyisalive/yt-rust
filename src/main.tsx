import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { PipWindowApp } from "./components/player/PipWindowApp";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import "./index.css";

const isPipWindow =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("pip") === "1";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>{isPipWindow ? <PipWindowApp /> : <App />}</ErrorBoundary>
  </React.StrictMode>,
);
