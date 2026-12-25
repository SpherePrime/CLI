import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  CheckCircle2,
  ChevronRight,
  ListVideo,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  X
} from 'lucide-react'
import { PrimeLogo } from '../../components/PrimeLogo'
import { frames } from './frames'
import { Scene } from './Scene'
import { lessons } from './lessons'
import { buildTimeline, clock } from './playback'
import { usePlayback } from './usePlayback'
import './guide.css'

type GuideProps = { onClose: () => void; storageKey: string; english: boolean }

export function Guide(props: GuideProps) {
  return <GuideDialog key={props.storageKey} {...props} />
}

function GuideDialog({ onClose, storageKey, english }: GuideProps) {
  const t = (en: string, ru: string) => (english ? en : ru)
  const timeline = useMemo(() => buildTimeline(lessons(english)), [english])
  const player = usePlayback(`${storageKey}.quick`, timeline)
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
  const resume = time > chapter.start && time < chapter.start + chapter.duration
  const playLabel = playing ? t('Pause', 'Пауза') : t('Play', 'Воспроизвести')
  const sizeLabel = expanded ? t('Restore', 'Свернуть') : t('Expand', 'Развернуть')
  const chaptersLabel = t('Chapters', 'Главы')
  const previous = t('Previous step', 'Предыдущий шаг')
  const next = t('Next step', 'Следующий шаг')
  const close = t('Close', 'Закрыть')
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
    player.pause()
    setOverview(true)
  }

  function openChapter(index: number) {
    player.play(index, timeline.chapters[index].start)
    setOverview(false)
  }

  function keyDown(event: KeyboardEvent<HTMLDialogElement>) {
    event.stopPropagation()
    if (overview || event.altKey || event.ctrlKey || event.metaKey) return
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
        if (!overview && expanded) setExpanded(false)
        else onClose()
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
              {t('Quick start', 'Быстрый старт')} <span>Prime Desktop</span>
            </h2>
            <p>
              {resume
                ? frame.step.caption
                : t(
                    'Open a project, send a request and find the tools you need.',
                    'Откройте проект, отправьте первый запрос и найдите нужные инструменты.'
                  )}
            </p>
            <div className="guide-start">
              <button
                ref={primary}
                className="guide-cta"
                onClick={() => {
                  player.play(resume ? frame.step.chapter : 0, resume ? time : 0)
                  setOverview(false)
                }}
              >
                <Play size={16} fill="currentColor" />
                {resume ? t('Continue', 'Продолжить') : t('Watch tour', 'Начать просмотр')}
                <small>
                  {clock(resume ? time - chapter.start : timeline.chapters[0].duration)}
                </small>
              </button>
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
            <button onClick={openChapters}>
              <ListVideo size={18} />
              {chaptersLabel}
            </button>
            <strong>{chapter.title}</strong>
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
                nextTarget={
                  stepIndex + 1 === chapterEnd ? undefined : timeline.steps[stepIndex + 1]?.target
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
                {player.chapter !== null && player.chapter + 1 < timeline.chapters.length && (
                  <button onClick={() => openChapter(frame.step.chapter + 1)}>
                    {t('Next chapter', 'Следующая глава')}
                    <ChevronRight size={16} />
                  </button>
                )}
                <button ref={primary} className="guide-cta" onClick={onClose}>
                  {t('Finish', 'Завершить')}
                </button>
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
