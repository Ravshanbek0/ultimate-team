import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import { getFirebaseAuth } from "./app";

/**
 * Email/password sign-up and sign-in (amended from the original Anonymous-first design -- see
 * CLAUDE.md's Step 4 addendum): each player creates or signs in to their own account with an email
 * and password before hosting/joining a room, at the project owner's explicit request.
 */
export async function signUpWithEmail(email: string, password: string): Promise<User> {
  const credential = await createUserWithEmailAndPassword(getFirebaseAuth(), email, password);
  return credential.user;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const credential = await signInWithEmailAndPassword(getFirebaseAuth(), email, password);
  return credential.user;
}

export async function signOutUser(): Promise<void> {
  await firebaseSignOut(getFirebaseAuth());
}

/** The signed-in user, if Firebase Auth has already resolved one from a previous session; else null. */
export function getCurrentUser(): User | null {
  return getFirebaseAuth().currentUser;
}

/** Subscribes to the current user; calls back with `null` while signed out. Returns an unsubscribe function. */
export function subscribeToAuthUser(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(getFirebaseAuth(), callback);
}
