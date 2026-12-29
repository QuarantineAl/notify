import { Component, type ReactNode } from 'react';

// Instead of an empty window when the page itself has a mistake. React logs
// the error in the browser's console.
export class Crash extends Component<{ children: ReactNode }, { crashed: boolean }> {
  override state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  override render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <main>
        <h1>This page made a mistake</h1>
        <p>notify itself goes on. Load the page again.</p>
        <div>
          <button type="button" className="button main" onClick={() => window.location.reload()}>
            Load again
          </button>
        </div>
      </main>
    );
  }
}
