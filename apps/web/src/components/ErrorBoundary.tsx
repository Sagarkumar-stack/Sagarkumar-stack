import { Component, type ErrorInfo, type ReactNode } from 'react';
import { api } from '../api';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.report(error.message, `${error.stack ?? ''}\n${info.componentStack ?? ''}`);
  }

  private report(message: string, stack?: string): void {
    void api.reportClientError({ message, stack, route: window.location.pathname }).catch((error: unknown) => {
      console.error('Could not send first-party client error report:', error);
    });
  }

  componentDidMount(): void {
    window.addEventListener('error', this.handleWindowError);
    window.addEventListener('unhandledrejection', this.handleUnhandledRejection);
  }

  componentWillUnmount(): void {
    window.removeEventListener('error', this.handleWindowError);
    window.removeEventListener('unhandledrejection', this.handleUnhandledRejection);
  }

  private handleWindowError = (event: ErrorEvent): void => {
    this.report(event.message || 'Unhandled browser error', event.error instanceof Error ? event.error.stack : undefined);
  };

  private handleUnhandledRejection = (event: PromiseRejectionEvent): void => {
    const reason = event.reason;
    this.report(
      reason instanceof Error ? reason.message : String(reason ?? 'Unhandled promise rejection'),
      reason instanceof Error ? reason.stack : undefined,
    );
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <main className="page-container">
          <section className="card" role="alert">
            <h1>Something went wrong</h1>
            <p className="muted">The error has been reported. Reload FASTGO to continue booking.</p>
            <button className="btn btn-primary" onClick={() => window.location.reload()}>
              Reload page
            </button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
