// The dialog's entry point: turn on Jira's theme, then show the dialog.

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import '@roundtrip/editor/styles.css';
import './dialog.css';
import { Dialog } from './Dialog.tsx';

async function start(): Promise<void> {
  try {
    // Jira's light or dark theme, kept in sync (design 5.5).
    await view.theme.enable();
  } catch {
    // Outside Jira, the stylesheet's own light and dark colors apply.
  }
  const root = document.getElementById('root');
  if (root) {
    createRoot(root).render(
      <StrictMode>
        <Dialog />
      </StrictMode>,
    );
  }
}

void start();
