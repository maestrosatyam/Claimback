import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/styles.css';

import { Component, type ReactNode } from 'react';

/** Last-resort screen so a bug never leaves a blank page; nothing from the user's document is logged. */
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? (
      <main><h1>Something went wrong</h1><p>Your document was not sent anywhere. Please reload the page and try again.</p><button onClick={() => location.reload()}>Reload</button></main>
    ) : this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(<Boundary><App /></Boundary>);

// Static shell only. The worker never caches API responses, model output or user content.
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js').catch(() => undefined);
