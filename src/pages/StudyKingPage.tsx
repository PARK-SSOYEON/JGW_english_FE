import { useEffect, useMemo, useState } from 'react'
import api from '../lib/api'
import { StudyEvent, StudyLog, StudyRankingRow } from '../types'
import { useToast } from '../components/common/Toast'
import { useAuth } from '../hooks/useAuth'
import { formatDate, formatTime, gradeLabel, minutesToHM, todayStr } from '../lib/utils'
import StudyLogTimeModal from '../components/calendar/StudyLogTimeModal'

// 1·2·3위 색 (금·은·동)
const MEDAL = [
    { bg: '#FFF8E1', border: '#F2C94C', text: '#A16207', bar: '#E9B42A' },
    { bg: '#F4F6F9', border: '#CBD5E1', text: '#475569', bar: '#94A3B8' },
    { bg: '#FBF1E8', border: '#E3B48A', text: '#9A4E16', bar: '#C9834A' },
]
const PODIUM_HEIGHT = [224, 188, 168]   // 1위, 2위, 3위 블록 높이(px)

const day = (d: string) => d.slice(0, 10)

function dDay(end: string) {
    const diff = Math.round((new Date(day(end)).getTime() - new Date(todayStr()).getTime()) / 86400000)
    if (diff > 0) return `D-${diff}`
    if (diff === 0) return 'D-DAY'
    return '종료'
}

function gradeOrder(label: string) {
    return (label.startsWith('중') ? 0 : 10) + Number(label.slice(1))
}

export default function StudyKingPage() {
    const [events, setEvents] = useState<StudyEvent[]>([])
    const [eventId, setEventId] = useState<number | null>(null)
    const [rows, setRows] = useState<StudyRankingRow[]>([])
    const [loading, setLoading] = useState(false)
    const [grade, setGrade] = useState('전체')
    const [query, setQuery] = useState('')
    const [openId, setOpenId] = useState<number | null>(null)
    const [logs, setLogs] = useState<StudyLog[]>([])
    const [logsLoading, setLogsLoading] = useState(false)
    const [editLog, setEditLog] = useState<StudyLog | null>(null)
    const toast = useToast()
    const { isSuper } = useAuth()

    const event = events.find((e) => e.id === eventId) || null

    // 이벤트 목록: 오늘 진행 중인 이벤트, 없으면 가장 최근 이벤트를 기본으로
    useEffect(() => {
        api.get<StudyEvent[]>('/study-events')
            .then(({ data }) => {
                setEvents(data)
                const t = todayStr()
                const live = data.find((e) => day(e.start_date) <= t && t <= day(e.end_date))
                setEventId((live || data[0])?.id ?? null)
            })
            .catch(() => toast('이벤트 불러오기 실패', 'error'))
    }, [])

    const fetchRanking = async (quiet = false) => {
        if (!eventId) return
        if (!quiet) setLoading(true)
        try {
            const { data } = await api.get<StudyRankingRow[]>(`/study-events/${eventId}/ranking`)
            setRows(data)
        } catch {
            if (!quiet) toast('순위 불러오기 실패', 'error')
        } finally {
            setLoading(false)
        }
    }

    const fetchLogs = async (studentId: number) => {
        if (!eventId) return
        setLogsLoading(true)
        try {
            const { data } = await api.get<StudyLog[]>(`/study-events/${eventId}/students/${studentId}/logs`)
            setLogs(data)
        } catch {
            toast('기록 불러오기 실패', 'error')
        } finally {
            setLogsLoading(false)
        }
    }

    useEffect(() => {
        setOpenId(null)
        fetchRanking()
        const id = setInterval(() => fetchRanking(true), 60 * 1000)   // 자습 중인 학생 시간 갱신
        return () => clearInterval(id)
    }, [eventId])

    const refresh = () => {
        fetchRanking(true)
        if (openId) fetchLogs(openId)
    }

    const toggle = (studentId: number) => {
        if (openId === studentId) { setOpenId(null); return }
        setOpenId(studentId)
        setLogs([])
        fetchLogs(studentId)
    }

    // 학년 필터: 실제 참여한 학년만 버튼으로
    const grades = useMemo(() => {
        const set = new Set(rows.map((r) => gradeLabel(r.school_type, r.grade)).filter(Boolean))
        return ['전체', ...Array.from(set).sort((a, b) => gradeOrder(a) - gradeOrder(b))]
    }, [rows])

    const ranked = rows.filter((r) => grade === '전체' || gradeLabel(r.school_type, r.grade) === grade)
    const shown = ranked.filter((r) => !query.trim() || r.student_name.includes(query.trim()))
    const top = ranked.slice(0, 3)
    const max = ranked[0]?.total_minutes || 1
    const sum = ranked.reduce((a, r) => a + r.total_minutes, 0)

    // ── 기록 수정·삭제·종료 ──────────────────────
    const saveLogTime = async (log: StudyLog, body: { start_time: string; end_time?: string }) => {
        try {
            await api.patch(`/study-logs/${log.id}`, body)
            toast(`${log.student_name} 자습 시간 수정 완료`, 'success')
            setEditLog(null)
            refresh()
        } catch (e: any) {
            toast(e.response?.data?.error || '오류가 발생했습니다.', 'error')
        }
    }

    const endLog = async (log: StudyLog) => {
        try {
            const { data } = await api.post(`/study-logs/${log.id}/end`)
            toast(`${log.student_name} 자습 종료 (${minutesToHM(data.actual_minutes)})`, 'info')
            refresh()
        } catch (e: any) {
            toast(e.response?.data?.error || '오류가 발생했습니다.', 'error')
        }
    }

    const deleteLog = async (log: StudyLog) => {
        if (!confirm(`${log.student_name} ${formatTime(log.start_time)} 자습 기록을 삭제할까요?`)) return
        try {
            await api.delete(`/study-logs/${log.id}`)
            toast('삭제 완료', 'success')
            refresh()
        } catch {
            toast('삭제 실패', 'error')
        }
    }

    const logMinutes = (l: StudyLog) =>
        l.actual_minutes ?? Math.max(Math.floor((Date.now() - new Date(l.start_time.replace(' ', 'T')).getTime()) / 60000), 0)

    // 날짜별로 묶기 (최근 날짜 먼저)
    const byDay = useMemo(() => {
        const map = new Map<string, StudyLog[]>()
        logs.forEach((l) => {
            const d = day(l.start_time)
            map.set(d, [...(map.get(d) || []), l])
        })
        return Array.from(map.entries())
    }, [logs])

    // ── 화면 ────────────────────────────────────
    if (!events.length) {
        return (
            <div className="p-6 max-w-4xl mx-auto">
                <h2 className="text-xl font-bold text-gray-900 mb-6">자습왕</h2>
                <div className="card p-10 text-center text-gray-400">
                    <p className="text-3xl mb-2">🏆</p>
                    <p className="text-sm">아직 자습왕 이벤트가 없습니다.</p>
                    {isSuper && <p className="text-xs mt-1">관리자 설정 › 자습왕 이벤트에서 만들 수 있어요.</p>}
                </div>
            </div>
        )
    }

    const podium = [1, 0, 2].map((k) => {
        const r = top[k]
        if (!r) return <div key={k}/>
        const m = MEDAL[k]
        return (
            <div key={k} className="flex flex-col justify-end min-w-0">
                <div className="rounded-t-2xl border border-b-0 px-3 sm:px-5 pt-4 pb-5 flex flex-col"
                     style={{ height: PODIUM_HEIGHT[k], background: m.bg, borderColor: m.border }}>
                    <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-bold px-2 py-0.5 rounded-md text-white" style={{ background: m.border }}>
                {k + 1}위
              </span>
                        {r.is_live && (
                            <span className="flex items-center gap-1 text-[11px] text-green-700">
                    <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse"/>
                    <span className="hidden sm:inline">자습 중</span>
                  </span>
                        )}
                    </div>
                    <p className={`mt-3 font-bold leading-tight truncate ${k ? 'text-base' : 'text-lg'}`}>{r.student_name}</p>
                    <p className="text-[11px] text-gray-500 truncate">{r.school} {gradeLabel(r.school_type, r.grade)}</p>
                    <p className={`mt-auto font-extrabold tabular-nums leading-none whitespace-nowrap ${k ? 'text-lg sm:text-xl' : 'text-xl sm:text-[28px]'}`}
                       style={{ color: m.text }}>
                        {minutesToHM(r.total_minutes)}
                    </p>
                    <p className="text-[11px] text-gray-500 mt-1.5 tabular-nums truncate">
                        {k ? `1위와 ${minutesToHM(top[0].total_minutes - r.total_minutes)} 차이` : `${r.days}일 참여`}
                    </p>
                </div>
                <div className="h-2.5 rounded-b-md" style={{ background: m.bar }}/>
            </div>
        )
    })

    const COLS = 'grid-cols-[36px_minmax(0,1fr)_auto] sm:grid-cols-[44px_minmax(0,160px)_minmax(0,1fr)_84px_72px_16px]'

    return (
        <div className="p-4 md:p-6 max-w-4xl mx-auto">
            <div className="flex items-start justify-between gap-3 flex-wrap mb-5">
                <div>
                    <h2 className="text-xl font-bold text-gray-900">자습왕</h2>
                    {event && (
                        <p className="text-xs text-gray-400 mt-0.5 tabular-nums">
                            {formatDate(event.start_date)} ~ {formatDate(event.end_date)} · {dDay(event.end_date)}
                        </p>
                    )}
                </div>
                <select className="input w-auto text-sm" value={eventId ?? ''}
                        onChange={(e) => { setEventId(Number(e.target.value)); setGrade('전체') }}>
                    {events.map((e) => (
                        <option key={e.id} value={e.id}>{e.name}</option>
                    ))}
                </select>
            </div>

            <div className="flex items-center gap-2 flex-wrap mb-4">
                <div className="flex gap-1 bg-gray-100 p-1 rounded-lg flex-wrap">
                    {grades.map((g) => (
                        <button key={g} onClick={() => { setGrade(g); setOpenId(null) }}
                                className={`px-4 py-1.5 text-sm rounded-md transition-colors ${
                                    g === grade ? 'bg-white shadow-sm font-semibold text-gray-900' : 'text-gray-500 hover:text-gray-700'
                                }`}>
                            {g}
                        </button>
                    ))}
                </div>
                <p className="text-xs text-gray-500 ml-auto">
                    참여 {ranked.length}명 · 누적 합계 <b className="tabular-nums">{minutesToHM(sum)}</b>
                </p>
            </div>

            {/* 시상대 2 · 1 · 3 */}
            {loading && rows.length === 0 ? (
                <div className="card p-8 text-center text-gray-400 text-sm">불러오는 중...</div>
            ) : ranked.length === 0 ? (
                <div className="card p-10 text-center text-gray-400">
                    <p className="text-3xl mb-2">📖</p>
                    <p className="text-sm">아직 자습 기록이 없습니다.</p>
                </div>
            ) : (
                <div className="card px-3 sm:px-8 pt-6 pb-0 overflow-hidden">
                    <div className="grid grid-cols-3 gap-2 sm:gap-4 max-w-2xl mx-auto items-end">{podium}</div>
                </div>
            )}

            {ranked.length > 0 && (
                <>
                    <div className="flex items-center gap-2 mt-6 mb-2">
                        <h3 className="text-sm font-semibold text-gray-700">전체 순위</h3>
                        <input className="input w-36 text-sm ml-auto" placeholder="이름 검색"
                               value={query} onChange={(e) => setQuery(e.target.value)}/>
                    </div>

                    <div className="card overflow-hidden">
                        <div className={`hidden sm:grid ${COLS} gap-3 px-4 py-2.5 bg-gray-50 border-b border-gray-100 text-xs font-medium text-gray-500`}>
                            <span className="text-center">순위</span><span>학생</span><span/>
                            <span className="text-right">누적</span><span className="text-right">오늘</span><span/>
                        </div>
                        <div className="divide-y divide-gray-100">
                            {shown.length === 0 && (
                                <p className="p-8 text-center text-sm text-gray-400">해당 학생이 없습니다.</p>
                            )}
                            {shown.map((r) => {
                                const rank = ranked.indexOf(r) + 1
                                const m = MEDAL[rank - 1]
                                const open = openId === r.student_id
                                return (
                                    <div key={r.student_id} className={open ? 'bg-primary-light/30' : ''}>
                                        <button onClick={() => toggle(r.student_id)}
                                                className={`w-full grid ${COLS} gap-3 items-center px-4 py-3 text-left hover:bg-gray-50 transition-colors`}>
                            <span className={`text-center font-bold tabular-nums ${m ? '' : 'text-gray-400'}`}
                                  style={m ? { color: m.text } : undefined}>
                              {rank}
                            </span>
                                            <span className="min-w-0">
                              <span className="flex items-center gap-1.5">
                                <b className="text-sm text-gray-900 truncate">{r.student_name}</b>
                                  {r.is_live && <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse shrink-0"/>}
                              </span>
                              <span className="block text-[11px] text-gray-400 truncate">
                                {r.school} {gradeLabel(r.school_type, r.grade)} · {r.days}일 참여
                              </span>
                            </span>
                                            <span className="hidden sm:block h-1.5 bg-gray-100 rounded-full overflow-hidden">
                              <span className="block h-full rounded-full"
                                    style={{ width: `${(r.total_minutes / max) * 100}%`, background: m ? m.bar : '#A5B4FC' }}/>
                            </span>
                                            <span className="text-sm font-semibold tabular-nums text-right whitespace-nowrap">
                              {minutesToHM(r.total_minutes)}
                            </span>
                                            <span className={`hidden sm:block text-xs tabular-nums text-right whitespace-nowrap ${
                                                r.today_minutes ? 'text-green-700' : 'text-gray-300'
                                            }`}>
                              {r.today_minutes ? `+${minutesToHM(r.today_minutes)}` : '-'}
                            </span>
                                            <span className="hidden sm:block text-gray-400 text-right text-xs">{open ? '▴' : '▾'}</span>
                                        </button>

                                        {/* 날짜별 기록 */}
                                        {open && (
                                            <div className="px-4 sm:pl-[60px] pb-4">
                                                {logsLoading && logs.length === 0 ? (
                                                    <p className="text-xs text-gray-300 animate-pulse py-2">로딩...</p>
                                                ) : (
                                                    <div className="rounded-lg border border-gray-200 bg-white divide-y divide-gray-100">
                                                        {byDay.map(([d, list]) => (
                                                            <div key={d} className="px-3 py-2.5">
                                                                <div className="flex items-center gap-2">
                                                                    <span className="text-sm font-medium tabular-nums">{formatDate(d)}</span>
                                                                    {d === todayStr() && <span className="badge-blue text-[10px]">오늘</span>}
                                                                    <span className="ml-auto text-sm font-semibold tabular-nums">
                                                {minutesToHM(list.reduce((a, l) => a + logMinutes(l), 0))}
                                              </span>
                                                                </div>
                                                                {list.map((l) => (
                                                                    <div key={l.id} className="flex items-center gap-2 mt-1 flex-wrap">
                                                  <span className="text-xs text-gray-500 tabular-nums">
                                                    {formatTime(l.start_time)} ~ {l.end_time
                                                      ? formatTime(l.end_time)
                                                      : <span className="text-green-700">자습 중</span>}
                                                  </span>
                                                                        <span className="text-xs text-gray-400 tabular-nums">{minutesToHM(logMinutes(l))}</span>
                                                                        <span className="ml-auto flex items-center gap-1">
                                                    {!l.end_time && (
                                                        <button className="btn-danger btn-sm" onClick={() => endLog(l)}>자습 종료</button>
                                                    )}
                                                                            <button className="text-xs text-gray-500 hover:text-primary px-2 py-1"
                                                                                    onClick={() => setEditLog(l)}>
                                                      시간 수정
                                                    </button>
                                                                            {isSuper && l.end_time && (
                                                                                <button className="text-xs text-red-400 hover:text-red-600 px-2 py-1"
                                                                                        onClick={() => deleteLog(l)}>
                                                                                    삭제
                                                                                </button>
                                                                            )}
                                                  </span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )
                            })}
                        </div>
                    </div>
                </>
            )}

            {editLog && (
                <StudyLogTimeModal log={editLog} onClose={() => setEditLog(null)} onSave={saveLogTime}/>
            )}
        </div>
    )
}
