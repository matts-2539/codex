import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from "firebase/auth";
import { doc, onSnapshot, serverTimestamp, setDoc } from "firebase/firestore";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { OWNER_EMAIL } from "../constants";
import { auth, db } from "../config/firebase";
import type { GalleryUser } from "../types";

interface AuthContextValue {
  firebaseUser: User | null;
  profile: GalleryUser | null;
  loading: boolean;
  authError: string;
  isAdmin: boolean;
  isOwner: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

async function ensureOwnerProfile(user: User) {
  const email = user.email?.toLowerCase();
  if (!email || email !== OWNER_EMAIL.toLowerCase()) return;

  await setDoc(
    doc(db, "users", user.uid),
    {
      email,
      displayName: user.displayName || email,
      role: "owner",
      allAccess: true,
      allowedAlbumIds: [],
      allowedCategoryIds: [],
      updatedAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    },
    { merge: true },
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<GalleryUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState("");

  useEffect(() => {
    let stopProfile: (() => void) | undefined;

    const stopAuth = onAuthStateChanged(auth, async (user) => {
      stopProfile?.();
      setFirebaseUser(user);
      setProfile(null);
      setAuthError("");

      if (!user) {
        setLoading(false);
        return;
      }

      setLoading(true);

      try {
        await ensureOwnerProfile(user);
      } catch (error) {
        console.warn("Profile bootstrap failed", error);
        setAuthError("Your account signed in, but the profile check could not complete.");
      }

      stopProfile = onSnapshot(
        doc(db, "users", user.uid),
        (snapshot) => {
          setProfile(snapshot.exists() ? ({ id: snapshot.id, ...snapshot.data() } as GalleryUser) : null);
          setLoading(false);
        },
        (error) => {
          console.warn("Profile subscription failed", error);
          setAuthError("Could not load your gallery permissions.");
          setLoading(false);
        },
      );
    });

    return () => {
      stopAuth();
      stopProfile?.();
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      firebaseUser,
      profile,
      loading,
      authError,
      isAdmin: profile?.role === "owner" || profile?.role === "admin",
      isOwner: profile?.role === "owner",
      login: async (email, password) => {
        await signInWithEmailAndPassword(auth, email, password);
      },
      logout: () => signOut(auth),
    }),
    [authError, firebaseUser, loading, profile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider.");
  }
  return context;
}
