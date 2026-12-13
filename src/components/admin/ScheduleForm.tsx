import { useState, useEffect } from 'react'
import { format, addDays } from 'date-fns'
import { ko } from 'date-fns/locale'
import api from '../../lib/api'
import { Schedule, Student, Class } from '../../types'
import { minutesToHM, DOW_LABELS } from '../../lib/utils'
import { useToast } from '../common/Toast'
import { useAuth } from '../../hooks/useAuth'
import { useSettings, calcRequiredMinutes, closedDaysLabel } from '../../hooks/useSettings'

interface Props {
  studentId?: number
  schedule?: Schedule
  onSuccess: () => void
}

// 기본 마감일: 오늘 +6일. 그날이 휴무일이면 휴무일이 아닌 날까지 앞당김
function calcDefaultDeadline(closedDays: number[]): string {
  let d = addDays(new Date(), 6)
  for (let i = 0; i < 6 && closedDays.includes(d.getDay()); i++) d = addDays(d, -1)
  return format(d, 'yyyy-MM-dd')
}

function getSelectableDates(classDow: number | undefined, closedDays: number[]) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  let rangeEnd: Date
  if (classDow !== undefined) {
    let daysUntilNext = (classDow - today.getDay() + 7) % 7
    if (daysUntilNext === 0) daysUntilNext = 7
    const nextClass = addDays(today, daysUntilNext)
    rangeEnd = addDays(nextClass, -1)
  } else {
    rangeEnd = addDays(today, 6)
  }

  let rangeStart: Date
  if (classDow !== undefined) {
    let daysSinceLast = (today.getDay() - classDow + 7) % 7
    if (daysSinceLast === 0) daysSinceLast = 7
    const lastClass = addDays(today, -daysSinceLast)
    rangeStart = addDays(lastClass, 1)
  } else {
    rangeStart = addDays(today, 1)
  }

  const dates = []
  let cur = new Date(rangeStart)
  while (cur <= rangeEnd) {
    const dow = cur.getDay()
    if (!closedDays.includes(dow)) {
      dates.push({
        date: format(cur, 'yyyy-MM-dd'),
        dow,
        label: DOW_LABELS[dow],
        fullLabel: format(cur, 'M/d (eee)', { locale: ko }),
      })
    }
    cur = addDays(cur, 1)
  }
  return dates
}

export default function ScheduleForm({ studentId, schedule, onSuccess }: Props) {
  const [students, setStudents]         = useState<Student[]>([])
  const [classes,  setClasses]          = useState<Class[]>([])
  const [selStudentId, setSelStudentId] = useState(studentId || schedule?.student_id || 0)
  // 종류: 기본 선택 없음. 신규 등록은 재시험·자습 둘 다 골라 한 번에 등록 가능 (수정은 기존 종류 고정)
  const [types,    setTypes]            = useState<('study' | 'retest')[]>(schedule ? [schedule.type] : [])
  const hasStudy = types.includes('study')
  const toggleType = (t: 'study' | 'retest') =>
      setTypes((prev) => prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t])
  const [date,     setDate]             = useState(schedule?.scheduled_date?.slice(0, 10) || '')
  const [timeH,    setTimeH]            = useState((schedule as any)?.scheduled_time?.slice(0, 2) || '')
  const [timeM,    setTimeM]            = useState((schedule as any)?.scheduled_time?.slice(3, 5) || '00')
  const [fHomework, setFHomework]       = useState(!!schedule?.f_homework)
  const [fRetest,   setFRetest]         = useState(!!schedule?.f_retest)
  const [isLate,    setIsLate]          = useState(!!schedule?.is_late)
  const { settings, loaded: settingsLoaded } = useSettings()
  const closedDays = settings.closed_days
  const [note,     setNote]             = useState(schedule?.note || '')
  const [loading,  setLoading]          = useState(false)
  const [autoDeadline, setAutoDeadline] = useState<string>(
      schedule?.deadline_date?.slice(0, 10) || calcDefaultDeadline(closedDays)
  )
  const [status, setStatus] = useState<
      'pending' | 'in_progress' | 'completed' | 'expired'
  >(schedule?.status || 'pending')
  const [studentClassDow, setStudentClassDow] = useState<number | undefined>(undefined)
  const toast = useToast()
  const { isSuper } = useAuth()


  const fCount = (fHomework ? 1 : 0) + (fRetest ? 1 : 0)
  // 수정 중 사유를 안 바꿨으면 등록 당시 시간을 그대로 보여줌 (설정이 바뀌어도 기존 일정은 유지)
  const reasonsChanged = !schedule
      || fHomework !== !!schedule.f_homework
      || fRetest   !== !!schedule.f_retest
      || isLate    !== !!schedule.is_late
  const requiredMinutes = hasStudy
      ? reasonsChanged
          ? calcRequiredMinutes({ fHomework, fRetest, isLate }, settings)
          : schedule?.required_minutes ?? null
      : null
  const reasonSummary = [
    fCount > 0 && `F ${fCount}개`,
    isLate && '지각',
  ].filter(Boolean).join(' + ')
  const time = timeH ? `${timeH}:${timeM}` : ''

  // 초기 데이터 로드
  useEffect(() => {
    if (!studentId && !schedule) {
      api.get('/students').then(({ data }) => setStudents(data))
    }
    api.get('/classes').then(({ data }) => setClasses(data))
  }, [])

  // 반 요일 resolve (async) - classes/students 로드 후 실행
  useEffect(() => {
    if (!classes.length) return
    const sid = Number(selStudentId || studentId || schedule?.student_id)
    if (!sid) return

    const resolve = async () => {
      let classNames: string | undefined

      if (schedule) {
        // 수정 모드: 전체 학생 목록에서 찾기
        try {
          const { data } = await api.get('/students')
          const found = data.find((s: Student) => s.id === schedule.student_id)
          classNames = found?.class_names
        } catch { return }
      } else {
        // 신규: 로드된 students 배열에서 찾기
        const student = students.find(s => s.id === sid)
        classNames = student?.class_names
      }

      if (!classNames) return
      const names = classNames.split(', ').map((n: string) => n.trim())
      const cls = classes.find(c => names.includes(c.name))
      const dow = cls?.day_of_week

      setStudentClassDow(dow)
    }

    resolve()
  }, [selStudentId, classes, students]) // ← useEffect 하나로 통합

  // 휴무일 설정을 불러오면 신규 일정의 기본 마감일을 다시 계산
  useEffect(() => {
    if (!schedule && settingsLoaded) setAutoDeadline(calcDefaultDeadline(closedDays))
  }, [settingsLoaded, closedDays.join(',')])

  // 고른 날짜가 휴무일이 되면 선택 해제 (신규 등록만)
  useEffect(() => {
    if (!schedule && date && closedDays.includes(new Date(date + 'T00:00:00').getDay())) setDate('')
  }, [closedDays.join(',')])


  const todayStr = format(new Date(), 'yyyy-MM-dd')

  const shouldLockDate =
      schedule &&
      ['completed', 'expired'].includes(status) &&
      autoDeadline < todayStr

  const selectableDates = shouldLockDate
      ? []
      : getSelectableDates(studentClassDow, closedDays)

  const submit = async () => {
    if (!selStudentId) return toast('학생을 선택해주세요.', 'error')
    if (!types.length) return toast('종류(재시험/자습)를 선택해주세요.', 'error')
    if (!date) return toast('날짜를 선택해주세요.', 'error')
    if (!timeH) return toast('시간을 입력해주세요.', 'error')
    if (hasStudy && fCount === 0 && !isLate)
      return toast('숙제X·시험X·지각 중 하나 이상 선택해주세요.', 'error')
    setLoading(true)
    try {
      const payload: any = {
        scheduled_date: date,
        scheduled_time: time,
        f_homework: fHomework,
        f_retest:   fRetest,
        is_late:    isLate,
        deadline_date: autoDeadline,
        note: note || null,
        status,
      }
      if (schedule) {
        await api.patch(`/schedules/${schedule.id}`, payload)
        toast('수정 완료', 'success')
      } else {
        const done: string[] = []
        for (const t of (['retest', 'study'] as const).filter((x) => types.includes(x))) {
          try {
            await api.post('/schedules', { ...payload, student_id: selStudentId, type: t })
            done.push(t === 'retest' ? '재시험' : '자습')
          } catch (e: any) {
            // 하나만 등록된 경우 알려주고 중단
            if (done.length) {
              toast(`${done.join('·')}은 등록됐지만 ${t === 'retest' ? '재시험' : '자습'} 등록 실패: ${e.response?.data?.error || '오류'}`, 'error')
              onSuccess()
              return
            }
            throw e
          }
        }
        toast(`${done.join('·')} 일정 등록 완료`, 'success')
      }
      onSuccess()
    } catch (e: any) {
      toast(e.response?.data?.error || '오류가 발생했습니다.', 'error')
    } finally {
      setLoading(false)
    }
  }

  return (
      <div className="space-y-4">
        {!studentId && !schedule && (
            <div>
              <label className="label">학생</label>
              <select className="input" value={selStudentId}
                      onChange={(e) => setSelStudentId(Number(e.target.value))}>
                <option value={0}>학생 선택</option>
                {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.school} {s.grade}학년)
                    </option>
                ))}
              </select>
            </div>
        )}

        {!schedule && (
            <div>
              <label className="label">종류 <span className="text-gray-400 font-normal">(둘 다 선택 가능)</span></label>
              <div className="flex gap-2">
                {(['retest', 'study'] as const).map((t) => (
                    <button key={t} type="button" onClick={() => toggleType(t)}
                            aria-pressed={types.includes(t)}
                            className={`flex-1 py-2 rounded-lg text-sm border-2 transition-colors ${
                                types.includes(t)
                                    ? t === 'retest'
                                        ? 'bg-red-600 border-red-600 text-white font-semibold shadow-sm'
                                        : 'bg-amber-500 border-amber-500 text-white font-semibold shadow-sm'
                                    : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'
                            }`}>
                      {types.includes(t) && '✓ '}{t === 'retest' ? '재시험' : '자습'}
                    </button>
                ))}
              </div>
            </div>
        )}

        {hasStudy && (
            <div>
              <label className="label">자습 사유 선택</label>
              <div className="flex gap-2">
                {[
                  { key: 'homework', label: '숙제 X', state: fHomework, set: setFHomework, on: 'bg-red-600 border-red-600' },
                  { key: 'retest',   label: '시험 X', state: fRetest,   set: setFRetest,   on: 'bg-red-600 border-red-600' },
                  { key: 'late',     label: '지각',   state: isLate,    set: setIsLate,    on: 'bg-orange-500 border-orange-500' },
                ].map(({ key, label, state, set, on }) => (
                    <button key={key} type="button" onClick={() => set(!state)}
                            aria-pressed={state}
                            className={`flex-1 py-2.5 rounded-lg text-sm border-2 transition-colors font-medium ${
                                state
                                    ? `${on} text-white font-semibold shadow-sm`
                                    : 'bg-white border-gray-200 text-gray-400 hover:bg-gray-50'
                            }`}>
                      {state && '✓ '}{label}
                    </button>
                ))}
              </div>
              <p className="text-xs text-gray-400 mt-1">
                F 1개 {minutesToHM(settings.study_minutes_f1)} · F 2개 {minutesToHM(settings.study_minutes_f2)} · 지각 {minutesToHM(settings.study_minutes_late)} (지각은 F와 별도로 더해짐)
              </p>
              <div className={`mt-2 px-4 py-3 rounded-lg text-sm font-medium text-center ${
                  requiredMinutes
                      ? 'bg-amber-50 border border-amber-200 text-amber-800'
                      : 'bg-gray-50 border border-gray-200 text-gray-400'
              }`}>
                {requiredMinutes
                    ? `자습 시간: ${minutesToHM(requiredMinutes)} (${reasonSummary})`
                    : '사유를 선택하면 자습 시간이 자동 계산됩니다'}
              </div>
            </div>
        )}

        <div>
          <label className="label">방문 예정 날짜</label>
          {(shouldLockDate || (schedule && !selectableDates.some(d => d.date === date))) && date && (
              <div className="mb-2 px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-500">
                현재: {format(new Date(date + 'T00:00:00'), 'yyyy년 M월 d일 (eee)', { locale: ko })}
              </div>
          )}
          {shouldLockDate ? (
              <div className="text-xs text-gray-400 py-2">
                완료/만료된 일정은 날짜를 변경할 수 없습니다.
              </div>
          ) : selectableDates.length === 0 ? (
              <div className="text-xs text-gray-400 py-2">날짜를 계산 중...</div>
          ) : (
              <div className="flex gap-1.5 flex-wrap">
                {selectableDates.map(({ date: d, dow, label, fullLabel }) => (
                    <button key={d} type="button"
                            onClick={() => setDate(d)}
                            title={fullLabel}
                            aria-pressed={date === d}
                            className={`flex-1 min-w-[52px] py-2 rounded-lg text-sm border-2 transition-colors ${
                                date === d
                                    ? 'bg-primary border-primary text-white font-semibold shadow-sm'
                                    : dow === 0
                                        ? 'border-red-200 text-red-400 hover:bg-red-50'
                                        : dow === 6
                                            ? 'border-blue-200 text-blue-400 hover:bg-blue-50'
                                            : 'border-gray-200 text-gray-500 hover:bg-gray-50'
                            }`}>
                      <div className="text-xs font-medium">{label}</div>
                      <div className={`text-[10px] mt-0.5 ${date === d ? 'text-indigo-100' : 'text-gray-400'}`}>
                        {d.slice(5).replace('-', '/')}
                      </div>
                    </button>
                ))}
              </div>
          )}
          <p className="text-xs text-gray-400 mt-1">
            휴무일: {closedDaysLabel(closedDays)}
          </p>
          {date && (
              <p className="text-xs text-gray-500 mt-1.5">
                선택: {format(new Date(date + 'T00:00:00'), 'yyyy년 M월 d일 (eee)', { locale: ko })}
              </p>
          )}
        </div>

        <div>
          <label className="label">방문 예정 시간</label>
          <div className="flex gap-2 items-center">
            <select className="input w-auto" value={timeH}
                    onChange={(e) => setTimeH(e.target.value)}>
              <option value="">시</option>
              {Array.from({ length: 13 }, (_, i) => String(i + 9).padStart(2, '0')).map((h) => (
                  <option key={h} value={h}>{h}시</option>
              ))}
            </select>
            <select className="input w-auto" value={timeM}
                    onChange={(e) => setTimeM(e.target.value)}
                    disabled={!timeH}>
              <option value="00">00분</option>
              <option value="30">30분</option>
            </select>
            {time && <span className="text-sm text-gray-600 font-medium">{time}</span>}
          </div>
        </div>

        <div>
          <label className="label">완료 기한</label>
          <input type="date" className="input" value={autoDeadline}
                 onChange={(e) => setAutoDeadline(e.target.value)} />
          <p className="text-xs text-blue-500 mt-1">
            기본값: 오늘 기준 +6일 (그날이 휴무일이면 그 전날)
          </p>
        </div>

        <div>
          <label className="label">메모 (선택)</label>
          <input type="text" className="input" value={note}
                 placeholder="예: 3단원 시험"
                 onChange={(e) => setNote(e.target.value)} />
        </div>

        {schedule &&
            (
                schedule.type === 'retest' ||
                (schedule.type === 'study' && isSuper)
            ) && (
                <div className="mt-4 pt-4 border-t border-gray-100">
                  <label className="label">상태 변경</label>
                  <div className="flex gap-2">
                    {(['pending', 'in_progress', 'completed', 'expired'] as const).map((s) => (
                        <button
                            key={s}
                            type="button"
                            onClick={() => setStatus(s)}
                            aria-pressed={status === s}
                            className={`flex-1 py-1.5 rounded-lg text-xs border-2 transition-colors ${
                                status === s
                                    ? 'bg-primary border-primary text-white font-semibold shadow-sm'
                                    : 'border-gray-200 text-gray-500 hover:bg-gray-50'
                            }`}
                        >
                          {{
                            pending: '미시작',
                            in_progress: '진행중',
                            completed: '완료',
                            expired: '만료',
                          }[s]}
                        </button>
                    ))}
                  </div>
                </div>
            )}

        <button className="btn-primary w-full" onClick={submit} disabled={loading}>
          {loading ? '처리 중...' : schedule ? '수정' : '등록'}
        </button>
      </div>
  )
}
