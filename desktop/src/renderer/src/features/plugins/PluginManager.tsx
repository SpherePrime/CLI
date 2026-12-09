import { useI18n } from '../../i18n'
import { useEffect, useRef, useState } from 'react'
import { Mic, Puzzle, RefreshCw, Check, LoaderCircle } from 'lucide-react'
import { Modal } from '../../components/Modal'
import type { Workspace } from '../../app/useWorkspace'
import './plugins.css'

export function PluginManager({
  workspace: w,
  close
}: {
  workspace: Workspace
  close: () => void
}) {
  const { t } = useI18n()
  const [plugins, setPlugins] = useState<any[]>([])
  const [tasks, setTasks] = useState<any[]>([])
  const [loading, setLoading] = useState(Boolean(w.project))
  const [working, setWorking] = useState('')
  const [error, setError] = useState('')
  const mountedRef = useRef(true)
  const scopeRef = useRef(0)
  async function refresh(scope = scopeRef.current) {
    if (!w.project) return
    try {
      const [items, active] = await Promise.all([w.call('plugins'), w.call('pluginTasks')])
      if (!mountedRef.current || scopeRef.current !== scope) return
      setPlugins(Array.isArray(items) ? items : items.plugins || [])
      setTasks(active || [])
    } catch (error: any) {
      if (!mountedRef.current || scopeRef.current !== scope) return
      setError(error.message)
    } finally {
      if (mountedRef.current && scopeRef.current === scope) setLoading(false)
    }
  }
  useEffect(() => {
    mountedRef.current = true
    const scope = ++scopeRef.current
    if (!w.project) {
      setPlugins([])
      setTasks([])
      setError('')
      setLoading(false)
      return () => {
        scopeRef.current++
        mountedRef.current = false
      }
    }
    setLoading(true)
    setError('')
    void refresh(scope)
    const timer = setInterval(() => void refresh(scope), 2000)
    return () => {
      scopeRef.current++
      mountedRef.current = false
      clearInterval(timer)
    }
  }, [w.project?.id])
  return (
    <Modal title={t('Плагины Prime')} close={close} className="plugins-modal">
      <p className="muted">
        {t('Дополнительные возможности встроенного CLI. Плагины устанавливаются по вашему выбору.')}
      </p>
      {!w.project && <p className="empty-small">{t('Сначала откройте проект')}</p>}
      {error && <p className="error-text">{error}</p>}
      {loading && <p className="muted">{t('Загружаем плагины…')}</p>}
      {plugins.map((plugin) => (
        <div className="plugin-card" key={plugin.name}>
          <span className="plugin-icon">
            {plugin.name === 'voice' ? <Mic size={22} /> : <Puzzle size={22} />}
          </span>
          <div>
            <h3>{plugin.title || plugin.name}</h3>
            <p>{plugin.description || t('Дополнительная возможность Prime')}</p>
            {plugin.name === 'voice' && (
              <small>{t('Alt+V · запись и распознавание в поле ввода')}</small>
            )}
          </div>
          <button
            className={plugin.enabled ? 'quiet' : 'primary'}
            disabled={
              working === plugin.name ||
              tasks.some((task) => task.name === plugin.name && task.state === 'running')
            }
            onClick={async () => {
              const scope = scopeRef.current
              setWorking(plugin.name)
              setError('')
              try {
                await w.call(plugin.enabled ? 'pluginDisable' : 'pluginEnable', {
                  name: plugin.name
                })
                await refresh(scope)
              } catch (error: any) {
                if (mountedRef.current && scopeRef.current === scope) setError(error.message)
              } finally {
                if (mountedRef.current && scopeRef.current === scope) setWorking('')
              }
            }}
          >
            {working === plugin.name ? (
              <LoaderCircle size={14} className="spin" />
            ) : plugin.enabled ? (
              t('Выключить')
            ) : (
              t('Включить')
            )}
          </button>
        </div>
      ))}
      {tasks.map((task, index) => (
        <div className="plugin-task" key={index}>
          {task.state === 'running' ? (
            <LoaderCircle size={15} className="spin" />
          ) : (
            <Check size={15} />
          )}
          <span>
            {task.name} · {task.text || task.phase || task.state}
            {task.error && <small className="error-text">{task.error}</small>}
          </span>
          {task.total > 0 && <progress value={task.done} max={task.total} />}
        </div>
      ))}
    </Modal>
  )
}
