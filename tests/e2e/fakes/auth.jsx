/* Stand-in for src/features/auth/AuthContext.jsx in the page harness: a signed-in Max user. */
import React from 'react';

const value = { user: { uid: 'u1', email: 'e2e@example.test' }, profile: { uid: 'u1', plan: 'max', personalWorkspaceId: 'personal_u1' }, loading: false, error: null };
export function AuthProvider({ children }) { return <>{children}</>; }
export function useAuth() { return value; }
