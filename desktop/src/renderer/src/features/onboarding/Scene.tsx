import { MousePointer2 } from 'lucide-react'
import { camera } from './camera'
import { frames } from './frames'
import './scene.css'

export function Scene({ target, progress }: { target: string; progress: number }) {
  const frame = frames[target]
  const view = camera(frame.x, frame.y, progress)
  return (
    <div className="guide-scene" aria-hidden="true">
      <img
        src={frame.src}
        alt=""
        draggable={false}
        style={{ transform: `translate(${view.left}%, ${view.top}%) scale(${view.scale})` }}
      />
      <div
        className="guide-pointer"
        style={{ left: `${view.cursorX}%`, top: `${view.cursorY}%`, opacity: view.highlight }}
      >
        <span className="guide-focus" />
        <span
          className="guide-ripple"
          style={{ opacity: 1 - view.ripple, transform: `scale(${0.18 + view.ripple * 1.4})` }}
        />
        <MousePointer2 fill="white" stroke="#151925" strokeWidth={1.6} />
      </div>
    </div>
  )
}
