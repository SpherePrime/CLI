export function queryDesktop({ steps, action, attribute }) {
  const normalize = value => (value ?? '').replace(/\s+/g, ' ').trim()
  const text = node => normalize(node.textContent)
  const matches = (value, { name, exact }) => {
    if (name === undefined) return true
    if (typeof name !== 'string') return new RegExp(name.source, name.flags).test(value)
    return exact ? value === name : value.toLowerCase().includes(name.toLowerCase())
  }
  const label = node => {
    const ids = node.getAttribute('aria-labelledby')
    if (ids) return normalize(ids.split(/\s+/).map(id => document.getElementById(id)?.textContent).join(' '))
    return normalize(node.getAttribute('aria-label')) || Array.from(node.labels ?? [], text).join(' ')
  }
  const visible = node => node.checkVisibility({ visibilityProperty: true }) && node.getClientRects().length > 0
  const roles = { button: 'button', textarea: 'textbox', dialog: 'dialog', section: 'region' }
  const role = node => node.getAttribute('role') || roles[node.localName] ||
    (node.matches('input:is([type=text],[type=url],[type=email],[type=tel],:not([type]))') && 'textbox')
  let nodes = [document]
  for (const step of steps) {
    if (step.kind === 'index') {
      nodes = nodes.slice(step.index, step.index === -1 ? undefined : step.index + 1)
    } else if (step.kind === 'filter') {
      nodes = nodes.filter(node => matches(text(node), step))
    } else {
      const selector = step.kind === 'css' ? step.selector : step.kind === 'label' ? 'input,textarea,select' : '*'
      nodes = [...new Set(nodes.flatMap(root => Array.from(root.querySelectorAll(selector))))]
      if (step.kind === 'role') nodes = nodes.filter(node => role(node) === step.role &&
        matches(label(node) || text(node) || node.title, step) && !node.closest('[aria-hidden=true],[inert]') && visible(node))
      if (step.kind === 'label') nodes = nodes.filter(node => matches(label(node), step))
      if (step.kind === 'text') nodes = nodes.filter(node => matches(text(node), step) &&
        !Array.from(node.children).some(child => matches(text(child), step)))
    }
  }
  if (action === 'count') return nodes.length
  if (nodes.length > 1) throw new Error(`Ambiguous locator (${nodes.length} matches): ${JSON.stringify(steps)}`)
  const node = nodes[0]
  if (!node) return null
  if (action === 'attribute') return { value: node.getAttribute(attribute) }
  if (action === 'text') return text(node)
  if (action === 'value') return node.value
  if (action === 'checked') return node.checked
  if (!visible(node)) return null
  if (action === 'visible') return true
  if (action === 'box') return node.getBoundingClientRect().toJSON()
  if (node.matches(':disabled,[aria-disabled=true]')) return null
  if (action === 'focus' || action === 'select') {
    if (action === 'select' && node.readOnly) return null
    node.focus()
    if (action === 'select') node.select()
    return document.activeElement === node
  }
  node.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  const rect = node.getBoundingClientRect()
  const x = (Math.max(0, rect.left) + Math.min(innerWidth, rect.right)) / 2
  const y = (Math.max(0, rect.top) + Math.min(innerHeight, rect.bottom)) / 2
  return node.contains(document.elementFromPoint(x, y)) ? { x, y } : null
}
