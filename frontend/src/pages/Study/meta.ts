import type { StudyLanguage, StudySkill } from '@/types'

export const LANGS: { key: StudyLanguage; label: string; flag: string; color: string; bg: string }[] = [
  { key: 'fr', label: '法语', flag: '🇫🇷', color: '#2b5fa8', bg: '#e8f0fb' },
  { key: 'en', label: '英语', flag: '🇬🇧', color: '#a3453b', bg: '#fbecea' },
  { key: 'ja', label: '日语', flag: '🇯🇵', color: '#8a6a1f', bg: '#f8f1de' },
]

export const langMeta = (key: string) => LANGS.find((l) => l.key === key) ?? LANGS[0]

export const SKILL_LABEL: Record<StudySkill, string> = {
  listening: '听力',
  reading: '阅读',
  writing: '写作',
  speaking: '口语',
  vocab: '单词',
  grammar: '语法',
  review: '复盘',
  other: '其他',
}

export const SKILLS = Object.keys(SKILL_LABEL) as StudySkill[]

export const errMsg = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback
