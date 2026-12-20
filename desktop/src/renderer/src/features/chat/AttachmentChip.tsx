import { Paperclip, X } from 'lucide-react'

export function AttachmentChip({
  name,
  preview,
  disabled,
  onRemove,
  removeLabel
}: {
  name: string
  preview?: string
  disabled: boolean
  onRemove: () => void
  removeLabel: string
}) {
  return (
    <span className={preview ? 'attachment-image' : 'attachment-file-chip'} title={preview ? undefined : name}>
      {preview ? <img src={preview} alt={name} /> : <Paperclip size={12} />}
      {!preview && <span className="attachment-file-name">{name}</span>}
      <button
        className="icon small"
        aria-label={removeLabel}
        disabled={disabled}
        onClick={onRemove}
      >
        <X size={12} />
      </button>
    </span>
  )
}
