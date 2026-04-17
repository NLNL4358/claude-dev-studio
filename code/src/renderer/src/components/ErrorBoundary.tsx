import { Component, ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
  info: ErrorInfo | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, info: null };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary]', error, info);
    this.setState({ info });
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div
          style={{
            padding: '24px',
            color: '#f48771',
            background: '#1e1e1e',
            fontFamily: 'monospace',
            fontSize: '13px',
            whiteSpace: 'pre-wrap',
            height: '100vh',
            overflow: 'auto'
          }}
        >
          <h1 style={{ color: '#f48771', marginTop: 0 }}>React 렌더링 오류</h1>
          <div style={{ marginBottom: 16 }}>
            <strong>{this.state.error.name}:</strong> {this.state.error.message}
          </div>
          {this.state.error.stack && (
            <pre style={{ color: '#dcdcaa', fontSize: 12 }}>{this.state.error.stack}</pre>
          )}
          {this.state.info?.componentStack && (
            <>
              <h2 style={{ color: '#dcdcaa', fontSize: 14 }}>Component stack</h2>
              <pre style={{ color: '#8a8a8a', fontSize: 12 }}>
                {this.state.info.componentStack}
              </pre>
            </>
          )}
        </div>
      );
    }
    return this.props.children;
  }
}
