import React from 'react';
import { Link } from 'react-router-dom';
import Button from '../components/ui/Button.jsx';
import StatePage from '../components/ui/StatePage.jsx';

export default function NotFoundPage() {
  return <StatePage tone="info" title="Page not found" message="That FlowBlocks page does not exist.">
    <Button as={Link} to="/" variant="primary">Go home</Button>
  </StatePage>;
}
