import { onAuthStateChanged, signInAnonymously, type User } from "firebase/auth";
import { getFirebaseAuth } from "./app";

/** Signs the current browser in anonymously if it isn't already (section 6: "Anonymous sign-in on first battle visit"). */
export async function ensureSignedIn(): Promise<User> {
  const auth = getFirebaseAuth();
  if (auth.currentUser) return auth.currentUser;
  const credential = await signInAnonymously(auth);
  return credential.user;
}

/** Subscribes to the current user; calls back with `null` while signed out. Returns an unsubscribe function. */
export function subscribeToAuthUser(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(getFirebaseAuth(), callback);
}
