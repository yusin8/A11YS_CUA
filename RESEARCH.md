# a11y-research — CHI 논문화 연구 포크

이 폴더는 **CHI 논문을 위한 연구·실험 전용** 작업 공간입니다.
SNC Lab 협업 프로덕션(`../A11y-Agents`)과 **분리**되어, 여기서는 새 기능·실험을 자유롭게 추가합니다.

---

## 포크 정보

- **기준(baseline)**: `A11y-Agents` @ `de2b9b6` (feature/user-agent, 2026-07-12)
  - 콘텐츠 주도 규칙 구조 + 핫리로드 + 비용/시간 측정 + 주석 스크린샷까지 반영된 시점
- **git 이력**: 이 포크에서 새로 시작(fresh) — SNC 리포와 커밋 이력 분리
- **역할 분담**:
  - `A11y-Agents` = SNC Lab 협업 실제 프로젝트 (규칙 구현·납품)
  - `a11y-research` (여기) = CHI 연구 (flow-aware 진단, 실험, 새 기능 프로토타입)

## 프로덕션과 동기화 정책

- 프로덕션(A11y-Agents)의 규칙/판정 개선은 필요 시 이 포크로 **선택적 cherry-pick**.
- 이 포크의 연구 기능은 검증 후 유용하면 프로덕션에 역이식.
- 두 폴더는 독립 실행(각자 node_modules·포트). 동시 구동 시 포트 충돌 주의(기본 3000).

---

## 연구 방향 (docs/서론_근거기반_선행연구조사.md 기반)

직접 경쟁: **Flow-A11y**(arXiv 2607.03100, 프리프린트) · **TaskAudit**(CHI 2026, 모바일).
우리 차별 축(선행연구 조사로 확인된 빈칸):

1. **화면 횡단 과업 흐름(flow/state-transition)** — 페이지 단위가 못 보는 전환 barrier
   (포커스 유실·미공지·state-gated 트랩·AJAX 방향상실). WCAG Conformance Req 3(Complete Processes) 앵커.
2. **결정론적 oracle** — Flow-A11y/TaskAudit의 LLM 판정(비결정·고비용) 대비 재현성·저비용.
   근거: 우리 비용 측정 기능(koref ≈ ₩95 vs Flow-A11y ≈ €0.5/시나리오).
3. **복구 비용(recovery-cost) 심각도** — barrier가 부과하는 Tab 횟수/시간을 실측(인간 근거: Griffith 2022).
4. **실제 스크린리더 경험 시뮬** — Flow-A11y "no AT integration" 자인 지점.

## 실험 로드맵 (초안 — 여기서 프로토타입)

- [ ] 전환 barrier 4종의 결정론 oracle 정의·구현 (before→after diff: activeElement·aria-live·DOM/URL·SR transcript)
- [ ] 연속 브라우저 세션에서 다단계 과업 흐름 수행(단계 사이 상태 이월, 리셋 금지)
- [ ] 복구 비용 지표(tabStops 로그 재사용) → 심각도
- [ ] 결정론 vs LLM-judge 3자 비교(정확도·재현성·비용) — 비용 측정 기능 재사용
- [ ] 순서 발산 지수(Tab 순서 vs SR 낭독 순서, Kendall τ)

---

## 실행

```bash
npm install          # (최초 1회)
npm run smoke        # 판정 회귀 스모크 14/14
npm run rules:check  # 규칙 데이터 검증
npm run build && npm start   # 프로덕션 구동
```

> 기존 시스템 문서: `README-*` / `docs/` · 규칙 편집: `lib/agents/user/rules/RULES.md`
