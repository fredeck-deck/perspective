"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

interface TooltipProps {
  children: React.ReactNode
  content: React.ReactNode
  className?: string
  side?: 'top' | 'bottom' | 'left' | 'right'
  align?: 'start' | 'center' | 'end'
  sideOffset?: number
  openDelay?: number
  closeDelay?: number
}

export function Tooltip({
  children,
  content,
  className,
  side = 'bottom',
  align = 'start',
  sideOffset = 8,
  openDelay = 200,
  closeDelay = 100,
}: TooltipProps) {
  const [isOpen, setIsOpen] = React.useState(false)
  const [position, setPosition] = React.useState({ top: 0, left: 0 })
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const tooltipRef = React.useRef<HTMLDivElement>(null)
  const openTimeoutRef = React.useRef<NodeJS.Timeout | null>(null)
  const closeTimeoutRef = React.useRef<NodeJS.Timeout | null>(null)

  const clearTimeouts = () => {
    if (openTimeoutRef.current) clearTimeout(openTimeoutRef.current)
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current)
  }

  const calculatePosition = React.useCallback(() => {
    if (!triggerRef.current || !tooltipRef.current) return

    const triggerRect = triggerRef.current.getBoundingClientRect()
    const tooltipRect = tooltipRef.current.getBoundingClientRect()
    const viewport = {
      width: window.innerWidth,
      height: window.innerHeight,
    }

    let top = 0
    let left = 0
    let actualSide = side

    // Calculate initial position based on side
    switch (side) {
      case 'bottom':
        top = triggerRect.bottom + sideOffset
        break
      case 'top':
        top = triggerRect.top - tooltipRect.height - sideOffset
        break
      case 'left':
        left = triggerRect.left - tooltipRect.width - sideOffset
        top = triggerRect.top
        break
      case 'right':
        left = triggerRect.right + sideOffset
        top = triggerRect.top
        break
    }

    // Calculate horizontal alignment for top/bottom
    if (side === 'bottom' || side === 'top') {
      switch (align) {
        case 'start':
          left = triggerRect.left
          break
        case 'center':
          left = triggerRect.left + (triggerRect.width - tooltipRect.width) / 2
          break
        case 'end':
          left = triggerRect.right - tooltipRect.width
          break
      }
    }

    // Auto-flip if near viewport edge
    if (actualSide === 'bottom' && top + tooltipRect.height > viewport.height - 10) {
      top = triggerRect.top - tooltipRect.height - sideOffset
      actualSide = 'top'
    } else if (actualSide === 'top' && top < 10) {
      top = triggerRect.bottom + sideOffset
      actualSide = 'bottom'
    }

    // Auto-shift horizontally to avoid clipping
    if (left < 10) {
      left = 10
    } else if (left + tooltipRect.width > viewport.width - 10) {
      left = viewport.width - tooltipRect.width - 10
    }

    setPosition({ top, left })
  }, [side, align, sideOffset])

  const handleOpen = () => {
    clearTimeouts()
    openTimeoutRef.current = setTimeout(() => {
      setIsOpen(true)
    }, openDelay)
  }

  const handleClose = () => {
    clearTimeouts()
    closeTimeoutRef.current = setTimeout(() => {
      setIsOpen(false)
    }, closeDelay)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setIsOpen(false)
    }
  }

  // Calculate position when tooltip opens
  React.useEffect(() => {
    if (isOpen) {
      // Wait for next frame to ensure tooltip is rendered
      requestAnimationFrame(() => {
        calculatePosition()
      })
    }
  }, [isOpen, calculatePosition])

  // Clean up timeouts on unmount
  React.useEffect(() => {
    return () => clearTimeouts()
  }, [])

  // Close on click outside
  React.useEffect(() => {
    if (!isOpen) return

    const handleClickOutside = (e: MouseEvent) => {
      if (
        triggerRef.current &&
        !triggerRef.current.contains(e.target as Node) &&
        tooltipRef.current &&
        !tooltipRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [isOpen])

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onMouseEnter={handleOpen}
        onMouseLeave={handleClose}
        onFocus={() => {
          clearTimeouts()
          setIsOpen(true)
        }}
        onBlur={handleClose}
        onKeyDown={handleKeyDown}
        onClick={(e) => {
          e.stopPropagation()
          setIsOpen(prev => !prev)
        }}
        className="inline-flex items-center justify-center"
        aria-describedby={isOpen ? 'tooltip-content' : undefined}
      >
        {children}
      </button>

      {isOpen && (
        <div
          ref={tooltipRef}
          id="tooltip-content"
          role="tooltip"
          style={{
            position: 'fixed',
            top: position.top,
            left: position.left,
            zIndex: 9999,
          }}
          className={cn(
            "max-w-[300px] rounded-xl border border-white/[0.08] bg-[#18181b] p-3 shadow-xl",
            "animate-in fade-in-0 zoom-in-95 duration-150",
            className
          )}
          onMouseEnter={() => {
            clearTimeouts()
          }}
          onMouseLeave={handleClose}
        >
          {content}
        </div>
      )}
    </>
  )
}

// Reusable Info Tooltip Icon component
interface InfoTooltipProps {
  title: string
  body: string
  className?: string
  iconClassName?: string
}

export function InfoTooltip({ title, body, className, iconClassName }: InfoTooltipProps) {
  return (
    <Tooltip
      content={
        <div className="space-y-1">
          <p className="text-[13px] font-semibold text-white leading-[1.35]">{title}</p>
          <p className="text-[12px] text-zinc-400 leading-[1.35]">{body}</p>
        </div>
      }
      className={className}
      side="bottom"
      align="start"
      sideOffset={8}
      openDelay={200}
      closeDelay={100}
    >
      <span
        className={cn(
          "w-7 h-7 flex items-center justify-center rounded-full transition-colors",
          "focus:outline-none focus:ring-2 focus:ring-white/20 focus:ring-offset-1 focus:ring-offset-transparent",
          iconClassName
        )}
        aria-label={title}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="flex-shrink-0"
        >
          <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.25" />
          <path
            d="M7 6V10M7 4.5V4"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
        </svg>
      </span>
    </Tooltip>
  )
}
