export const panelGutter = 8
export const railWidth = 48
export const navigationRailWidth = 48
const minimumChat = 360
const minimumChatWithInspector = 460

export function panelGeometry(
  width: number,
  sidebarWidth: number,
  inspectorWidth: number,
  sidebarVisible: boolean,
  inspectorVisible: boolean,
  sidebarCollapsed = false,
  inspectorCollapsed = false,
  editorVisible = false
) {
  const editorSpace = editorVisible ? 300 + panelGutter : 0
  const compact = width < 1050
  const leftRailWidth = compact ? railWidth : navigationRailWidth
  const railsWidth =
    (sidebarVisible ? leftRailWidth + panelGutter : 0) +
    (inspectorVisible ? railWidth + panelGutter : 0)
  const sidebarResizable = sidebarVisible && !compact
  const inspectorResizable = inspectorVisible && !compact
  const inspectorMax = Math.max(
    280,
    width -
      railsWidth -
      panelGutter -
      (editorVisible ? 300 + editorSpace : minimumChatWithInspector)
  )
  const inspectorOpen = inspectorResizable && !inspectorCollapsed
  const inspector = inspectorOpen ? Math.max(280, Math.min(inspectorMax, inspectorWidth)) : 0
  const sidebarCandidate = Math.max(210, Math.min(400, sidebarWidth))
  const sidebarFits =
    width -
      railsWidth -
      sidebarCandidate -
      panelGutter -
      editorSpace -
      (inspector ? inspector + panelGutter : 0) >=
    minimumChat
  const sidebarOpen = sidebarResizable && !sidebarCollapsed && sidebarFits
  const sidebar = sidebarOpen ? sidebarCandidate : 0
  const rail = (base: number, open: boolean, resizable: boolean) =>
    `${resizable && !open ? base : base + panelGutter}px`
  const columns = [
    sidebarVisible ? rail(leftRailWidth, sidebarOpen, sidebarResizable) : '',
    sidebarOpen ? `${sidebar}px` : '',
    sidebarResizable ? `${panelGutter}px` : '',
    'minmax(0, 1fr)',
    inspectorResizable ? `${panelGutter}px` : '',
    inspectorOpen ? `${inspector}px` : '',
    inspectorVisible ? rail(railWidth, inspectorOpen, inspectorResizable) : ''
  ]
    .filter(Boolean)
    .join(' ')
  return {
    compact,
    sidebarOpen,
    inspectorOpen,
    sidebarResizable,
    inspectorResizable,
    sidebar,
    inspector,
    inspectorMax,
    inspectorWithSidebarMax: Math.max(
      280,
      width -
        railsWidth -
        sidebarCandidate -
        panelGutter * 2 -
        minimumChat -
        editorSpace
    ),
    columns
  }
}

export function chatCenterShift(
  layout: ReturnType<typeof panelGeometry>,
  sidebarVisible: boolean,
  inspectorVisible: boolean,
  editorVisible: boolean
) {
  if (editorVisible) return 0
  const side = (visible: boolean, panel: number, base: number) =>
    visible ? base + panelGutter + (panel ? panel + panelGutter : 0) : 0
  return Math.round(
    (side(inspectorVisible, layout.inspector, railWidth) -
      side(sidebarVisible, layout.sidebar, layout.compact ? railWidth : navigationRailWidth)) / 2
  )
}
