const NOISE_PATTERNS = [
  /\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi,
  /\b(?:doors?|door time|show|showtime|starts?|start|at)\b/gi,
  /\b(?:free|all ages|ages?\s*\d+\+?|21\+|18\+)\b/gi,
  /\b(?:karaoke|dj\s*night|open\s*mic|tba|tbd|hold|night)\b/gi,
]

const TRAILING_CONTEXT = /\b(?:at|doors?|show|starts?|w\/|with)\b.*$/i

function cleanArtistCandidate(value: string) {
  let candidate = value
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*]/g, ' ')
    .replace(/[–—-]\s*.*$/g, ' ')

  for (const pattern of NOISE_PATTERNS) {
    candidate = candidate.replace(pattern, ' ')
  }

  return candidate
    .replace(TRAILING_CONTEXT, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[^\w@]+|[^\w.!?'&@]+$/g, '')
    .trim()
}

export function detectArtistNamesFromTitle(title: string): string[] {
  if (!title.trim()) return []
  const normalized = title
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*]/g, ' ')
    .replace(/\b(?:feat\.?|featuring)\b/gi, '+')

  const parts = normalized.split(/\s*(?:\bw\/|\bwith\b|\+|\/)\s*/i)
  const names = parts
    .map(cleanArtistCandidate)
    .filter(name => name.length > 1)
    .filter(name => !/^(?:and|&|the|a|an)$/i.test(name))
    .filter(name => !/^djs?$/i.test(name))

  return Array.from(new Set(names.map(name => name.replace(/\s+/g, ' ')))).slice(0, 8)
}
