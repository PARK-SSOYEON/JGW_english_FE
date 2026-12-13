import { useState, useEffect, useMemo } from 'react'
import api from '../lib/api'
import { Student } from '../types'
import { useToast } from '../components/common/Toast'
import { useAuth } from '../hooks/useAuth'
import { useSeason } from '../hooks/useSeason'
import Modal from '../components/common/Modal'
import StudentForm from '../components/admin/StudentForm'

type SchoolType = 'middle' | 'high'

interface GradeKey {
    type: SchoolType
    grade: number
}

const SCHOOL_LEVELS: { type: SchoolType; label: string }[] = [
    { type: 'middle', label: '중학교' },
    { type: 'high',   label: '고등학교' },
]
const GRADES = [1, 2, 3]

const levelLabel = (type: SchoolType) => (type === 'middle' ? '중학교' : '고등학교')
const schoolName = (s: Student) => (s.school || '').trim() || '학교 미입력'

export default function ManagePage() {
    const [students,      setStudents]      = useState<Student[]>([])
    const [loading,       setLoading]       = useState(false)
    const [selGrade,      setSelGrade]      = useState<GradeKey | null>(null)
    const [selSchool,     setSelSchool]     = useState<string | null>(null)
    const [studentModal,  setStudentModal]  = useState<Student | 'new' | null>(null)
    const toast = useToast()
    const { isSuper } = useAuth()
    const { season } = useSeason()

    const fetchStudents = async () => {
        if (!season) return
        setLoading(true)
        try {
            const { data } = await api.get('/students', {
                params: { season_id: season.id }  // 반 이름은 현재 시즌 기준
            })
            setStudents(data)
        } catch {
            toast('불러오기 실패', 'error')
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => { fetchStudents() }, [season?.id])

    // 1단계: 학교급·학년별 학생
    const byGrade = (type: SchoolType, grade: number) =>
        students.filter((s) => s.school_type === type && Number(s.grade) === grade)

    // 학교급/학년이 비어 있거나 범위를 벗어난 학생 (있을 때만 안내)
    const unclassified = students.filter(
        (s) => !(s.school_type === 'middle' || s.school_type === 'high') || !GRADES.includes(Number(s.grade))
    )

    const gradeStudents = selGrade ? byGrade(selGrade.type, selGrade.grade) : []

    // 2단계: 선택한 학년에 재원생이 있는 학교만
    const schools = useMemo(() => {
        const counts = new Map<string, number>()
        gradeStudents.forEach((s) => counts.set(schoolName(s), (counts.get(schoolName(s)) ?? 0) + 1))
        return [...counts.entries()]
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
    }, [students, selGrade])

    // 수정으로 학교가 바뀌어 목록에서 사라지면 선택 해제
    useEffect(() => {
        if (selSchool && !schools.some((sc) => sc.name === selSchool)) setSelSchool(null)
    }, [schools, selSchool])

    // 3단계: 그 학년·그 학교 학생
    const schoolStudents = selSchool
        ? gradeStudents
            .filter((s) => schoolName(s) === selSchool)
            .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
        : []

    const selectGrade = (type: SchoolType, grade: number) => {
        setSelGrade({ type, grade })
        setSelSchool(null)
    }

    const isSelGrade = (type: SchoolType, grade: number) =>
        selGrade?.type === type && selGrade?.grade === grade

    return (
        <div className="p-6">
            <div className="flex items-center justify-between mb-6">
                <div>
                    <h2 className="text-xl font-bold text-gray-900">학생 관리</h2>
                    <p className="text-sm text-gray-500 mt-0.5">
                        전체 재원생 <span className="font-semibold text-gray-900">{students.length}명</span>
                    </p>
                </div>
                <button className="btn-primary" onClick={() => setStudentModal('new')}>+ 학생 등록</button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">

                {/* 1단계: 학년 */}
                <div className="lg:col-span-1">
                    <div className="card p-4">
                        <h3 className="text-sm font-semibold text-gray-700 mb-3">학년</h3>
                        <div className="space-y-4">
                            {SCHOOL_LEVELS.map(({ type, label }) => (
                                <div key={type}>
                                    <p className="text-xs font-semibold text-gray-400 uppercase mb-1.5">{label}</p>
                                    <div className="space-y-1">
                                        {GRADES.map((g) => {
                                            const count = byGrade(type, g).length
                                            return (
                                                <button key={g} onClick={() => selectGrade(type, g)}
                                                        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm transition-colors ${
                                                            isSelGrade(type, g)
                                                                ? 'bg-primary-light text-primary font-medium'
                                                                : count === 0
                                                                    ? 'text-gray-300 hover:bg-gray-50'
                                                                    : 'hover:bg-gray-50 text-gray-700'
                                                        }`}>
                                                    <span className="font-medium">{g}학년</span>
                                                    <span className="text-xs text-gray-400">{count}명</span>
                                                </button>
                                            )
                                        })}
                                    </div>
                                </div>
                            ))}
                        </div>
                        {unclassified.length > 0 && (
                            <p className="text-xs text-amber-600 mt-4">
                                학교급·학년 정보가 없는 학생 {unclassified.length}명
                                ({unclassified.map((s) => s.name).join(', ')})
                            </p>
                        )}
                    </div>
                </div>

                {/* 2단계: 학교 */}
                <div className="lg:col-span-1">
                    {!selGrade ? (
                        <div className="card p-12 text-center text-gray-400">
                            <p className="text-4xl mb-3">🎓</p>
                            <p className="text-sm">왼쪽에서 학년을 선택하세요</p>
                        </div>
                    ) : (
                        <div className="card p-4">
                            <h3 className="text-sm font-semibold text-gray-700 mb-3">
                                {levelLabel(selGrade.type)} {selGrade.grade}학년 · 학교
                            </h3>
                            {loading ? (
                                <div className="py-8 text-center text-gray-400 text-sm">불러오는 중...</div>
                            ) : schools.length === 0 ? (
                                <div className="py-8 text-center text-gray-400 text-sm">재원생이 없습니다.</div>
                            ) : (
                                <div className="space-y-1">
                                    {schools.map((sc) => (
                                        <button key={sc.name} onClick={() => setSelSchool(sc.name)}
                                                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm transition-colors ${
                                                    selSchool === sc.name
                                                        ? 'bg-primary-light text-primary font-medium'
                                                        : 'hover:bg-gray-50 text-gray-700'
                                                }`}>
                                            <span className="font-medium">{sc.name}</span>
                                            <span className="text-xs text-gray-400">{sc.count}명</span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* 3단계: 학생 */}
                <div className="lg:col-span-2">
                    {!selGrade || !selSchool ? (
                        <div className="card p-12 text-center text-gray-400">
                            <p className="text-4xl mb-3">🏫</p>
                            <p className="text-sm">
                                {!selGrade ? '학년 → 학교 순서로 선택하세요' : '가운데에서 학교를 선택하세요'}
                            </p>
                        </div>
                    ) : (
                        <div className="card p-5">
                            <div className="mb-4">
                                <h3 className="font-semibold text-gray-900">{selSchool}</h3>
                                <p className="text-xs text-gray-500">
                                    {levelLabel(selGrade.type)} {selGrade.grade}학년 · {schoolStudents.length}명
                                </p>
                            </div>

                            {schoolStudents.length === 0 ? (
                                <div className="py-8 text-center text-gray-400 text-sm">학생이 없습니다.</div>
                            ) : (
                                <div className="divide-y divide-gray-100">
                                    {schoolStudents.map((s) => (
                                        <div key={s.id}
                                             className="flex items-center justify-between py-2.5 px-2 rounded-lg hover:bg-gray-50">
                                            <div>
                                                <span className="font-medium text-gray-900 text-sm">{s.name}</span>
                                                {(s.warn_count ?? 0) > 0 && (
                                                    <span className={`ml-2 ${s.warn_count >= 2 ? 'badge-red' : 'badge-amber'}`}>
                                                        경고 {s.warn_count}회
                                                    </span>
                                                )}
                                                <p className="text-xs text-gray-400 mt-0.5">{s.class_names || '미배정'}</p>
                                            </div>
                                            <div className="flex gap-2">
                                                <button className="btn-secondary btn-sm" onClick={() => setStudentModal(s)}>수정</button>
                                                {isSuper && (
                                                    <button className="btn-danger btn-sm" onClick={async () => {
                                                        if (!confirm(`${s.name} 학생을 퇴원 처리하시겠습니까?`)) return
                                                        try {
                                                            await api.delete(`/students/${s.id}`)
                                                            toast('퇴원 처리 완료', 'success')
                                                            fetchStudents()
                                                        } catch {
                                                            toast('퇴원 처리 실패', 'error')
                                                        }
                                                    }}>퇴원</button>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {studentModal && (
                <Modal
                    title={studentModal === 'new' ? '학생 등록' : `${(studentModal as Student).name} 수정`}
                    onClose={() => setStudentModal(null)}
                >
                    <StudentForm
                        student={studentModal === 'new' ? undefined : studentModal as Student}
                        onSuccess={() => { setStudentModal(null); fetchStudents() }}
                    />
                </Modal>
            )}
        </div>
    )
}
