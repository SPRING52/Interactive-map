import { useLayoutEffect, useRef, type PointerEvent } from 'react'

type Drag = {
  id: number
  y: number
  start: number
  middle: number
  full: number
  height: number
}

// Stop the compatibility click from landing on the map after the panel moves.
function preventTap(e: TouchEvent) {
  if (e.cancelable) e.preventDefault()
}

function snap({ height, start, full, middle }: Drag) {
  const delta = height - start
  const threshold = Math.min(64, (full - middle) / 3)
  if (delta > threshold) return height > (full + middle) / 2 || start >= middle - 1 ? full : middle
  if (delta < -threshold) return height < middle / 2 || start <= middle + 1 ? 0 : middle
  if (start < middle / 2) return 0
  return start > (full + middle) / 2 ? full : middle
}

export function useSheet(
  hidden: boolean,
  expanded: boolean,
  setPanel: (hidden: boolean, expanded: boolean) => void,
) {
  const panel = useRef<HTMLElement>(null)
  const drag = useRef<Drag | null>(null)
  const frame = useRef(0)
  const moved = useRef(false)

  function reset() {
    cancelAnimationFrame(frame.current)
    drag.current = null
    const sheet = panel.current
    if (!sheet) return
    const root = sheet.parentElement!
    delete root.dataset.sliding
    root.style.removeProperty('--sheet')
    sheet.style.removeProperty('height')
    sheet.style.removeProperty('transform')
  }

  useLayoutEffect(() => {
    window.addEventListener('resize', reset)
    return () => {
      window.removeEventListener('resize', reset)
      reset()
    }
  }, [hidden, expanded])

  function onPointerDown(e: PointerEvent<HTMLElement>) {
    if (!e.isPrimary || e.button !== 0 || !matchMedia('(max-width: 760px)').matches) return
    const sheet = panel.current!
    const root = sheet.parentElement!
    const start =
      root.hasAttribute('data-sliding') || !hidden
        ? root.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top
        : 0
    reset()
    moved.current = false
    if (e.pointerType === 'touch') {
      e.currentTarget.addEventListener('touchend', preventTap, { once: true, passive: false })
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, y: e.clientY, start, middle: 0, full: 0, height: start }
  }

  function draw(d: Drag, height: number) {
    const sheet = panel.current!
    const root = sheet.parentElement!
    root.dataset.sliding = ''
    root.style.setProperty('--sheet', Math.min(height, d.middle) + 'px')
    // Slide the whole list offscreen below the middle stop, keeping its scroll position.
    sheet.style.height = Math.max(height, d.middle) + 'px'
    sheet.style.transform = 'translateY(' + Math.max(0, d.middle - height) + 'px)'
  }

  function onPointerMove(e: PointerEvent) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const delta = d.y - e.clientY
    if (!moved.current) {
      if (Math.abs(delta) < 6) return
      moved.current = true
      // Measure once, only on drag, including safe areas and walk controls.
      const sheet = panel.current!
      sheet.parentElement!.dataset.sliding = ''
      sheet.style.height = 'var(--full-sheet)'
      d.full = sheet.getBoundingClientRect().height
      sheet.style.height = 'var(--middle)'
      d.middle = sheet.getBoundingClientRect().height
      if (hidden) {
        const handle = sheet.querySelector('.handle')!
        d.start = sheet.getBoundingClientRect().bottom - d.y + handle.getBoundingClientRect().height / 2
      }
    }
    d.height = Math.max(0, Math.min(d.full, d.start + delta))
    draw(d, d.height)
  }

  function onPointerUp(e: PointerEvent) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (!moved.current) {
      if (e.pointerType === 'touch' && e.currentTarget instanceof HTMLButtonElement) {
        moved.current = true
        setPanel(false, !hidden && !expanded)
      }
      return
    }
    // A short deliberate swipe advances one stop. A long drag can skip the middle.
    const target = snap(d)
    const start = performance.now()
    const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180
    const settle = (now: number) => {
      const t = duration ? Math.min(1, (now - start) / duration) : 1
      if (t < 1) {
        draw(d, target + (d.height - target) * (1 - t) ** 3)
        frame.current = requestAnimationFrame(settle)
      } else {
        reset()
        setPanel(target === 0, target === d.full)
      }
    }
    settle(start)
  }

  function cancel(e: PointerEvent) {
    if (drag.current?.id === e.pointerId) reset()
  }

  return {
    panel,
    grip: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
    },
    toggle: (e: React.MouseEvent) => {
      if (!e.detail || !moved.current) setPanel(false, !hidden && !expanded)
    },
  }
}
