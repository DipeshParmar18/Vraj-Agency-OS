import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.js';
import { Gate } from './lib/auth.js';
import './styles.css';
import './deals.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode><BrowserRouter><Gate><App /></Gate></BrowserRouter></StrictMode>,
);
