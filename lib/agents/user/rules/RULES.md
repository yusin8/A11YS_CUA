# 키보드 접근성 규칙 — 콘텐츠 주도 구조 가이드

협업사(SNC Lab) 규칙이 개정될 때 **코드 수정 없이 JSON 파일 편집만으로** 반영하기 위한 문서입니다.
비개발자도 이 문서를 따라 규칙 세부값을 안전하게 업데이트할 수 있습니다.

---

## 1. 개요 — 무엇이 콘텐츠이고 무엇이 코드인가

- **콘텐츠 (JSON — 자유롭게 편집)**: "무엇을 검사하나" — 규칙 문구, 대상 목록, 임계값, 라벨.
- **알고리즘 (TypeScript — 개발 필요)**: "어떻게 판정하나" — Tab 순회, 명도 대비 계산, 활성화 감지.

규칙 세부값(대비 기준, 대상 종류, 규칙 설명 등)은 아래 JSON을 고치면 되고, **서버 재시작이 필요 없습니다**(핫리로드).
새 판정 로직(검사3/5 알고리즘)이 필요하면 코드 작업이 필요합니다(6장).

---

## 2. 파일 레이아웃

```
lib/agents/user/rules/
  data/
    keyboard-rules.json    # 규칙 1~5 카탈로그(에이전트가 읽는 문구) + 버전
    check2-params.json      # 검사2 대상: 네이티브 대화형 종류 목록
    check4-params.json      # 검사4 판정 임계값(대비·확대·회전·클리핑·면적)
    method-labels.json      # 포커스 표시기 구분 방식 a~h 라벨
  keyboard_rules.ts         # 로더(zod 검증 + mtime 핫리로드) — 편집 금지 대상 아님, 스키마 정의처
  RULES.md                  # (이 문서)
```

---

## 3. 규칙 카탈로그 수정 (`keyboard-rules.json`)

에이전트가 진단 전 읽는 규칙 설명입니다. 각 규칙 항목의 필드:

| 필드 | 의미 | 필수 |
|---|---|---|
| `id` | 검사 식별자 ("검사1"~"검사5") | ✅ |
| `title` | 규칙 제목 | ✅ |
| `reference` | 출처(협업사 규칙 · KWCAG) | ✅ |
| `target` | 검사 대상 요소 설명 | ✅ |
| `criterion` | 판정 기준 설명 | ✅ |
| `note` | 진행 상태·주의(작성 중 등) | 선택 |

- 검사1 규칙이 완성되면 → 해당 항목의 `title`/`target`/`criterion`/`note`를 갱신.
- 상단 `meta.version`을 반드시 올린다(4장 버전 규약). 이 값이 모든 진단 보고서에 스탬프된다.

---

## 4. 검사 파라미터 수정 (`check2-params.json`, `check4-params.json`)

### check2-params.json — 검사2 대상 종류
```json
{ "nativeInteractiveKinds": ["a-href", "button", "input", ...] }
```
- 스펙에 새 네이티브 대화형 종류가 추가되면 배열에 추가.
- ⚠️ **이중 관리 주의**: 이 목록은 `crawler/dom_analyzer.ts`의 `nativeKindOf`가 반환하는 값과 일치해야 한다.
  한쪽만 고치면 대상 선별과 판정이 어긋난다. `npm run rules:check`가 불일치를 경고한다(6장).

### check4-params.json — 검사4 임계값 (모두 양수)
| 키 | 의미 | 기본 |
|---|---|---|
| `contrastMin` | 표시기-배경 명도 대비 최소 (방식 a/b/c/d/e 공통) | 3 |
| `scaleChangeMin` | 확대/축소 변화율 최소 (%) | 2.6 |
| `rotationChangeMin` | 회전 각도 변화 최소 (°) | 2 |
| `clipSidesMin` | 클리핑되지 않아야 할 표시기 변 수 | 3 |
| `effectiveThicknessMin` | 표시기 유효 두께 최소 (px) | 2 |
| `uaMinThickness` | UA 기본 표시기 렌더 두께 보정 (px) | 2 |

- 예: 대비 기준 강화 → `contrastMin`을 `3`에서 `4`로. 저장하면 다음 진단부터 적용.

### 버전 규약
- `keyboard-rules.json`의 `meta.version` = **`날짜.차수`** (예: `2026-07-15.1`, 같은 날 2번째 개정이면 `.2`).
- 업데이트 시 반드시 갱신 — 보고서에 찍혀 "어떤 규칙 버전으로 판정됐는지" 추적 가능.

---

## 5. 새 규칙 범주 추가 (스크린리더 규칙 등)

향후 스크린리더/시나리오 규칙이 별도 파일로 오면:
1. `data/screenreader-rules.json` 등 신규 데이터 파일 생성(같은 스키마 패턴).
2. `keyboard_rules.ts`에 로더 함수 추가(`getScreenReaderRules()` 등, 기존 `loadJsonCached` + zod 스키마 재사용).
3. 해당 검사의 판정 알고리즘은 코드로 구현(6장).

---

## 6. 코드 수정이 필요한 경우 (JSON으로 안 되는 것)

- **판정 알고리즘 신규/변경**: 검사3(접근 순서)·검사5(맥락 변경)의 자동 판정 로직은 코드 작업 필요
  (`judges/`에 새 파일 + `tools.ts`에 도구 배선). JSON은 문구·파라미터만 담당.
- **검사2 대상 선별/제외 로직**: `crawler/dom_analyzer.ts`의 `nativeKindOf`(종류 분류)·`exclusionOf`(제외 규칙)는
  브라우저에서 실행되는 문자열 코드라 JSON 주입 불가 → 직접 수정.
  ⚠️ 여기의 종류 목록은 `check2-params.json`과 **이중 관리** — 한쪽 수정 시 반드시 다른 쪽도 동기화.

---

## 7. 검증 체크리스트

규칙 데이터를 고친 뒤(특히 개발 변경을 동반한 경우):
```bash
npm run rules:check   # 4개 JSON zod 검증 + 버전 출력 + 이중관리 동기화 경고 (배포 전 필수)
npm run smoke         # 기대 판정 14케이스 회귀 검증 (판정 로직을 건드렸다면)
npx tsc --noEmit      # 타입
npm run build         # 빌드
```
- `rules:check` 실패 시 어떤 파일·어떤 필드가 잘못됐는지 표시된다(예: `contrastMin: expected number to be >0`).

---

## 8. 운영 업데이트 절차 (주기 업데이트 워크플로)

서버가 떠 있는 운영 환경에서 규칙을 주기적으로 갱신하는 표준 절차:

1. **편집** — `data/*.json` 세부값 수정 + `keyboard-rules.json`의 `meta.version` 올림.
2. **검증** — `npm run rules:check` 통과 확인(실패하면 저장 전이므로 안전, 원인 수정).
3. **저장** — 파일 저장이 곧 반영. **서버 재시작 불필요**(mtime 핫리로드 → 다음 진단부터 적용).
4. **확인** — 새 진단 보고서의 `ruleVersion`이 올린 버전과 같은지 확인.
5. **롤백** — 문제가 있으면 `git revert`(또는 편집 되돌림) 후 저장. 즉시 원복.

⚠️ **진단 진행 중 수정 금지**: 한 진단이 도는 도중 규칙을 바꾸면 신·구 기준이 혼재할 수 있다.
이 경우 보고서에 `versionWarning`(시작 vX → 종료 vY)이 자동으로 남아 감지되며, 재진단을 권장한다.

⚠️ **배포 형태 제약**: 규칙 JSON은 런타임에 프로젝트 루트(`process.cwd()`) 기준으로 읽는다.
현재는 self-host(`next start`) 전제. 서버리스/standalone으로 전환 시 `next.config.ts`의
`outputFileTracingIncludes`(설정됨) 또는 빌드 타임 번들 방식 검토 필요.
