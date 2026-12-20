import {
  Atom,
  BookOpen,
  Braces,
  Brackets,
  Database,
  File,
  FileArchive,
  FileCode2,
  FileText,
  FileVideo,
  GitBranch,
  Image,
  Layers,
  Music,
  Package,
  Settings2,
  SquareTerminal,
  Type,
  type LucideIcon
} from 'lucide-react'

const kinds: [RegExp, LucideIcon, string][] = [
  [
    /^(package(-lock)?\.json|yarn\.lock|pnpm-lock\.yaml|cargo\.(toml|lock)|go\.mod)$/i,
    Package,
    'mint'
  ],
  [/^readme(\..*)?$/i, BookOpen, 'sky'],
  [/^\.git/i, GitBranch, 'coral'],
  [/\.(jsx|tsx)$/i, Atom, 'aqua'],
  [/\.[cm]?ts$/i, FileCode2, 'sky'],
  [/\.[cm]?js$/i, FileCode2, 'gold'],
  [/\.(css|scss|sass|less)$/i, Layers, 'lilac'],
  [/\.(html?|xml|vue|svelte)$/i, Brackets, 'coral'],
  [/\.(jsonc?|json5)$/i, Braces, 'gold'],
  [/\.(ya?ml|toml|ini|conf|env|config)$|^\.env\./i, Settings2, 'mint'],
  [/\.(go|py|rs|rb|c|h|cpp|cs|java|kt|php|swift|dart)$/i, FileCode2, 'aqua'],
  [/\.(sh|bash|zsh|bat|cmd|ps1)$/i, SquareTerminal, 'mint'],
  [/\.(mdx?|markdown|txt|rtf|pdf|docx?)$/i, FileText, 'sky'],
  [/\.(svg|png|jpe?g|gif|webp|ico|avif|bmp)$/i, Image, 'rose'],
  [/\.(mov|mp4|webm|mkv|avi)$/i, FileVideo, 'lilac'],
  [/\.(mp3|wav|flac|ogg|m4a)$/i, Music, 'rose'],
  [/\.(woff2?|otf|ttf)$/i, Type, 'lilac'],
  [/\.(sqlite3?|db|sql|csv)$/i, Database, 'aqua'],
  [/\.(zip|gz|tar|7z|rar)$/i, FileArchive, 'gold']
]

export function FileIcon({ name }: { name: string }) {
  const filename = name.split(/[\\/]/).pop() || name
  const [, Icon, tone] = kinds.find(([pattern]) => pattern.test(filename)) ?? [null, File, 'plain']
  return (
    <Icon className="file-icon" data-tone={tone} size={17} strokeWidth={1.8} aria-hidden="true" />
  )
}
