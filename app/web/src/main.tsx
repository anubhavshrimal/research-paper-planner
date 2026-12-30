import type { ReactNode } from "react";
import { Component } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { holdPage } from "./pages.ts";
import "./styles.css";

class ErrorScreen extends Component<{ children: ReactNode }, { error?: Error }> {
  override state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="center">
        <p>This screen stopped working. Your work is saved.</p>
        <p className="muted small">{this.state.error.message}</p>
        <button className="button primary" onClick={() => location.reload()}>
          Reload
        </button>
      </main>
    );
  }
}

holdPage();
createRoot(document.getElementById("root") as HTMLElement).render(
  <ErrorScreen>
    <App />
  </ErrorScreen>,
);
