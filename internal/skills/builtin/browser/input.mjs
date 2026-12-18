const virtualKeys = {
  Backspace: 8, Tab: 9, Enter: 13, Shift: 16, Control: 17, Alt: 18,
  Escape: 27, Space: 32, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39,
  ArrowDown: 40, Delete: 46
}

export function input(send) {
  const move = (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
  const mouse = {
    move,
    async click(x, y) {
      await move(x, y)
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
      }
    }
  }
  const dispatch = (name, down) => {
    const code = /^[a-z]$/i.test(name) ? `Key${name.toUpperCase()}` : name
    const key = code === 'Space' ? ' ' : /^Key[A-Z]$/.test(code) ? code.slice(3).toLowerCase() : code.replace(/^Digit(?=\d$)/, '')
    const text = key.length === 1 ? key : key === 'Enter' ? '\r' : ''
    return send('Input.dispatchKeyEvent', {
      type: down ? (text ? 'keyDown' : 'rawKeyDown') : 'keyUp', code, key,
      windowsVirtualKeyCode: virtualKeys[code] ?? (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0),
      text: down ? text : ''
    })
  }
  const keyboard = {
    down: key => dispatch(key, true),
    up: key => dispatch(key, false),
    async press(key) {
      await dispatch(key, true)
      await dispatch(key, false)
    }
  }
  return { mouse, keyboard }
}
