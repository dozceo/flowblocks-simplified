import React from 'react';
import { Link } from 'react-router-dom';
export default function NotFoundPage() { return <main className="shell-page"><h1>Page not found</h1><p>That FlowBlocks page does not exist.</p><Link to="/">Go home</Link></main>; }
