// The playground's entry point. The editor's stylesheet brings the light and dark colors.

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@roundtrip/editor/styles.css';
import './playground.css';
import { Playground } from './Playground.tsx';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Playground />
    </StrictMode>,
  );
}
