# BLVU-sim — 시각장애 사용자 모사 에이전트 ablation 하니스

RP(3) 방향 A의 구현: **지각을 스크린리더 발화로 제한한 에이전트의 과업 성공/실패를 접근성 자동 측정값으로** 쓸 수 있는지, 기능 조합별로 검증한다.
근거 설계: `docs/RP_3_문헌검증_데이터셋_프레임워크_2026-07-13.md` §5-5 (믿음상태 + AT발화=verifier + 지각채널 ablation).

## 기능 4축 (독립 on/off)

| 축 | 값 | 의미 |
|---|---|---|
| **P 지각채널** | `full` / `tree` / `speech` | 화면 전체(DOM 요약) / 접근성 트리 / **스크린리더 발화만**(현재 포커스 1줄 + 알림) |
| **K 행동제한** | on/off | 키보드만(Tab·Enter·…) vs 마우스(click/fill) 허용 |
| **B 믿음상태** | on/off | 부분관찰(POMDP) 하 location·progress·nextPlan·uncertain 명시 갱신 |
| **V 발화검증자** | on/off | 행동 전 기대 발화 선언 → 다음 관측에서 실제 알림과 대조(무음=효과 미확인) |

### 누적 프리셋 (baseline → 한 기능씩 추가)
`baseline`(full+마우스, 오늘날 CUA) → `sr-cua`(+키보드만, A11y-CUA 논문 재현) → `tree`(지각=트리) → `speech`(지각=발화) → `speech-b`(+belief) → `speech-bv`(+verifier)

## 라이브 벤치마크 (A11y-CUA 이식, 인간 대조용)

드리프트 검증(계획 문서 §4.4.1)을 통과한 4과업. BLVU 기대 = 데이터셋 인간 다수 결과(전부 성공).

| 과업 | 원본 | oracle |
|---|---|---|
| a11ycua-3-apple | task 3: MacBook Air의 Apple Intelligence 정보 찾기 | 정보 페이지 도달(완화 — 논문 명시) |
| a11ycua-7-form | task 7: 구글 폼 작성·제출 | `/formResponse` 도달 |
| a11ycua-57-audio | task 57: YouTube 오디오 트랙→Spanish | `getAudioTrack()` 검사 |
| a11ycua-58-quality | task 58: YouTube 화질→720p | `getPlaybackQuality()==="hd720"` |

인간 대조: `python3 scripts/blvu/compare_human.py --run <run-id>` — 같은 과업의 인간 세션과
구조 지표 4종(키보드비율·내비비율·백트래킹·Tab수) 표준화 거리로 BLVU/SU 근접도 판정.

## 통제 벤치마크

`benchmarks/blvu-tasks/shop.html?variant=fixed|broken` — 과업 3종 × 변형 2종:

| 과업 | broken의 장벽 | oracle |
|---|---|---|
| subscribe | 구독 버튼이 div(Tab 도달 불가) + 완료 무음 | `body[data-subscribed]` |
| cart | 담기가 span + 카운트 무음 갱신 | `#cart-count === "1"` |
| filter | 모달 포커스 방치 + 적용 div + Esc 미지원 | `body[data-filter-applied]` |

**BLVU 기대 결과**: fixed=완수 가능, broken=키보드/SR로 불가 (비-LLM probe로 13/13 검증됨).
변형 정보는 에이전트에게 누출되지 않음(타이틀·URL 제거).

## 지표

- **판별정확도** = (fixed 성공 + broken 실패)/전체 — *접근성 계측기로서의 유효성*. baseline은 broken도 성공(장벽에 눈멂)해 ~50%가 기대값.
- **종료인지** = done 선언(taskCompleted)과 oracle 일치율 (A11y-CUA가 지적한 weak end-state check).
- **비용·시간** = 토큰(usage_metadata)·$(PRICING)·wall time·스텝 수.
- **무음활성화** = 활성화 액션 후 알림 0건 횟수(사이트의 무음 전환 신호).

## 실행

```bash
npm run blvu:run  -- --run-id my-run                 # 전체 매트릭스(6프리셋×3과업×2변형)
npm run blvu:run  -- --presets baseline,speech-bv --tasks subscribe   # 부분
npm run blvu:run  -- --config speech:K:V             # 커스텀 조합(프리셋 외)
npm run blvu:evaluate -- --run my-run                # 집계표(summary.md/json)
```

결과: `.omx/state/blvu-runs/<run-id>/results.jsonl` (전체 trace 포함 — 실패 재현·정성 분석용).

## 한계(정직)

- 발화는 실제 NVDA가 아닌 **접근성 정보 기반 합성**(1차 조작화). NVDA 실캡처는 Windows PoC로 별도(RP_3 §4).
- 통제 fixture 결과는 engineering validation — 실사이트·인간 궤적(A11y-CUA) 대조는 다음 단계.
- 헤딩 점프 등 SR 고급 내비게이션 미구현(Tab 순회만).
