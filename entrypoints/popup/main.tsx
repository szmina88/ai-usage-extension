// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { ConsentGate } from '../../src/components/ConsentGate';
import ReactDOM from 'react-dom/client';
import '../../src/styles/glass-theme.css';
import { PopupApp } from './PopupApp';

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <ConsentGate page="popup"><PopupApp /></ConsentGate>
    </React.StrictMode>,
  );
}
