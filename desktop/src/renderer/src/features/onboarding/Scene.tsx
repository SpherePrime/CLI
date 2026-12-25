import { useLayoutEffect, useRef } from 'react'
import { drawScene, responseTarget, type SceneProps } from './drawScene'
import { frames } from './frames'
import './scene.css'

export function Scene(props: SceneProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const response = useRef<HTMLImageElement>(null)
  const next = responseTarget(props)
  function draw() {
    const context = canvas.current?.getContext('2d')
    const current = image.current
    const after = response.current
    if (context && current?.complete && current.naturalWidth) {
      drawScene(context, props, current, after?.complete && after.naturalWidth ? after : undefined)
    }
  }
  useLayoutEffect(draw)
  return (
    <div className="guide-scene" aria-hidden="true">
      <img hidden ref={image} alt="" src={frames[props.target].src} onLoad={draw} />
      {next && <img hidden ref={response} alt="" src={frames[next].src} onLoad={draw} />}
      <canvas ref={canvas} width={1440} height={810} />
    </div>
  )
}
