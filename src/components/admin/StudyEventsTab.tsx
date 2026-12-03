import { useEffect, useState } from 'react'
import api from '../../lib/api'
import { StudyEvent } from '../../types'
import { useToast } from '../common/Toast'
import Modal from '../common/Modal'
import { todayStr } from '../../lib/utils'

const day = (d: string) => d.slice(0, 10)

function status(e: StudyEvent) {
    const t = todayStr()
    if (t < day(e.start_date)) return { label: '예정', cls: 'badge-blue' }
    if (t > day(e.end_date)) return { label: '종료', cls: 'badge-gray' }
    return { label: '진행 중', cls: 'badge-green' }
}

function dayCount(start: string, end: string) {
    if (!start || !end || end < start) return null
    return Math.round((new Date(end).getTime() - new Date(start).getTime()) / 86400000) + 1
}

// 관리자 설정 › 자습왕 이벤트 탭
export default function StudyEventsTab() {
    const [events, setEvents] = useState<StudyEvent[]>([])
    const [modal, setModal] = useState<'new' | StudyEvent | null>(null)
    const [name, setName] = useState('')
    const [start, setStart] = useState('')
    const [end, setEnd] = useState('')
    const [note, setNote] = useState('')
    const toast = useToast()

    const fetchEvents = async () => {
        try {
            const { data } = await api.get<StudyEvent[]>('/study-events')
            setEvents(data)
        } catch { toast('불러오기 실패', 'error') }
    }
    useEffect(() => { fetchEvents() }, [])

    const openNew = () => { setModal('new'); setName(''); setStart(''); setEnd(''); setNote('') }
    const openEdit = (e: StudyEvent) => {
        setModal(e); setName(e.name); setStart(day(e.start_date)); setEnd(day(e.end_date)); setNote(e.note || '')
    }

    const save = async () => {
        if (!name.trim() || !start || !end) return toast('이름과 기간을 입력해주세요.', 'error')
        if (end < start) return toast('종료일은 시작일보다 같거나 늦어야 합니다.', 'error')
        const body = { name, start_date: start, end_date: end, note }
        try {
            if (modal === 'new') {
                await api.post('/study-events', body)
                toast('이벤트 등록 완료', 'success')
            } else {
                await api.patch(`/study-events/${(modal as StudyEvent).id}`, body)
                toast('수정 완료', 'success')
            }
            setModal(null)
            fetchEvents()
        } catch (e: any) {
            toast(e.response?.data?.error || '오류 발생', 'error')
        }
    }

    const remove = async (e: StudyEvent) => {
        if (!confirm(`'${e.name}' 이벤트를 삭제하시겠습니까?\n이 이벤트의 자습왕 자습 기록도 모두 삭제됩니다.`)) return
        try {
            await api.delete(`/study-events/${e.id}`)
            toast('삭제 완료', 'success')
            fetchEvents()
        } catch { toast('오류 발생', 'error') }
    }

    const days = dayCount(start, end)

    return (
        <div>
            <div className="flex items-center justify-between mb-4 gap-3">
                <p className="text-sm text-gray-500">이벤트 기간에만 대시보드 검색에서 자습 시작이 가능해요.</p>
                <button className="btn-primary shrink-0" onClick={openNew}>+ 이벤트 등록</button>
            </div>
            <div className="space-y-2">
                {events.length === 0 && (
                    <div className="card p-6 text-center text-sm text-gray-400">등록된 자습왕 이벤트가 없습니다.</div>
                )}
                {events.map((e) => {
                    const st = status(e)
                    return (
                        <div key={e.id} className="card px-4 py-3 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                    <span className="font-medium text-gray-900">{e.name}</span>
                                    <span className={st.cls}>{st.label}</span>
                                </div>
                                <p className="text-xs text-gray-400 mt-0.5">
                                    {day(e.start_date)} ~ {day(e.end_date)} · {e.student_count ?? 0}명 참여
                                    {e.note && ` · ${e.note}`}
                                </p>
                            </div>
                            <div className="flex gap-2 shrink-0">
                                <button className="btn-secondary btn-sm" onClick={() => openEdit(e)}>수정</button>
                                <button className="btn-danger btn-sm" onClick={() => remove(e)}>삭제</button>
                            </div>
                        </div>
                    )
                })}
            </div>

            {modal && (
                <Modal title={modal === 'new' ? '자습왕 이벤트 등록' : `${(modal as StudyEvent).name} 수정`}
                       onClose={() => setModal(null)} size="sm">
                    <div className="space-y-4">
                        <div>
                            <label className="label">이벤트 이름</label>
                            <input className="input" value={name} onChange={(e) => setName(e.target.value)}
                                   placeholder="예: 겨울방학 자습왕"/>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="label">시작일</label>
                                <input type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)}/>
                            </div>
                            <div>
                                <label className="label">종료일</label>
                                <input type="date" className="input" value={end} onChange={(e) => setEnd(e.target.value)}/>
                            </div>
                        </div>
                        {days && <p className="text-xs text-gray-500 -mt-2">총 {days}일 · 다른 이벤트와 기간이 겹치면 등록할 수 없어요.</p>}
                        <div>
                            <label className="label">메모 · 상품 (선택)</label>
                            <input className="input" value={note} onChange={(e) => setNote(e.target.value)}
                                   placeholder="예: 1등 문상 3만원"/>
                        </div>
                        <div className="flex gap-2 justify-end pt-1">
                            <button className="btn-secondary" onClick={() => setModal(null)}>취소</button>
                            <button className="btn-primary" onClick={save}>{modal === 'new' ? '등록' : '저장'}</button>
                        </div>
                    </div>
                </Modal>
            )}
        </div>
    )
}
