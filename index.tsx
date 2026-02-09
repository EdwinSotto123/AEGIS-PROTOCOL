import React, { Component, ReactNode } from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';

interface ErrorBoundaryProps {
  children?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: any;
}

// Simple Error Boundary to catch crash issues
class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: any): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.error("AEGIS SYSTEM FAILURE:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: '20px', color: '#FF1F1F', backgroundColor: '#000', height: '100vh', fontFamily: 'monospace', zIndex: 99999, position: 'relative' }}>
          <h1 style={{ fontSize: '24px', fontWeight: 'bold' }}>SYSTEM CRITICAL FAILURE</h1>
          <div style={{ border: '1px solid #333', padding: '10px', marginTop: '20px', color: '#fff' }}>
            {this.state.error?.toString()}
          </div>
          <button
            onClick={() => window.location.reload()}
            style={{ marginTop: '20px', padding: '10px 20px', background: '#FF1F1F', color: 'black', border: 'none', fontWeight: 'bold', cursor: 'pointer' }}
          >
            REBOOT SYSTEM
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

try {
  const root = ReactDOM.createRoot(rootElement);
  root.render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
} catch (e) {
  console.error("Critical Boot Error:", e);
  rootElement.innerHTML = `<div style="color:red; font-family:monospace; padding:20px;">BOOT FAILURE: ${e}</div>`;
}