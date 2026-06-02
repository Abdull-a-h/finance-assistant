'use client'

import { useEffect, useRef, useState } from 'react'
import { BarChart2, ChevronDown, ChevronUp } from 'lucide-react'

interface Summary { year: number; month: number; total: number; categories: { category: string; total_spend: number }[] }

const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
const COLORS = ['#3b82f6','#10b981','#f59e0b','#ef4444','#8b5cf6','#06b6d4','#f97316','#ec4899','#14b8a6','#84cc16']

export function SpendingChart() {
  const [open, setOpen]           = useState(false)
  const [summaries, setSummaries] = useState<Summary[]>([])
  const [loading, setLoading]     = useState(false)
  const [loaded, setLoaded]       = useState(false)
  const canvasRef                 = useRef<HTMLCanvasElement>(null)

  async function load() {
    if (loaded) return
    setLoading(true)
    try {
      const res = await fetch('/api/summaries')
      const { summaries: raw } = await res.json()
      setSummaries(raw || [])
      setLoaded(true)
    } finally {
      setLoading(false)
    }
  }

  function toggle() {
    if (!open) load()
    setOpen(o => !o)
  }

  useEffect(() => {
    if (!open || !summaries.length || !canvasRef.current) return
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = window.devicePixelRatio || 1
    const W = canvas.offsetWidth
    const H = canvas.offsetHeight
    canvas.width  = W * dpr
    canvas.height = H * dpr
    ctx.scale(dpr, dpr)

    // Collect all categories
    const allCats = Array.from(new Set(summaries.flatMap(s => s.categories.map(c => c.category)))).slice(0, 10)
    const months  = [...summaries].reverse() // oldest first

    const padL = 52, padR = 16, padT = 16, padB = 40
    const chartW = W - padL - padR
    const chartH = H - padT - padB

    const maxTotal = Math.max(...summaries.map(s => s.total), 1)
    const barW     = chartW / months.length
    const barPad   = barW * 0.15

    ctx.clearRect(0, 0, W, H)

    // Grid lines
    ctx.strokeStyle = '#f0f0f0'
    ctx.lineWidth   = 1
    for (let i = 0; i <= 4; i++) {
      const y = padT + (chartH / 4) * i
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + chartW, y); ctx.stroke()
      ctx.fillStyle   = '#9ca3af'
      ctx.font        = '10px sans-serif'
      ctx.textAlign   = 'right'
      const val = maxTotal - (maxTotal / 4) * i
      ctx.fillText(`$${val >= 1000 ? (val/1000).toFixed(1)+'k' : val.toFixed(0)}`, padL - 4, y + 4)
    }

    // Stacked bars
    months.forEach((m, mi) => {
      const x    = padL + mi * barW + barPad / 2
      const bw   = barW - barPad
      let yOffset = padT + chartH

      const spendMap: Record<string, number> = {}
      m.categories.forEach(c => { spendMap[c.category] = Number(c.total_spend) })

      allCats.forEach((cat, ci) => {
        const spend = spendMap[cat] || 0
        if (!spend) return
        const bh = (spend / maxTotal) * chartH
        yOffset -= bh
        ctx.fillStyle = COLORS[ci % COLORS.length]
        ctx.beginPath()
        ctx.roundRect(x, yOffset, bw, bh, ci === allCats.length - 1 ? [3, 3, 0, 0] : 0)
        ctx.fill()
      })

      // Month label
      ctx.fillStyle = '#6b7280'
      ctx.font      = '10px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(`${MONTH_NAMES[m.month - 1]} ${m.year}`, padL + mi * barW + barW / 2, H - padB + 14)
    })

    // Legend
    const legendY = H - padB + 28
    let legendX   = padL
    allCats.slice(0, 6).forEach((cat, ci) => {
      ctx.fillStyle = COLORS[ci % COLORS.length]
      ctx.fillRect(legendX, legendY, 8, 8)
      ctx.fillStyle = '#6b7280'
      ctx.font      = '9px sans-serif'
      ctx.textAlign = 'left'
      ctx.fillText(cat, legendX + 11, legendY + 8)
      legendX += ctx.measureText(cat).width + 22
    })
  }, [open, summaries])

  return (
    <div className="border-b border-gray-200 bg-white">
      <button
        onClick={toggle}
        className="w-full flex items-center justify-between px-6 py-3 hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-center gap-2 text-sm font-medium text-gray-700">
          <BarChart2 size={15} className="text-blue-500" />
          Spending Overview
        </div>
        {open ? <ChevronUp size={15} className="text-gray-400" /> : <ChevronDown size={15} className="text-gray-400" />}
      </button>

      {open && (
        <div className="px-4 pb-4">
          {loading ? (
            <div className="h-48 flex items-center justify-center text-sm text-gray-400">Loading…</div>
          ) : summaries.length === 0 ? (
            <div className="h-32 flex items-center justify-center text-sm text-gray-400">No spending data yet.</div>
          ) : (
            <canvas ref={canvasRef} className="w-full" style={{ height: 220 }} />
          )}
        </div>
      )}
    </div>
  )
}
