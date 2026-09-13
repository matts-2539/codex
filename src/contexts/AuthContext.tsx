import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { auth, db } from "../config/firebase";
import type { GalleryUser } from "../types";
import { hasAdminAccess, hasOwnerAccess } from "./authPolicy";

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

      stopProfile = onSnapshot(
        doc(db, "users", user.uid),
        (snapshot) => {
          setProfile(snapshot.exists() ? ({ id: snapshot.id, ...snapshot.data() } as GalleryUser) : null);
          setLoading(false);
        },
        (error) => {
          console.warn("Profile subscription failed", error);
          // Never retain a previously privileged profile after the
          // authoritative listener loses access (for example, when an
          // administrator is disabled or soft-deleted).
          setProfile(null);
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
      isAdmin: hasAdminAccess(profile),
      isOwner: hasOwnerAccess(profile),
      login: async (email, password) => {
        await signInWithEmailAndPassword(auth, email, password);
      },
      logout: () => signOut(auth),
    }),
    [authError, firebaseUser, loading, profile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components -- The provider and its typed consumer hook form one context API.
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider.");
  }
  return context;
}
