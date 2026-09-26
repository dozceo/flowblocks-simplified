import React from 'react';
import { useParams } from 'react-router-dom';
import LegacyFrame from '../components/LegacyFrame.jsx';
export default function EditorPage() { const { '*': path } = useParams(); return <LegacyFrame kind="editor" projectId={path || null} />; }
