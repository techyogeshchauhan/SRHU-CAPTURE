import { Component } from "react";
import { isChunkLoadError } from "../../utils/chunkRecovery";

/** Suspense handles waiting; this handles a rejected route import. */
export default class AppErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("Campus Capture could not display this page:", error, info);
  }

  render() {
    if (!this.state.error) return this.props.children;
    const missingAsset = isChunkLoadError(this.state.error);
    return (
      <div className="hv-root flex min-h-screen items-center justify-center p-6">
        <div className="glass max-w-lg p-8 text-center" role="alert">
          <h1 className="font-display text-xl font-bold text-ink">
            {missingAsset ? "This page could not be loaded" : "Something went wrong"}
          </h1>
          <p className="prose-muted mt-3 text-sm">
            {missingAsset
              ? "Some app files are unavailable. Reload to try the latest version. If this continues, please contact the administrator."
              : "Please reload the page and try again. If this continues, please contact the administrator."}
          </p>
          <button className="btn btn-primary mt-6" onClick={() => window.location.reload()}>
            Reload page
          </button>
        </div>
      </div>
    );
  }
}
