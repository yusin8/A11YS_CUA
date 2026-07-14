# DATC Evaluation Protocol

> `Research_Proposal_DATC.md`의 Study A–D 실행 부록. 분석 전 조건을 고정하기 위한 초안이다.

## Study A — 통제 benchmark

- Engineering set: 현재 30 broken/fixed pair, 총 60 variant. 모두 development·회귀검사용
- Blind set: 별도 제작한 contract별 4쌍, 총 12쌍·24 variant
- 통제: blind label은 실행 manifest에서 분리하고 독립 annotator가 보관
- Freeze: oracle commit, scenario hash, fixture hash와 freeze 시각을 사전 등록한 뒤 실행
- 반복: 각 variant 10회
- 지표: precision, recall, F1, false positive/negative, `INCONCLUSIVE`, verdict 일치율, 세 evidence hash 일치율, 실행 시간

Blind set에는 무관한 AX mutation, 무관·중복·stale live message, `tabindex=-1`, positive tabindex, hidden trigger와 shadow DOM을 포함한다. Study A는 내부 타당도 평가이며 외적 타당도를 대신하지 않는다.

## Study B — 실사이트 전환 benchmark

- 목표 표본: 10–15개 사이트, 최소 30개 전환 시나리오
- 유형: 필터·결과 갱신, 장바구니, validation, dialog, date picker, SPA route, DOM replacement
- 선정: 공개 접근 가능, irreversible action 불필요, contract별 균형, 사이트 중복 최소화
- GT: 시나리오 author와 분리된 전문가 3인이 applicability, expected effect, verdict를 독립 판정 후 조정
- Primary unit: `(site, scenario, transition, contract)`

직접 accuracy baseline은 axe-core 또는 동등한 정적 scanner, BAGEL artifact 또는 동등 범위 keyboard baseline, 실행 가능한 경우 Flow-A11y artifact, 그렇지 않으면 동일 evidence의 LLM judge, 현재 단일 상태 사용자 Agent다. TaskAudit과 UXAgent는 플랫폼·목적이 달라 capability comparison으로만 보고한다.

contract별 precision, recall, F1, macro-F1과 `INCONCLUSIVE` 비율을 보고한다. `INCONCLUSIVE`는 coverage로 분리하고 sensitivity analysis에서는 오답으로 처리한다. McNemar 검정은 동일 contract의 이진 paired error에만 사용하고, confidence interval은 site·scenario cluster bootstrap으로 계산한다. baseline의 `N/A`는 DATC label로 강제 변환하지 않고 applicability·coverage 표에 남긴다.

## Study C — 결정론 oracle 대 LLM judge

동일한 승인 시나리오와 고정 evidence packet을 두 judge에 제공한다. LLM은 model, prompt, temperature를 고정하고 각 사례를 10회 반복한다.

- 정확도: 전문가 GT 대비 macro-F1
- 재현성: exact verdict agreement, label entropy, Fleiss' kappa
- 효율: wall-clock time, token usage, monetary cost
- 실패 분석: LLM 의미 추론이 필요한 사례, contract로 충분한 사례, 양쪽 모두 불충분한 사례

`preStateHash`, `postStateHash`, `eventTraceHash`는 공통 runner의 결정성 manipulation check로 한 번만 보고하며 judge 간 차이로 해석하지 않는다. 목표는 결정론으로 판정 가능한 경계와 의미 추론이 필요한 잔여 영역을 구분하는 것이다.

## Study D — Recovery cost 사용자 검증

IRB 승인 후 스크린리더 숙련 사용자 8–12명의 pilot을 먼저 수행한다. 본 실험 표본과 참여자당 trial은 pilot effect size와 participant/site ICC를 이용한 simulation-based power analysis로 결정한다. broken/fixed 조건과 사이트 순서는 Latin square로 counterbalance하고, 동일 과업 재노출을 피하거나 washout을 둔다.

- 자동 지표: DATC recovery cost
- 사용자 지표: 정상 기준 경로 대비 추가 키 입력, 과업 시간, 완수 여부, 도움 요청, 주관적 난이도
- 통제·기록: AT와 브라우저 버전, 숙련도, 시각장애·입력장치 프로필
- 분석: pilot은 기술통계와 Spearman effect size를 보고한다. 충분한 표본의 본 실험만 participant/site random effect와 미완수 censoring을 고려한 모델을 사용한다.

사용자 모집이나 충분한 검정력이 확보되지 않으면 RQ3을 탐색적 pilot 또는 전문가 심각도 상관으로 축소하고 실제 사용자 영향에 대한 확증적 주장을 하지 않는다.
