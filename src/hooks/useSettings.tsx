import { useEffect, useState } from 'react'
import api from '../lib/api'
import { DOW_LABELS } from '../lib/utils'

// 학원 설정 (관리자 설정 › 학원 설정 탭에서 변경). 시간은 모두 분 단위
export interface AcademySettings {
    closed_days: number[]          // 휴무 요일 0=일 ~ 6=토, 빈 배열 = 휴무일 없음
    study_minutes_f1: number       // F 1개 자습 시간
    study_minutes_f2: number       // F 2개 자습 시간
    study_minutes_late: number     // 지각 자습 시간 (F와 별개로 더함)
}

export const DEFAULT_SETTINGS: AcademySettings = {
    closed_days: [5],
    study_minutes_f1: 180,
    study_minutes_f2: 420,
    study_minutes_late: 180,
}

// 화면 여러 곳에서 같은 값을 쓰도록 한 번만 불러와 공유
let cache: AcademySettings | null = null
let pending: Promise<void> | null = null
const listeners = new Set<(s: AcademySettings) => void>()

function load() {
    if (!pending) {
        pending = api.get<AcademySettings>('/settings')
            .then(({ data }) => setSettingsCache(data))
            .catch(() => { pending = null })
    }
    return pending
}

export function setSettingsCache(s: AcademySettings) {
    cache = s
    listeners.forEach((fn) => fn(s))
}

export function useSettings() {
    const [settings, setSettings] = useState<AcademySettings>(cache ?? DEFAULT_SETTINGS)
    const [loaded, setLoaded] = useState(!!cache)

    useEffect(() => {
        const fn = (s: AcademySettings) => { setSettings(s); setLoaded(true) }
        listeners.add(fn)
        if (cache) fn(cache)
        else load()
        return () => { listeners.delete(fn) }
    }, [])

    return { settings, loaded }
}

// 자습 필요 시간(분): F(숙제·시험) 개수에 따른 시간 + 지각 시간
export function calcRequiredMinutes(
    reasons: { fHomework: boolean; fRetest: boolean; isLate: boolean },
    s: AcademySettings,
): number | null {
    const fCount = (reasons.fHomework ? 1 : 0) + (reasons.fRetest ? 1 : 0)
    let minutes = 0
    if (fCount === 1) minutes += s.study_minutes_f1
    if (fCount >= 2)  minutes += s.study_minutes_f2
    if (reasons.isLate) minutes += s.study_minutes_late
    return minutes || null
}

export function closedDaysLabel(closedDays: number[]) {
    if (!closedDays.length) return '휴무일 없음'
    return closedDays.map((d) => `${DOW_LABELS[d]}요일`).join(', ')
}
