"use client";

import { createAuthClient } from "better-auth/react";

/** Better Auth lives under /api/auth on the API, reached through the Next proxy. */
export const authClient = createAuthClient();

export const { useSession, signIn, signUp, signOut } = authClient;
