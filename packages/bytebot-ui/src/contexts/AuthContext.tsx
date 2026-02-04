"use client";

import React, { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { useRouter, usePathname } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import type { User, SupabaseClient } from "@supabase/supabase-js";

interface AuthContextType {
  user: User | null;
  loading: boolean;
  supabase: SupabaseClient | null;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  supabase: null,
  signOut: async () => {},
});

const PUBLIC_ROUTES = ["/", "/login", "/signup", "/forgot-password", "/auth/callback"];

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [initialCheckDone, setInitialCheckDone] = useState(false);
  const supabase = createClient();

  useEffect(() => {
    // If Supabase is not configured, allow access (for development)
    if (!supabase) {
      console.warn("Supabase not configured - auth disabled");
      setLoading(false);
      setInitialCheckDone(true);
      return;
    }

    const checkAuth = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        setUser(user);
        
        // Only redirect if on a protected route and not authenticated
        const isPublicRoute = PUBLIC_ROUTES.some(route => pathname?.startsWith(route));
        if (!user && !isPublicRoute) {
          router.replace("/login");
        }
      } catch (error) {
        console.error("Auth check error:", error);
      } finally {
        setLoading(false);
        setInitialCheckDone(true);
      }
    };

    checkAuth();

    // Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const newUser = session?.user || null;
      setUser(newUser);
      
      if (event === "SIGNED_OUT" || !newUser) {
        const isPublicRoute = PUBLIC_ROUTES.some(route => pathname?.startsWith(route));
        if (!isPublicRoute) {
          router.replace("/login");
        }
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [router, pathname, supabase]);

  const signOut = async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setUser(null);
    router.replace("/login");
  };

  return (
    <AuthContext.Provider value={{ user, loading: loading && !initialCheckDone, supabase, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
