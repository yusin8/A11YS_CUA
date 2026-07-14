# Research Proposal: Deterministic Accessibility Transition Contracts

> 부제: 웹 과업 전환에서 발생하는 키보드·스크린리더 접근성 장벽의 재현 가능한 탐지
>
> 작성일: 2026-07-13  
> 대상: 사용자 Agent 연구 파트  
> 상태: 연구 방향 확정 초안 — 실사이트·전문가·사용자 평가 전

## 1. 연구 요약

전맹·저시력 사용자는 키보드와 스크린리더를 이용해 예약, 결제, 지원과 같은 다단계 웹 과업을 수행한다. 이 과정에서 접근성 장벽은 정적인 페이지 상태보다 사용자 행동 전후의 **상태 전환**에서 발생할 수 있다. 예를 들어, 마우스 클릭과 Enter 입력의 결과가 다르거나, 화면에 표시된 상태 변화가 접근성 트리나 live region으로 노출되지 않거나, 모달 종료 후 포커스가 유실될 수 있다.

기존 정적 검사기는 이러한 전환을 실행 단위로 다루지 않는다. BAGEL은 실제 키보드 실행과 결정론적 판정을 도입했지만 단일 페이지의 초기 UI 상태로 범위가 제한된다. TaskAudit과 Flow-A11y는 과업 또는 시나리오 실행으로 범위를 확장했다. 특히 Flow-A11y는 evidence gating과 근거 참조 검증을 적용하지만 최종 WCAG 판정은 LLM이 수행한다. 그 결과 동일한 전환의 의무를 명시적으로 형식화하고, 반복 가능한 판정과 사용자 복구 부담을 함께 측정하는 문제가 남는다.

본 연구는 상태 전환의 접근성 의무를 세 가지 **Deterministic Accessibility Transition Contracts(DATC)** 로 형식화한다.

1. **Input equivalence**: 동일한 사전 상태에서 pointer와 keyboard 입력이 동등한 기능 효과를 만드는가.
2. **Perception equivalence**: 의미 있는 시각적 변화가 접근성 트리, live region 또는 허용된 포커스 이동으로 노출되는가.
3. **Focus continuity**: 동적 UI 전환 전후에 포커스 진입, 봉쇄, 이탈 및 복귀 관계가 유지되는가.

LLM은 페이지별 시나리오 초안을 구조화하는 authoring 단계에만 사용한다. 승인된 시나리오는 버전과 해시로 고정하고, 실제 브라우저 실행·증거 수집·판정은 결정론적 코드가 수행한다. 이를 통해 페이지별 적응성과 실험 재현성을 동시에 확보하는 것이 목표다.

## 2. 문제 정의와 motivating scenario

다음은 여러 동적 접근성 오류를 하나의 항공 예약 흐름으로 합성한 **conceptual composite scenario**다. 실사이트 motivating case로 발표할 때에는 재현 URL·날짜·증거를 별도로 제시한다.

전맹 사용자 J씨가 키보드와 NVDA로 항공권을 예약한다고 가정한다.

1. J씨가 날짜 필터 모달을 열고 조건을 적용한다.
2. 결과 목록은 갱신되지만 변경된 결과 수가 programmatic signal로 노출되지 않는다.
3. 모달이 닫힌 뒤 포커스는 필터 버튼이나 결과 목록이 아니라 문서 최상단으로 이동한다.
4. 결제 확인 모달에서는 Tab과 Escape로 빠져나오지 못한다.

각 단계의 초기 DOM만 따로 검사하면 버튼 이름과 ARIA 속성이 존재해 통과할 수 있다. 그러나 실제 실패는 다음 관계가 깨질 때 발생한다.

```text
사용자 입력 -> UI 상태 변화 -> 보조기술 노출 -> 다음 행동을 위한 포커스
```

따라서 본 연구의 분석 단위는 요소나 페이지가 아니라 다음과 같은 **상태 전환 경계**다.

```text
S_t -- action --> S_t+1
```

`S_t`는 URL, 관찰 대상 DOM 상태, 접근성 트리, active element, 입력·포커스 이벤트 및 live-region 변화를 포함한다.

## 3. 연구 공백

### 3.1 정적 검사기의 구조적 한계

axe, WAVE와 같은 규칙 기반 검사기는 특정 시점의 DOM과 접근성 속성을 검사하는 데 강하다. 그러나 사용자 행동이 만드는 before/after 관계, 입력 방식별 결과 차이, 전환 후 포커스 복귀는 정적 스냅샷에 존재하지 않을 수 있다.

### 3.2 실행 기반 선행연구의 한계

| 연구 | 강점 | 본 연구가 다루는 잔여 한계 |
|---|---|---|
| BAGEL | 실제 키보드 탐색과 결정론적 KNF 판정 | 단일 웹페이지의 초기 UI 상태 중심 |
| TaskAudit | 모바일 과업 생성·실행과 스크린리더 프록시 | 모바일 중심, 다중 LLM 호출의 비용·신뢰성과 task coverage 한계 |
| Flow-A11y | 웹 시나리오 실행, runtime evidence와 evidence gating | 전환 유형별 paired contract, 결정론적 판정, 복구 비용이 없음 |
| UXAgent | 웹 사용성 과업을 Agent로 실행 | 접근성 전환 contract와 접근성 전용 oracle이 연구 대상이 아님 |

Flow-A11y의 등장으로 “flow-aware” 자체는 더 이상 충분한 차별점이 아니다. 본 연구의 공백은 다음 결합에 있다.

> 동일 전환을 pointer와 keyboard로 독립 재생하고, 입력·인지·포커스 의무를 명시적 contract로 판정하며, 실패 후 복구 비용까지 재현 가능하게 측정하는 방법이 부족하다.

PASTA는 접근성 baseline이 아니라 연구 방법론 참고 사례다. 이 연구에서 전문가 3인의 독립 평가·합의 GT, 반복 신뢰도, 비용 분석 방식을 차용하되, 정적 정책 문서 대신 실행 상태 전환을 평가한다.

이론적으로는 Norman의 Human Action Cycle을 접근성 과업에 적용해 `Locate → Execute → System Transition → Perceive/Interpret → Continue/Recover` loop로 모델링한다. Functiona11ity Error taxonomy가 loop의 실패 유형을 설명하고, WCAG/APG가 의무를 제공하며, DATC가 이를 측정 가능한 contract로 조작화한다. 슬라이드용 매핑은 [0713 RP Slide 7](./0713%20사용자%20에이전트%20RP.md#slide-7--theoretical-framework-accessible-humansystem-action-loop)에 정리했다.

## 4. 연구 목표와 연구질문

### 목표

다단계 웹 과업의 전환 장벽을 사이트별로 실행하면서도, 결과가 LLM의 판단 변화에 의존하지 않는 재현 가능한 접근성 평가 방법을 설계하고 검증한다.

### 연구질문

- **RQ1 — 탐지 성능:** DATC는 input-activation, perception, focus 전환 장벽을 전문가 ground truth 대비 얼마나 정확하게 탐지하며 baseline과 coverage가 어떻게 다른가?
- **RQ2 — 재현성과 비용:** 결정론적 contract 판정은 LLM 기반 판정과 비교하여 정확도, 반복 일치율, 실행 시간 및 비용에서 어떤 차이를 보이는가?
- **RQ3 — 사용자 영향(탐색적):** recovery cost는 실제 사용자의 추가 키 입력, 과업 시간 및 완수 여부와 어떻게 정렬되는가?

### 가설

- **H1:** DATC는 정적 baseline보다 input activation, perception, focus 전환 장벽의 recall을 높이면서 comparable precision을 유지한다.
- **H2:** 동일하게 고정된 evidence packet에서 DATC의 반복 verdict 일치율은 LLM judge보다 높다.

RQ3은 power analysis 전에는 방향성 가설을 확정하지 않고 effect size와 불확실성을 보고한다.

## 5. 제안 방법

### 5.1 시나리오 합성: 동적 코드 생성이 아닌 제한된 DSL

사용자 Agent가 실행 때마다 임의의 TypeScript를 생성하도록 하지 않는다. LLM은 URL과 과업 설명으로부터 다음 항목을 가진 `TransitionScenario` JSON 초안만 생성한다.

- 사전 상태를 재현하는 `setup`
- 비교할 pointer/keyboard boundary action
- 관찰 대상
- 기대 기능 효과
- 기대 효과와 연결된 programmatic signal의 대상·payload
- 적용할 focus obligation과 recovery target

초안은 사람이 검토하고 Zod schema 검증, reviewer 기록 및 SHA-256 content hash를 거쳐 승인한다. 실행기는 미승인 또는 해시가 변경된 시나리오를 거부한다. 따라서 LLM의 역할은 **페이지별 검사 구체화**이고 ground truth나 최종 판정이 아니다.

### 5.2 Paired replay

Input contract는 pointer와 keyboard branch를 서로 다른 BrowserContext에서 실행한다. 두 branch는 동일한 setup을 재실행하며 boundary 직전 pre-state fingerprint가 같아야 한다. Keyboard branch는 순차 키보드 탐색으로 target에 도달한 뒤 활성화해야 한다.

```text
Context P: setup -> S_t -> pointer action  -> effect_P
Context K: setup -> S_t -> keyboard action -> effect_K
```

pre-state가 다르면 접근성 통과가 아니라 `INCONCLUSIVE/PRESTATE_DIVERGED`로 처리한다. pointer reference effect가 발생하지 않은 경우에도 `PASS`로 해석하지 않는다. Playwright의 programmatic `focus()`로 target에 직접 진입한 실행은 activation 단위의 진단 보조 결과로만 분리한다.

### 5.3 세 가지 transition contract

#### Input equivalence

```text
Reachable_keyboard(S_t, target)
AND Effect(pointer(S_t)) ~= Effect(keyboard(S_t))
```

순차 키보드 탐색으로 target에 도달하지 못하거나, pointer branch가 승인된 기대 효과를 만들었지만 keyboard branch의 normalized effect가 다르면 실패다. 도달성과 도달 후 활성화 결과를 별도 코드로 기록한다.

#### Perception equivalence

```text
MeaningfulEffect(S_t, S_t+1) -> ProgrammaticSignal(S_t, S_t+1)
```

화면의 의미 있는 변화가 발생했지만 **그 효과와 관련된** AX target 변화, live/status/alert payload 또는 승인된 focus relocation이 모두 없다면 `FAIL/SILENT_TRANSITION`이다. 무관한 AX mutation이나 live-region 메시지는 통과 근거가 아니다. 의미 대응을 결정론적으로 확인할 수 없으면 `INCONCLUSIVE/SEMANTIC_MATCH_REQUIRED`로 처리한다. 자동 결과는 “스크린리더가 낭독하지 않았다”가 아니라 **관련 programmatic exposure가 관찰되지 않았다**고 제한해 보고한다.

#### Focus continuity

모달·drawer·popover·동적 갱신·route transition에 대해 다음 의무를 독립적으로 검사한다.

- 열림 후 포커스가 대상 subtree 내부로 진입했는가.
- 열린 동안 Tab 포커스가 비활성 배경으로 누출되지 않는가.
- Escape 또는 승인된 종료 행동으로 이탈할 수 있는가.
- 닫힘 후 trigger 또는 승인된 destination으로 복귀하는가.
- DOM 교체 후 active element가 문서에 연결된 상태인가.

각 obligation은 모든 UI에 일괄 적용하지 않고 승인 시나리오에서 applicability를 선언한다. Input은 WCAG 2.1.1, trap은 2.1.2, focus order는 2.4.3, status exposure는 4.1.3을 우선 매핑하며, dialog의 세부 진입·복귀 관계는 WAI-ARIA Authoring Practices를 별도 근거로 기록한다.

### 5.4 증거 수집과 안정화

각 action 전후에 다음을 저장한다.

- URL과 title
- active element의 role, accessible name, locator, DOM 연결 상태
- observation target의 normalized DOM, visibility, 상태 속성
- body accessibility snapshot
- keyboard, focus, input, submit event trace
- `aria-live`, `role=status`, `role=alert` mutation
- screenshot과 action timestamp

명시적 `waitFor` 이후 DOM mutation 300ms quiet window를 적용하고 최대 3초 후 `STATE_TIMEOUT`으로 처리한다.

재현성 분석에서는 hash 대상을 분리한다. `preStateHash`와 `postStateHash`는 URL·title·active element·AX·target state를 포함하고, `eventTraceHash`는 정규화된 입력·focus·live event를 포함한다. `artifactHash`는 screenshot 등 원본 artifact의 무결성 확인에만 사용한다. timestamp, run ID 및 사전 등록된 비결정 필드는 상태 동일성 비교에서 제외한다.

### 5.5 Recovery cost

Focus contract 실패 상태를 독립적으로 재생한 후 Tab과 Shift+Tab 방향을 각각 최대 300회 탐색한다. recovery target까지의 최소 키 입력 수를 기록하며 도달하지 못하면 `unreachable`로 보고한다.

자동화 wall-clock time은 사용자 수행 시간으로 해석하지 않는다. RQ3에서는 실제 참여자의 키 입력 수와 수행 시간을 별도로 측정한다.

### 5.6 사용자 Agent와 전문가 Agent의 역할

- **전문가 Agent:** 전문가 규칙을 Skill로 구조화하고, 적용 가능한 contract·시나리오 후보를 작성하는 authoring 지원 역할.
- **사용자 Agent:** 승인된 시나리오에서 실제 키 입력과 상태 전환을 재현하고, 고정된 contract로 증거를 수집·판정하는 평가 역할.

본 논문의 핵심 기여는 전문가 Agent의 자유로운 코드 생성이 아니라 사용자 Agent의 **적응적 시나리오 authoring과 결정론적 실행의 분리**다.

## 6. 현재 프로토타입 상태

### 기존 사용자 Agent에서 확보한 자산

- 실제 Tab, Shift+Tab, Enter, Space, Escape, 방향키 입력
- 키보드 접근, 이탈, 조작 및 포커스 표시기의 결정론적 판정
- 규칙 JSON 핫리로드와 규칙 버전 기록
- 주석 스크린샷, 구조화 보고서, 시간·비용 측정

### DATC 핵심 프로토타입

- 세 transition contract와 `PASS/FAIL/INCONCLUSIVE` 정의
- Zod 기반 scenario/manifest schema와 승인 hash 검증
- 독립 BrowserContext paired replay와 pre-state 검증
- DOM·AX·focus·event·live-region evidence 수집
- input/perception/focus oracle과 recovery cost
- contract별 10개 broken/fixed pair, 총 30쌍·60 variant의 통제 fixture

현재 통제 fixture에서 기대 verdict와 구현 결과가 일치한 것은 **oracle 구현의 engineering validation**이다. 기존 manifest에는 모든 60개 variant와 기대 verdict가 공개되어 있으므로 이 데이터는 held-out 성능으로 사용하지 않는다. 또한 현재 prototype의 keyboard `press`는 target에 직접 focus하고, perception oracle은 signal의 존재만 확인한다. 본 평가 전에 각각 natural reachability와 effect-signal relevance 검사를 추가해야 한다.

## 7. 평가 설계

평가는 네 연구로 구성한다. 세부 표본·통계·통제 조건은 [평가 프로토콜](./Research_Proposal_DATC_Evaluation.md)에 분리한다.

1. **Study A — 통제 benchmark:** 현재 60 variant는 engineering set으로만 사용하고, 독립 보관한 새 blind set으로 oracle 정확도와 10회 반복 결정성을 평가한다.
2. **Study B — 실사이트 benchmark:** 10–15개 사이트의 30개 이상 전환을 전문가 3인 GT와 비교한다. axe, BAGEL 계열, Flow-A11y 또는 LLM-judge ablation, 현재 사용자 Agent를 직접 baseline으로 제한한다.
3. **Study C — 결정론 대 LLM:** 동일한 고정 evidence packet으로 정확도, verdict 반복 일치율, 시간과 비용을 비교한다. evidence hash는 공통 runner의 manipulation check이지 judge 비교 지표가 아니다.
4. **Study D — recovery cost:** 8–12명 pilot 후 power analysis로 본 실험 규모를 정하고, 추가 키 입력·과업 시간·완수 여부와의 관계를 검증한다. 충분한 검정력이 없으면 탐색 결과로만 보고한다.

Primary unit은 `(site, scenario, transition, contract)`다. `INCONCLUSIVE`는 coverage로 별도 보고하고 sensitivity analysis에서 오답 처리한다. confidence interval은 site·scenario cluster bootstrap을 사용하며, 시나리오 author와 GT annotator를 분리한다.

## 8. 예상 기여

1. **개념적 기여:** 웹 접근성 평가 단위를 정적 요소에서 상태 전환 contract로 확장한다.
2. **기술적 기여:** 동일 pre-state의 pointer/keyboard paired replay와 세 가지 결정론적 oracle을 제안한다.
3. **측정 기여:** 포커스 실패의 영향을 최소 복구 키 입력 수 또는 `unreachable`로 정량화한다.
4. **방법론적 기여:** LLM 시나리오 authoring과 결정론적 실행·판정을 승인·해시 경계로 분리한다.
5. **실증적 기여:** 정적 scanner, keyboard-navigation baseline, LLM judge를 전문가 GT와 정확도·재현성·비용 측면에서 비교한다.
6. **연구 자산:** versioned scenario manifest, broken/fixed transition benchmark, evidence artifact 및 NVDA validation sheet를 공개 가능한 형태로 제공한다.

## 9. 주장 범위와 비주장

본 연구는 다음을 주장하지 않는다.

- AX tree나 live-region 관찰을 실제 NVDA·JAWS·VoiceOver utterance와 동일시하지 않는다.
- pointer 결과를 접근성 ground truth 전체로 간주하지 않는다. Input contract의 기능 효과 reference로만 사용한다.
- 통제 fixture 60개에서의 성공을 실사이트 정확도로 일반화하지 않는다.
- TaskAudit이 웹 전환 평가에서 열등하다고 직접 주장하지 않는다. 플랫폼과 평가 대상이 다르다.
- LLM을 제거하는 것이 목표라고 주장하지 않는다. LLM은 scenario authoring과 잔여 의미 추론에 사용할 수 있다.
- 실제 결제, CAPTCHA 우회, 승인되지 않은 계정 변경을 자동 수행하지 않는다.

## 10. 위협과 대응

| 위협 | 대응 |
|---|---|
| LLM이 쉬운 시나리오만 생성 | 전문가 시나리오와 실제 오류 보고에서 독립 표집, contract별 quota 적용 |
| 사이트 변경·봇 방어 | 실행 날짜·브라우저 버전 기록, `INCONCLUSIVE` 분리, fixture와 live 평가 구분 |
| Locator 오류를 접근성 오류로 오판 | role+accessible name 우선, ambiguity·pre-state divergence를 inconclusive 처리 |
| AX proxy와 실제 낭독 차이 | contract별 NVDA 교차검증 및 주장 범위 제한 |
| Oracle을 benchmark에 과적합 | 기존 공개 set은 회귀 전용으로 사용하고, 별도 blind set의 label·hash를 독립 보관 |
| 전문가 GT의 주관성 | 독립 3인 판정, 합의 과정 기록, inter-rater agreement 보고 |
| Recovery cost가 사용자 영향을 대변하지 못함 | 사용자 수행 데이터와 상관 검증; 미검증 시 severity 주장 축소 |
| 시나리오 작성자와 GT 판정자의 confirmation bias | author와 annotator 분리, blind label 보관 |

## 11. 실행 일정

| 단계 | 작업 | 완료 기준 |
|---|---|---|
| M1 | Proposal·contract·benchmark freeze | RQ, scenario schema, blind-set 보관 절차 확정 |
| M2 | 프로토타입 안정화 | unit/integration/smoke/typecheck 통과, 10회 반복 일치 |
| M3 | 실사이트 시나리오 수집 | 최소 30개 승인 시나리오와 재현 artifact 확보 |
| M4 | 전문가 annotation | 3인 독립 판정과 합의 GT 완성 |
| M5 | Baseline·LLM 비교 | 정확도·재현성·비용 결과표 완성 |
| M6 | NVDA·사용자 검증 | NVDA sheet 및 가능 시 사용자 연구 완료 |
| M7 | 논문 작성 | Introduction–Discussion 전체 초안과 artifact 정리 |

## 12. 논문 핵심 서사

논문은 “Agent가 기존보다 더 많은 코드를 생성해서 오류를 더 찾았다”로 설명하지 않는다.

> 현대 웹의 접근성 장벽은 상태 전환에서 발생하지만, 기존 도구는 전환의 의무를 반복 가능한 검사 단위로 형식화하지 못했다. DATC는 입력 효과, 변화의 programmatic exposure, 포커스 연속성을 contract로 정의하고 동일 사전 상태에서 재생한다. LLM은 페이지별 시나리오를 구체화하지만 판정에는 참여하지 않으며, 실패 영향은 복구 키 입력 수로 측정한다.

이 서사는 단순한 기능 추가가 아니라 다음 연구 문제에 답한다.

> **사이트별로 다양한 동적 상호작용을 어떻게 실행하면서도, 접근성 판정을 재현 가능하고 감사 가능한 실험으로 만들 것인가?**

## 13. 결과 보고 템플릿

실측 전에는 수치를 채우지 않는다. 최종 논문의 핵심 표는 다음 구조를 사용한다.

| Method | Input F1 | Perception F1 | Focus F1 | Inconclusive | 10-run agreement | Mean cost |
|---|---:|---:|---:|---:|---:|---:|
| Static scanner | TBD | TBD | TBD | TBD | TBD | TBD |
| Keyboard baseline | TBD | N/A | Partial | TBD | TBD | TBD |
| LLM judge | TBD | TBD | TBD | TBD | TBD | TBD |
| DATC | TBD | TBD | TBD | TBD | TBD | TBD |

통제 fixture 결과, 실사이트 결과, NVDA 결과 및 사용자 연구 결과는 서로 다른 표로 보고한다.

## 14. 주요 선행연구

- Chiou, P. T., Alotaibi, A. S., & Halfond, W. G. J. (2023). *BAGEL: An Approach to Automatically Detect Navigation-Based Web Accessibility Barriers for Keyboard Users*. CHI '23. https://doi.org/10.1145/3544548.3580749
- Zhong, M., Chen, X., Kyi, D. W., Chen, L., Fogarty, J., & Wobbrock, J. O. (2026). *TaskAudit: Detecting Functiona11ity Errors in Mobile Apps via Agentic Task Execution*. CHI '26. https://doi.org/10.1145/3772318.3791415
- Fliti, N. E., Kokorina, L., Tambon, F., & Papadakis, M. (2026). *Flow-A11y: Flow-Aware Accessibility Testing*. arXiv:2607.03100.
- Lu, Y., Yao, B., Gu, H., et al. (2025). *UXAgent: An LLM Agent-Based Usability Testing Framework for Web Design*. CHI EA '25. https://doi.org/10.1145/3706599.3719729
- Yang, Y., Kim, I.-J., & Yoon, D. (2026). *PASTA: A Scalable Framework for Multi-Policy AI Compliance Evaluation*. CHI '26. https://doi.org/10.1145/3772318.3790966
- W3C. *Web Content Accessibility Guidelines (WCAG) 2.2*, Conformance Requirement 3: Complete Processes.

## 15. 즉시 진행 항목

- [ ] 지도교수와 RQ1–RQ3 및 사용자 연구 범위 확정
- [ ] 기존 60 variant를 engineering set으로 재표기하고 별도 blind set 설계
- [ ] 실사이트 선정·재현 가능성 pilot
- [ ] 전문가 annotation protocol과 판정 sheet 작성
- [ ] LLM-judge 비교 prompt·model·반복 조건 사전 등록
- [ ] contract별 NVDA broken/fixed 사례 2쌍 교차검증
- [ ] IRB 필요 여부 확인 및 스크린리더 사용자 모집 가능성 검토
- [ ] 가상 Results 숫자를 모두 제거하고 실측 artifact에서만 표 생성
