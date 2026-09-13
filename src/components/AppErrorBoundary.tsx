import { Component, type ErrorInfo, type ReactNode } from "react";

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  failed: boolean;
}

export class AppErrorBoundary extends Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("The gallery application could not render.", {
      name: error.name,
      componentStackPresent: Boolean(info.componentStack),
    });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="pv2-state pv2-state--page pv2-state--error">
        <p className="pv2-eyebrow">Unexpected error</p>
        <h1>The gallery needs a fresh start.</h1>
        <p>No private information was submitted. Reload the page or return home.</p>
        <div>
          <button type="button" onClick={() => window.location.reload()}>
            Reload
          </button>
          <a href="/">Return home</a>
        </div>
      </main>
    );
  }
}
