import { Component } from "react";

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || "An unexpected UI error occurred.",
    };
  }

  componentDidCatch(error, info) {
    console.error("VaniSTEM UI boundary caught:", error, info);
  }

  handleReset = () => {
    try {
      localStorage.removeItem("vanistem_last_session");
    } catch {
      // ignore storage errors
    }
    this.setState({ hasError: false, message: "" });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <main className="app-shell">
          <div className="card error-boundary-card" role="alert">
            <h1>VaniSTEM hit an unexpected issue</h1>
            <p className="muted">{this.state.message}</p>
            <div className="btn-row" style={{ marginTop: "1rem" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={this.handleReset}
              >
                Reset &amp; Reload App
              </button>
            </div>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}