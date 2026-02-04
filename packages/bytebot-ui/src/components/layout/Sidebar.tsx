"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Home02Icon,
  Settings02Icon,
  LockPasswordIcon,
  ShieldKeyIcon,
  ChartHistogramIcon,
  UserGroupIcon,
  Notification01Icon,
  Alert02Icon,
  ArrowRight01Icon,
  Logout03Icon,
  Cancel01Icon,
} from "hugeicons-react";
import { useAuth } from "@/contexts/AuthContext";

interface SidebarProps {
  onClose?: () => void;
}

interface Alert {
  id: string;
  type: "warning" | "error" | "info";
  title: string;
  message: string;
  href: string;
  timestamp: Date;
}

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

const navItems: NavItem[] = [
  { label: "Operations Hub", href: "/", icon: Home02Icon },
  { label: "Vault", href: "/vault", icon: LockPasswordIcon },
  { label: "MFA Management", href: "/mfa", icon: ShieldKeyIcon },
  { label: "Analytics", href: "/analytics", icon: ChartHistogramIcon },
  { label: "Configuration", href: "/configuration", icon: Settings02Icon },
];

const bottomNavItems: NavItem[] = [
  { label: "Settings", href: "/settings", icon: Settings02Icon },
  { label: "Teams", href: "/teams", icon: UserGroupIcon },
];

export function Sidebar({ onClose }: SidebarProps) {
  const pathname = usePathname();
  const { user, signOut } = useAuth();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [showAlerts, setShowAlerts] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const alertsRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  
  // Close sidebar when navigating on mobile
  const handleNavClick = () => {
    onClose?.();
  };

  // Handle logout using auth context
  const handleLogout = async () => {
    await signOut();
  };

  // Close user menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setShowUserMenu(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Fetch alerts on mount and periodically
  useEffect(() => {
    const fetchAlerts = async () => {
      // For now, mock some alerts - this could be fetched from an API
      const mockAlerts: Alert[] = [
        {
          id: "1",
          type: "warning",
          title: "Credentials Expiring",
          message: "2 credentials in Vault are expiring soon",
          href: "/vault",
          timestamp: new Date(),
        },
        {
          id: "2",
          type: "error",
          title: "MFA Required",
          message: "3 accounts require MFA setup",
          href: "/mfa",
          timestamp: new Date(Date.now() - 3600000),
        },
      ];
      setAlerts(mockAlerts);
    };

    fetchAlerts();
    const interval = setInterval(fetchAlerts, 30000);
    return () => clearInterval(interval);
  }, []);

  // Close alerts dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (alertsRef.current && !alertsRef.current.contains(event.target as Node)) {
        setShowAlerts(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const getAlertIcon = (type: Alert["type"]) => {
    switch (type) {
      case "error": return "text-red-400";
      case "warning": return "text-yellow-400";
      case "info": return "text-blue-400";
    }
  };

  return (
    <aside className="fixed left-0 top-0 z-40 flex h-screen w-64 flex-col border-r border-white/10 bg-bytebot-bronze-dark-1">
      {/* Logo */}
      <div className="flex h-16 items-center px-6">
        <Link href="/" className="flex items-center gap-2" onClick={handleNavClick}>
          <span className="text-2xl font-semibold tracking-tight text-white font-[family-name:var(--font-cormorant-garamond)]">
            perspective
          </span>
        </Link>
        {/* Mobile close button */}
        {onClose && (
          <button
            onClick={onClose}
            className="lg:hidden p-2 rounded-lg hover:bg-white/10 transition-colors"
          >
            <Cancel01Icon className="h-5 w-5 text-white" />
          </button>
        )}
      </div>

      {/* Main Navigation */}
      <nav className="flex-1 space-y-1 px-3 py-4 overflow-y-auto">
        {navItems.map((item) => {
          const isActive = pathname === item.href;
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={handleNavClick}
              className={`relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors overflow-hidden ${
                isActive
                  ? "text-white"
                  : "text-bytebot-bronze-dark-11 hover:bg-white/5 hover:text-white"
              }`}
            >
              {/* Active state gradient with noise */}
              {isActive && (
                <>
                  <div 
                    className="absolute inset-0 rounded-lg"
                    style={{
                      background: 'linear-gradient(135deg, #d97706 0%, #ea580c 25%, #0d9488 75%, #0891b2 100%)',
                    }}
                  />
                  <div 
                    className="absolute inset-0 rounded-lg opacity-40"
                    style={{
                      backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)'/%3E%3C/svg%3E")`,
                    }}
                  />
                </>
              )}
              <Icon className="relative z-10 h-5 w-5" />
              <span className="relative z-10">{item.label}</span>
              {item.badge && (
                <span className="relative z-10 ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-xs font-medium text-white">
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Bottom Navigation */}
      <div className="border-t border-white/10 px-3 py-4">
        {bottomNavItems.map((item) => {
          const isActive = pathname === item.href;
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={handleNavClick}
              className={`relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors overflow-hidden ${
                isActive
                  ? "text-white"
                  : "text-bytebot-bronze-dark-11 hover:bg-white/5 hover:text-white"
              }`}
            >
              {/* Active state gradient with noise */}
              {isActive && (
                <>
                  <div 
                    className="absolute inset-0 rounded-lg"
                    style={{
                      background: 'linear-gradient(135deg, #d97706 0%, #ea580c 25%, #0d9488 75%, #0891b2 100%)',
                    }}
                  />
                  <div 
                    className="absolute inset-0 rounded-lg opacity-40"
                    style={{
                      backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)'/%3E%3C/svg%3E")`,
                    }}
                  />
                </>
              )}
              <Icon className="relative z-10 h-5 w-5" />
              <span className="relative z-10">{item.label}</span>
            </Link>
          );
        })}
      </div>

      {/* User Profile */}
      <div className="border-t border-white/10 p-4">
        <div className="flex items-center gap-3">
          <div className="relative" ref={userMenuRef}>
            <button
              onClick={() => setShowUserMenu(!showUserMenu)}
              className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-white/5 transition-colors w-full"
            >
              <div className="h-8 w-8 overflow-hidden rounded-full bg-gradient-to-br from-amber-500 to-teal-500 flex items-center justify-center text-white font-medium text-sm">
                {user?.user_metadata?.full_name?.[0]?.toUpperCase() || user?.email?.[0]?.toUpperCase() || "?"}
              </div>
              <div className="flex-1 min-w-0 text-left">
                <p className="truncate text-sm font-medium text-white">
                  {user?.user_metadata?.full_name || user?.email?.split("@")[0] || "User"}
                </p>
                <p className="truncate text-xs text-bytebot-bronze-dark-11">
                  {user?.email || "Not signed in"}
                </p>
              </div>
            </button>

            {/* User Menu Dropdown */}
            {showUserMenu && (
              <div className="absolute bottom-full left-0 mb-2 w-full rounded-xl border border-white/10 bg-[#1a1a1a] shadow-2xl overflow-hidden z-50">
                <button
                  onClick={handleLogout}
                  className="flex items-center gap-3 w-full px-4 py-3 text-sm text-red-400 hover:bg-white/5 transition-colors"
                >
                  <Logout03Icon className="h-4 w-4" />
                  Sign out
                </button>
              </div>
            )}
          </div>

          <div className="relative" ref={alertsRef}>
            <button 
              onClick={() => setShowAlerts(!showAlerts)}
              className="relative rounded-lg p-1.5 text-bytebot-bronze-dark-11 hover:bg-white/5 hover:text-white"
            >
              <Notification01Icon className="h-5 w-5" />
              {alerts.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                  {alerts.length}
                </span>
              )}
            </button>

            {/* Alerts Dropdown */}
            {showAlerts && (
              <div className="absolute bottom-full right-0 mb-2 w-64 rounded-xl border border-white/10 bg-[#1a1a1a] shadow-2xl overflow-hidden z-50">
                <div className="border-b border-white/10 px-4 py-3">
                  <h4 className="text-sm font-medium text-white">Notifications</h4>
                </div>
                {alerts.length === 0 ? (
                  <div className="px-4 py-6 text-center text-sm text-bytebot-bronze-dark-11">
                    No notifications
                  </div>
                ) : (
                  <div className="max-h-64 overflow-y-auto">
                    {alerts.map((alert) => (
                      <Link
                        key={alert.id}
                        href={alert.href}
                        onClick={() => setShowAlerts(false)}
                        className="flex items-start gap-3 px-4 py-3 hover:bg-white/5 transition-colors border-b border-white/5 last:border-0"
                      >
                        <div className={`mt-0.5 ${getAlertIcon(alert.type)}`}>
                          <Alert02Icon className="h-4 w-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-white">{alert.title}</p>
                          <p className="text-xs text-bytebot-bronze-dark-11 mt-0.5">{alert.message}</p>
                        </div>
                        <ArrowRight01Icon className="h-4 w-4 text-bytebot-bronze-dark-11 mt-0.5" />
                      </Link>
                    ))}
                  </div>
                )}
                {alerts.length > 0 && (
                  <div className="border-t border-white/10 px-4 py-2">
                    <button 
                      onClick={() => setAlerts([])}
                      className="text-xs text-bytebot-bronze-dark-11 hover:text-white transition-colors"
                    >
                      Clear all
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
