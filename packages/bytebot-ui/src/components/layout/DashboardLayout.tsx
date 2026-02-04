"use client";

import React, { useState } from "react";
import { Sidebar } from "./Sidebar";
import { useAuth } from "@/contexts/AuthContext";
import { Loader } from "@/components/ui/loader";
import { Menu01Icon } from "hugeicons-react";

interface DashboardLayoutProps {
  children: React.ReactNode;
  title?: string;
  subtitle?: string;
  headerRight?: React.ReactNode;
}

export function DashboardLayout({
  children,
  title,
  subtitle,
  headerRight,
}: DashboardLayoutProps) {
  const { loading } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Only show loading on initial app load (first auth check)
  if (loading) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center">
        <Loader size={32} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0a0a]">
      {/* Fixed Background */}
      <div 
        className="fixed inset-0 pointer-events-none"
        style={{ zIndex: 0 }}
      >
        {/* Dark Sphere with subtle orange/red glow */}
        <div 
          className="absolute rounded-full"
          style={{
            width: '90vw',
            height: '90vw',
            left: '55%',
            top: '50%',
            transform: 'translate(-50%, -20%)',
            background: 'radial-gradient(circle, #0d0d0d 0%, #080808 50%, #050505 100%)',
            boxShadow: `
              0 40px 80px -20px rgba(180, 50, 20, 0.4),
              0 60px 120px -30px rgba(150, 40, 10, 0.3),
              0 80px 160px -40px rgba(120, 30, 5, 0.2),
              inset 0 -30px 80px -30px rgba(200, 60, 20, 0.08)
            `
          }}
        />
        {/* Subtle ambient glow at bottom */}
        <div 
          className="absolute inset-0"
          style={{
            background: `
              radial-gradient(
                ellipse 60% 40% at 60% 100%,
                rgba(180, 60, 20, 0.12) 0%,
                rgba(120, 40, 10, 0.06) 40%,
                transparent 70%
              )
            `
          }}
        />
      </div>

      {/* Mobile Header with hamburger */}
      <div className="lg:hidden fixed top-0 left-0 right-0 h-14 bg-[#0a0a0a]/95 backdrop-blur border-b border-white/10 flex items-center justify-between px-4 z-50">
        <button
          onClick={() => setSidebarOpen(true)}
          className="p-2 rounded-lg hover:bg-white/10 transition-colors"
        >
          <Menu01Icon className="h-6 w-6 text-white" />
        </button>
        <span className="text-lg font-medium text-white" style={{ fontFamily: "'Cormorant Garamond', Georgia, serif" }}>
          perspective
        </span>
        <div className="w-10" /> {/* Spacer for centering */}
      </div>

      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div 
          className="lg:hidden fixed inset-0 bg-black/60 z-40"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar - hidden on mobile, shown on lg+ */}
      <div className={`
        fixed inset-y-0 left-0 z-50 transform transition-transform duration-300 ease-in-out
        lg:translate-x-0
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
        <Sidebar onClose={() => setSidebarOpen(false)} />
      </div>

      {/* Main Content - adjusted margin for sidebar */}
      <main className="lg:ml-64 min-h-screen relative pt-14 lg:pt-0" style={{ zIndex: 1 }}>
        {/* Header */}
        {title && (
          <div className="px-4 sm:px-6 lg:px-8 pt-4 lg:pt-6 pb-4 lg:pb-6">
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
              <div>
                <h1 className="text-2xl sm:text-3xl font-semibold text-white" style={{ fontFamily: "'Cormorant Garamond', Georgia, serif" }}>
                  {title}
                </h1>
                {subtitle && (
                  <p className="mt-1 text-sm text-white/60">
                    {subtitle}
                  </p>
                )}
              </div>
              {headerRight && <div className="flex-shrink-0">{headerRight}</div>}
            </div>
          </div>
        )}

        {/* Page Content with smooth transition */}
        <div className="px-4 sm:px-6 lg:px-8 pb-8 page-transition">{children}</div>
      </main>
    </div>
  );
}
