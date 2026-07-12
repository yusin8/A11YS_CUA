# 보고서 스키마 (ReportRecord)

`write_report`가 반환하는 violations 항목의 구조 — expert 에이전트와 동일 계약
(보고서 UI 패널 공용).

| 필드 | 타입 | 내용 |
|---|---|---|
| page_name | string | 진단 페이지 제목 |
| url | string | 진단 URL |
| guideline | string | 검사 항목 (예: `검사2-① 키보드로 조작할 수 있는 요소는 …`) |
| error_type | string | 오류 유형 (예: 키보드 접근 불가, 포커스 표시기 없음) |
| priority | "상"\|"중"\|"하" | 실패=상, 권고=중 |
| fix_required | "수정 필수"\|"수정 권장" | 실패=필수, 권고=권장 |
| problem_and_solution | string[] | [실측 관찰+근거, 문제 설명, 수정 방법] |
| problematic_code | string\|null | 문제 요소의 실제 HTML |
| improved_code | string\|null | 요소별 개선 코드 (LLM 생성, 템플릿 폴백) |
| screenshot_path | string\|null | (현재 미사용) |

응답 형식: `JSON.stringify({ ok, count, violations, summary })`
— `summary`는 `{pass, fail, advisory, na}` 집계.
