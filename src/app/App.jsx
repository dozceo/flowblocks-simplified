import React from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import ErrorBoundary from '../components/ErrorBoundary.jsx';
import LandingPage from '../pages/LandingPage.jsx';
import EditorPage from '../pages/EditorPage.jsx';
import ShellPage from '../pages/ShellPage.jsx';
import NotFoundPage from '../pages/NotFoundPage.jsx';

export default function App() {
  return <ErrorBoundary><BrowserRouter><Routes>
    <Route path="/" element={<LandingPage />} />
    <Route path="/login" element={<ShellPage page="login" />} />
    <Route path="/app/*" element={<EditorPage />} />
    <Route path="/settings" element={<ShellPage page="settings" />} />
    <Route path="/billing" element={<ShellPage page="billing" />} />
    <Route path="*" element={<NotFoundPage />} />
  </Routes></BrowserRouter></ErrorBoundary>;
}
