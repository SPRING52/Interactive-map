import type { Visit } from './marks'

// Draw locally so visit symbols stay legible even when the map font service is offline.
export function visitIcon(state: Visit, nickname?: string) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 48
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.strokeStyle = '#19273f'
  ctx.lineWidth = 3
  ctx.lineJoin = 'round'
  function person(x: number, size: number) {
    ctx.beginPath()
    ctx.arc(x, 17, size, 0, Math.PI * 2)
    ctx.moveTo(x - size * 1.5, 36)
    ctx.bezierCurveTo(x - size * 1.5, 21, x + size * 1.5, 21, x + size * 1.5, 36)
    ctx.closePath()
    ctx.stroke()
    ctx.fill()
  }
  if (state === 'mine') person(24, 7)
  if (state === 'both') {
    person(15, 5.5)
    person(33, 5.5)
  }
  if (state === 'friend') {
    const text = Array.from(nickname?.trim() || '★')[0].toUpperCase()
    ctx.font = 'bold 30px sans-serif'
    ctx.textAlign = 'center'
    ctx.strokeText(text, 24, 34, 32)
    ctx.fillText(text, 24, 34, 32)
  }
  return canvas
}
