import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ListVideo,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import { PrimeLogo } from '../../components/PrimeLogo'
import { frames } from './frames'
import { Scene } from './Scene'
import { lessons } from './lessons'
import { buildTimeline, clock } from './playback'
import { useGuideMusic } from './useGuideMusic'
import { usePlayback } from './usePlayback'
import './guide.css'

type GuideProps = { onClose: () => void; storageKey: string; english: boolean }

export function Guide(props: GuideProps) {
  return <GuideDialog key={props.storageKey} {...props} />
}

function GuideDialog({ onClose, storageKey, english }: GuideProps) {
  const t = (en: string, ru: string) => (english ? en : ru)
  const timeline = useMemo(() => buildTimeline(lessons(english)), [english])
  const player = usePlayback(`${storageKey}.course`, timeline)
  const { muted, toggleMute } = useGuideMusic(player)
  const soundLabel = muted
    ? t('Unmute music', 'Включить музыку')
    : t('Mute music', 'Выключить музыку')
  const { time, frame, start, end, playing, ended, toggle, seek } = player
  const [overview, setOverview] = useState(true)
  const [expanded, setExpanded] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const primary = useRef<HTMLButtonElement>(null)
  const chapter = timeline.chapters[frame.step.chapter]
  const stepIndex = timeline.steps.indexOf(frame.step)
  const chapterStart = timeline.steps.findIndex((step) => step.chapter === frame.step.chapter)
  const chapterEnd = timeline.steps.findIndex((step) => step.chapter > frame.step.chapter)
  const stepCount = (chapterEnd < 0 ? timeline.steps.length : chapterEnd) - chapterStart
  const resume = time > 0 && time < timeline.duration
  const playLabel = playing ? t('Pause', 'Пауза') : t('Play', 'Воспроизвести')
  const sizeLabel = expanded ? t('Restore', 'Свернуть') : t('Expand', 'Развернуть')
  const chaptersLabel = t('Chapters', 'Главы')
  const previousChapter = t('Previous chapter', 'Предыдущая глава')
  const nextChapter = t('Next chapter', 'Следующая глава')
  const previous = t('Previous step', 'Предыдущий шаг')
  const next = t('Next step', 'Следующий шаг')
  const close = t('Close', 'Закрыть')
  const showNextChapter = player.chapter !== null && player.chapter + 1 < timeline.chapters.length
  const replay = t('Replay', 'Повторить')

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  useLayoutEffect(() => {
    primary.current?.focus({ preventScroll: true })
  }, [overview, ended])

  function openChapters() {
    player.returnToCourse()
    setExpanded(false)
    setOverview(true)
  }

  function openChapter(index: number) {
    player.play(index, timeline.chapters[index].start)
    setOverview(false)
  }

  function playCourse(position: number) {
    player.play(null, position)
    setOverview(false)
  }

  function changeChapter(index: number) {
    if (player.chapter === null) playCourse(timeline.chapters[index].start)
    else openChapter(index)
  }

  function keyDown(event: KeyboardEvent<HTMLDialogElement>) {
    event.stopPropagation()
    if (overview || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.code === 'KeyM') {
      event.preventDefault()
      if (!event.repeat) toggleMute()
      return
    }
    if (event.target instanceof HTMLInputElement && event.key !== ' ') return
    if (event.key === 'ArrowLeft') seek(frame.previous)
    else if (event.key === 'ArrowRight') seek(frame.next)
    else if (event.code === 'KeyF') setExpanded(!expanded)
    else if (
      event.code === 'KeyK' ||
      (event.key === ' ' && !(event.target instanceof HTMLButtonElement))
    )
      toggle()
    else return
    event.preventDefault()
  }

  return (
    <dialog
      ref={dialog}
      lang={english ? 'en' : 'ru'}
      aria-label={t('Prime Desktop tour', 'Знакомство с Prime Desktop')}
      className={`prime-guide ${overview ? 'guide-overview' : expanded ? 'guide-expanded' : ''}`}
      onKeyDown={keyDown}
      onCancel={(event) => {
        event.preventDefault()
        if (overview) onClose()
        else openChapters()
      }}
    >
      <button className="guide-close" onClick={onClose} aria-label={close} title={close}>
        <X size={18} />
      </button>
      {overview ? (
        <div className="guide-intro">
          <section className="guide-poster">
            <div className="guide-preview" aria-hidden="true">
              <img src={frames.intro.src} alt="" draggable={false} />
            </div>
            <PrimeLogo />
            <h2>
              {t('A guide to', 'Знакомство с')} <span>Prime Desktop</span>
            </h2>
            <p>
              {resume
                ? `${chapter.title} · ${clock(time)} / ${clock(timeline.duration)}`
                : t(
                    'Watch the full tour or choose a chapter. Music starts with playback.',
                    'Посмотрите весь курс или выберите главу. Музыку можно выключить клавишей M.'
                  )}
            </p>
            <div className="guide-start">
              <button
                ref={primary}
                className="guide-cta"
                onClick={() => playCourse(resume ? time : 0)}
              >
                <Play size={16} fill="currentColor" />
                {resume ? t('Continue tour', 'Продолжить') : t('Watch all', 'Смотреть всё')}
                <small>{clock(timeline.duration - (resume ? time : 0))}</small>
              </button>
              {resume && (
                <button className="guide-restart" onClick={() => playCourse(0)}>
                  <RotateCcw size={16} />
                  {t('Start over', 'С начала')}
                </button>
              )}
              <button className="guide-skip" onClick={onClose}>
                {t('Skip', 'Пропустить')}
              </button>
            </div>
          </section>
          <section className="guide-list">
            <h3>{chaptersLabel}</h3>
            {timeline.chapters.map(({ title, duration, start }, index) => (
              <button key={start} onClick={() => openChapter(index)}>
                <span className="guide-index">
                  {player.watched[index] >= duration ? (
                    <CheckCircle2 size={19} aria-label={t('Watched', 'Просмотрено')} />
                  ) : (
                    String(index + 1).padStart(2, '0')
                  )}
                </span>
                <span>{title}</span>
                <small>{clock(duration)}</small>
                <ChevronRight size={16} />
              </button>
            ))}
          </section>
        </div>
      ) : (
        <div className="guide-player">
          <div className="guide-heading">
            <button className="guide-back" onClick={openChapters} title={`${chaptersLabel} (Esc)`}>
              <ListVideo size={18} />
              {chaptersLabel}
            </button>
            <button
              aria-label={previousChapter}
              title={previousChapter}
              disabled={frame.step.chapter === 0}
              onClick={() => changeChapter(frame.step.chapter - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <strong>{chapter.title}</strong>
            {!(ended && showNextChapter) && (
              <button
                aria-label={nextChapter}
                title={nextChapter}
                disabled={frame.step.chapter === timeline.chapters.length - 1}
                onClick={() => changeChapter(frame.step.chapter + 1)}
              >
                <ChevronRight size={18} />
              </button>
            )}
            <span className="guide-step">
              {t('Step', 'Шаг')} {stepIndex - chapterStart + 1} / {stepCount}
            </span>
          </div>
          <div className="guide-stage">
            <button
              className="guide-screen"
              aria-label={t('Toggle playback', 'Управление просмотром')}
              tabIndex={-1}
              onClick={toggle}
            >
              <Scene
                english={english}
                target={frame.step.target}
                progress={frame.progress}
                previousTarget={
                  stepIndex > chapterStart ? timeline.steps[stepIndex - 1].target : undefined
                }
              />
            </button>
          </div>
          <div className="guide-caption" aria-live="polite" aria-atomic="true">
            {frame.step.caption}
          </div>
          <div className="guide-toolbar">
            <input
              type="range"
              min={start}
              max={end}
              value={time}
              step="any"
              aria-label={t('Seek', 'Перемотка')}
              aria-valuetext={`${clock(time - start)} / ${clock(end - start)}`}
              style={{ backgroundSize: `${(100 * (time - start)) / (end - start)}% 3px, 100% 3px` }}
              onChange={(event) => seek(event.currentTarget.valueAsNumber)}
            />
            {ended ? (
              <div className="guide-actions guide-finish">
                <button onClick={toggle}>
                  <RotateCcw size={16} />
                  {replay}
                </button>
                {showNextChapter && (
                  <button
                    ref={primary}
                    className="guide-cta"
                    onClick={() => openChapter(frame.step.chapter + 1)}
                  >
                    {nextChapter}
                    <ChevronRight size={16} />
                  </button>
                )}
                {player.chapter === null ? (
                  <button ref={primary} className="guide-cta" onClick={onClose}>
                    {t('Finish', 'Завершить')}
                  </button>
                ) : (
                  <button
                    ref={showNextChapter ? undefined : primary}
                    className={showNextChapter ? undefined : 'guide-cta'}
                    onClick={openChapters}
                  >
                    {t('Back to chapters', 'К списку глав')}
                  </button>
                )}
              </div>
            ) : (
              <div className="guide-actions">
                <button
                  disabled={frame.step.start === start}
                  aria-label={previous}
                  title={`${previous} (←)`}
                  onClick={() => seek(frame.previous)}
                >
                  <SkipBack size={17} />
                </button>
                <button
                  ref={primary}
                  className="guide-play"
                  aria-label={playLabel}
                  title={`${playLabel} (K)`}
                  onClick={toggle}
                >
                  {playing ? (
                    <Pause size={17} fill="currentColor" />
                  ) : (
                    <Play size={17} fill="currentColor" />
                  )}
                </button>
                <button aria-label={next} title={`${next} (→)`} onClick={() => seek(frame.next)}>
                  <SkipForward size={17} />
                </button>
                <span className="guide-clock">
                  {clock(time - start)} / {clock(end - start)}
                </span>
                <button
                  className="guide-mute"
                  aria-label={soundLabel}
                  title={`${soundLabel} (M)`}
                  onClick={toggleMute}
                >
                  {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
                </button>
                <button
                  aria-label={`${t('Speed', 'Скорость')} ${player.speed}×`}
                  title={t('Playback speed', 'Скорость просмотра')}
                  onClick={() => player.setSpeed(player.speed === 2 ? 0.75 : player.speed + 0.25)}
                >
                  {player.speed}×
                </button>
                <button
                  aria-label={sizeLabel}
                  title={`${sizeLabel} (F)`}
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded ? <Minimize size={17} /> : <Maximize size={17} />}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </dialog>
  )
}
