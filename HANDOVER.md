# 인수인계서 — BLVU-sim: 시각장애 사용자 모사 에이전트 연구

> 작성 2026-07-14. 이 문서 하나로 연구 배경·구현·결과·다음 할 일·환경 셋업(특히 **Windows NVDA PoC**)을 전부 파악할 수 있게 작성함.
> 아래 모든 수치는 실제 실행으로 측정된 값이며, 재현 명령을 함께 적음.

---

## 1. 연구가 무엇인가 (Problem Space → 해결)

### 한 줄
> **AI 에이전트의 지각을 스크린리더 발화로 제한해 전맹 사용자(BLVU)를 충실히 모사하고, 그 에이전트의 과업 성공/실패를 웹 접근성의 자동 측정값으로 쓴다.**

### Problem Space (근거 논문의 명시적 한계)
- 근거: **A11y-CUA Dataset (CHI 2026, arXiv:2602.09310)** — BLVU 8명+정안(SU) 8명+CUA 2종이 같은 60과업을 수행한 데이터셋. CUA가 보조기술 조건에서 78.3%→41.7%로 급락함을 측정.
- **그 논문의 Screen-Reader-CUA조차 "행동만 키보드 제한, 지각은 전체 화면"인 반쪽 모사**(§5.1, 저자 인정 §6.1). 지각까지 제한한 충실한 BLVU 시뮬레이터는 future work로만 언급.
- **우리 빈칸**: "웹에서, 실제 스크린리더 발화 시퀀스로 지각을 제한하고, 결과를 실제 BLVU 궤적과의 충실도로 검증해 접근성 측정 타당성을 정량화한 것은 없다."
- 최근접 선행: **ScreenAudit(CHI 2025)** — 발화 전사만 GPT-4o에 입력(모바일·정적 감사·과업수행 없음). 신규성은 [웹 × 과업완수형 에이전트 × 인간 충실도 검증]의 교집합으로 좁혀 주장할 것. 상세: `docs/deep-research_신규성_실현가능성_2026-07-13.md`, `docs/RP_3_문헌검증_데이터셋_프레임워크_2026-07-13.md`

### So what
- 에이전트가 화면을 다 보면 broken 사이트도 성공(실측 100%) → 접근성 측정 불가.
- 지각을 가리면 **에이전트 실패 = 시각장애 사용자에게 접근 불가**라는 신호가 됨 → 시각장애인을 매번 모집하지 않고 과업 단위 접근성을 자동 측정(중기부/SNC 서사).

### 히스토리 (왜 이 방향인가)
- 처음 DATC(상태전환 contract) 방향으로 갔다가 **"너무 복잡, 연구적으로 별로"로 폐기**(교수님 피드백 반영). `docs/Research_Proposal_DATC*.md`는 아카이브.
- 현 방향(방향 A)은 "성공률을 높이는 에이전트(B)"가 아니라 **"인간과 닮는 에이전트(A)"** — 사람이 실패하는 곳에서 에이전트도 실패해야 옳다.
- SNC LAB 프로덕션(`~/workspace/A11y-Agents`, 키보드 규칙 검사2·4 구현)과 별개 폴더. 이 리포는 CHI 연구 전용.

---

## 2. 구현된 것 (전부 동작 검증됨)

### 2-1. 에이전트 하니스 `lib/blvu_sim/` (지각·행동·심의 토글)

| 파일 | 내용 |
|---|---|
| `config.ts` | 토글 4축: **지각**(full/tree/speech) × **키보드만** × **belief**(믿음상태) × **verifier**(발화 검증). 누적 프리셋 6종: `baseline→sr-cua→tree→speech→speech-b→speech-bv` |
| `speech.ts` | 스크린리더 발화 합성(NVDA풍 한국어: "구독, 버튼"). aria-labelledby/label/텍스트 순 이름 계산, **aria-activedescendant(가상 포커스) 추적**, live-region 알림 추출 |
| `perception.ts` | 채널별 관측: full=요약+인터랙티브 목록(+cursor:pointer 휴리스틱, 80개 캡), tree=ariaSnapshot, **speech=현재 포커스 발화 1줄+알림만** |
| `agent.ts` | LLM 루프(ChatOpenAI gpt-5.4-mini, JSON 액션). **페이지 이동 시 제목+본문 첫머리 낭독**(SR 모사), 인간과 동일 정의의 행동지표(키입력·내비키·Shift+Tab·마우스) 집계, 프롬프트 전문 trace 저장(감사용), 관용 JSON 파서(중복 출력 대응), 내비게이션 내성 |
| `tasks.ts` | fixture 3과업(broken/fixed) + 라이브 4과업, **결정론 oracle**(코드가 판정, LLM 아님) |

### 2-2. 벤치마크
- `benchmarks/blvu-tasks/shop.html` — 통제 미니샵(구독·장바구니·필터모달 × broken/fixed). broken 장벽: Tab 도달 불가 div 버튼·무음 업데이트·포커스 방치 모달. **비-LLM probe 13/13 전제 검증**.
- 라이브 4과업(A11y-CUA 이식): 구글폼 제출 / 애플 정보찾기 / **YouTube 오디오트랙·화질**(player API로 결정론 판정). 드리프트 실측으로 선별 — 구글검색·Expedia는 headless 봇월이라 제외.
- `benchmarks/blvu-tasks/channel-probe.html` — 채널분리 증명용(아래 2-4).

### 2-3. 스크립트 `scripts/blvu/`
| 스크립트 | 용도 |
|---|---|
| `run.ts` / `evaluate.ts` | 매트릭스 러너(`npm run blvu:run -- --presets ... --repeat 2`) → 성공률·판별정확도·종료인지·비용 집계표 |
| `human_profile.py` | A11y-CUA 인간 960세션 파싱 → 행동 프로파일 + BLVU/SU 분리력(Cohen's d) |
| `compare_human.py` | **에이전트↔인간 대조** — 같은 과업 인간 세션과 4개 구조지표 표준화 거리 |
| `site-drift.ts` | 녹화 DOM vs 현재 라이브 페이지 비교(과업 이식 가능성 심사) |
| `channel-probe.ts` / `audit-prompts.ts` | "발화만 듣는다" 증명(이중 해리 / 입력 전수 감사) |

### 2-4. 핵심 실측 결과 (`docs/results/`에 보존)

**① 매트릭스 (120런, 에러 0)** — `docs/results/matrix-2_summary.md`

| 조합 | fixed | broken | live | 판별정확도 | 종료인지 |
|---|---|---|---|---|---|
| baseline | 100% | **100%(장벽에 눈멂)** | 50% | 50% | 79% |
| sr-cua(반쪽모사) | 50% | 0% | 13% | 50% | 75% |
| tree | 0% | 0% | 25% | 40% | 71% |
| **speech-bv** | 100% | 0% | **63%** | **85%** | **100%** |

**② 인간 대조** — `docs/results/compare_human_matrix-2.txt`
- **baseline → SU에 근접(d 0.72) / 제한 조합 전부 → BLVU에 근접(d 0.69~1.08)** = 연구 가설의 직접 증거
- 단 행동 프로파일은 행동제한(K)이 지배 — sr-cua도 BLVU처럼 '보임'. **성과 구조는 지각이 결정**(sr-cua 붕괴 vs speech 유능)
- 불일치 발견: 에이전트 backtrack≈0 vs 인간 0.132 → 다음 개발 항목

**③ 지각채널 증명** — `docs/증명_지각채널_2026-07-14.md`, `docs/results/channel-probe.json`
- 입력 전수 감사: speech 60런·1,388스텝·관측 1,688줄 **위반 0**
- 이중 해리 4/4 완전 교차: 발화 전용 코드(TIGER7)는 speech만, 시각 전용 코드(MOON99)는 baseline만 인지

**④ 인간 지표 검증** — BLVU/SU를 가르는 6지표 확정(키보드비율 d=8.0, 내비비율 d=2.6, 템포 d=−1.8, 백트래킹 d=1.2, Tab수 d=0.9, 시간 d=0.9). 성공률 재현(85.3%/99.2% ≈ 논문 84.6%/99.2%)으로 파서 검증.

**⑤ 부산물**: YouTube Quality 서브메뉴만 ArrowDown 불가(Tab만 동작) — 에이전트가 발굴한 실사이트 접근성 이슈(3회 결정론 재현).

---

## 3. 환경 셋업

### 3-1. 공통 (Linux/macOS/Windows)
```bash
git clone https://github.com/yusin8/A11YS_CUA && cd A11YS_CUA
npm install                      # 의존성 (bun도 필요: https://bun.sh)
npx playwright install chromium
echo "OPENAI_API_KEY=sk-..." > .env.local   # bun이 자동 로드. 절대 커밋 금지(.env* ignored)
# 검증
npx tsc --noEmit && bun test tests/blvu/    # 타입 0에러, 테스트 10/10
bun scripts/blvu/run.ts --presets baseline --tasks subscribe --variants fixed --run-id hello --concurrency 1
```
- 결과는 `.omx/state/blvu-runs/<run-id>/results.jsonl`(전체 trace 포함), 집계는 `bun scripts/blvu/evaluate.ts --run <id>`.
- 인간 데이터(옵션, 대조 분석 시): HF `berkeley-hci/Reduced-A11y-CUA`에서 metadata+이벤트로그만 다운로드(≈3,165파일). **주의: curl은 `-L` 필수**(resolve URL이 리다이렉트). 다운로드 목록 생성 로직은 세션 기록 참조 또는 `huggingface_hub` snapshot_download에 `allow_patterns=["*/metadata_*.json", ...]` 사용. 받은 후 `python3 scripts/blvu/human_profile.py`.

### 3-2. ★ Windows NVDA PoC (주장 B: "합성 발화 = 실제 NVDA 발화" 검증)

**목표**: 우리 speech 채널의 발화가 실제 NVDA가 말하는 것과 일치함을 수치로 증명(요소별 role/name/state 일치율, 순서 일치율).

**셋업 절차**:
1. Windows 10/11 실기 또는 VM. ⚠️ **RDP/VNC로 원격 제어 금지** — 접근성 API가 원격으로 전송되지 않음(원격이면 NVDA Remote 애드온 경유). 로컬 콘솔 세션에서 작업.
2. [NVDA 설치](https://www.nvaccess.org/download/) (무료).
3. **Speech Logger 애드온** 설치: NVDA 메뉴 → 도구 → 추가 기능 스토어 → "Speech Logger" (Luke Davis, github.com/opensourcesys/speechLogger). 발화를 텍스트 파일로 기록(utterance 구분자 설정 가능).
4. Chrome 설치, 이 리포의 fixture 열기: `benchmarks/blvu-tasks/shop.html?variant=fixed` (file:// 또는 간단 서버).
5. NVDA 실행 + Speech Logger 로깅 시작(NVDA+Alt+L) → **Tab으로 페이지 전체 순회**(우리 에이전트와 동일 경로: Tab×N, 각 요소 1회).
6. 로그 파일 확보 → 같은 fixture에 대한 우리 합성 발화 시퀀스(에이전트 trace 또는 `captureFocusUtterance` 순회 스크립트)와 **요소별 정렬 대조**:
   - 지표: role 일치율 / name 일치율 / state(선택됨 등) 일치율 / 순서 일치(Kendall τ)
   - 예상 차이: NVDA는 영어 role명("button")+상세 설정에 따라 다름, 우리는 한국어 합성 — **의미 단위 매핑 테이블**(button↔버튼)로 정규화 후 비교.
7. (확장) 라이브 과업 페이지(구글 폼)에서도 동일 대조. (최강 버전) A11y-CUA 데이터셋의 `system_audio.wav`(참가자 JAWS 실음성)를 STT 전사해 실제 사용자가 들은 것과 대조 — full 데이터셋(HF `berkeley-hci/A11y-CUA`)에 있음.

**산출물**: `docs/증명_지각채널_2026-07-14.md` §3을 결과로 채우기 → 주장 B 완성.
**참고**: NVDA 공식 테스트 프레임워크의 NvdaSpy(nvaccess/nvda PR #10553)는 프로그램적 발화 assert의 대안 경로(자동화 원하면 이쪽).

---

## 4. 앞으로 할 일 (우선순위순)

| # | 작업 | 왜 | 규모 |
|---|---|---|---|
| 1 | **RP(연구계획서) 완성판 작성** — Problem Space→해결→실측 증거(매트릭스·인간대조·채널증명) 사슬로 교수님 발표 | 증거가 다 모임. 발표가 다음 관문 | 문서 |
| 2 | **Windows NVDA PoC** (§3-2) — 주장 B 완성 | "발화 충실도"의 마지막 조각 | 1~2일 |
| 3 | **충실도 격차 줄이기**: 헤딩 점프(H키)·백트래킹 전략 추가 → 인간 대조 재실행 | 에이전트 backtrack 0 vs 인간 0.132; apple 과업 실패 원인(Tab-only) | 중 |
| 4 | **통계 보강**: repeat 5~10으로 매트릭스 재실행, 신뢰구간·검정 | 현재는 방향성 결과(프리셋당 live 8런) | 실행만 |
| 5 | **SNC 2단계 검증**: SNC LAB 테스트 사이트+전문가 보고서가 나오면 → 에이전트 실패가 전문가 지적 장벽과 일치하는지 측정 타당성 검증 | 자작 fixture의 약점(자문자답) 해소 | 대기 중 |
| 6 | 봇월 과업(Expedia) headed+쿠키 재시도, 과업 풀 확장 | BLVU 최난도 과업(3/8) 확보 가치 | 소 |
| 7 | 오탐 케이스 분석: baseline의 "모순된 성공 선언"(reason에 못찾았다면서 true) 유형화 | 종료인지 연구 소재 | 소 |

## 5. 함정 목록 (시간을 아껴줄 것들)

- **HF 다운로드**: resolve URL은 302 리다이렉트 → `curl -L` 없으면 리다이렉트 본문이 저장됨(1차 사고 경험).
- **A11y-CUA 이벤트 스키마**: 키 이벤트는 dict(`{"type":"key_press",...}`), **마우스 이벤트는 문자열**(`"mouse_click"`) 혼재. 재녹화 세션은 이벤트 파일에 이전 시도가 섞임 → **metadata의 세션 창(started_at~ended_at)으로 잘라야** 함(안 하면 BLVU 시간이 2.6h로 왜곡).
- **경로 필터 버그 주의**: `'a11y' in path` 같은 필터는 `a11y-cua`/`a11y-research` 디렉터리명에 매칭됨 — **basename으로 필터**.
- **page.evaluate는 문자열 본문**(프로젝트 관행, tsx `__name` 주입 회피).
- **LLM JSON**: gpt-5.4-mini가 가끔 같은 JSON을 두 번 출력 → `extractFirstJson`으로 해결(agent.ts). belief 길이 제한+maxTokens 2048 유지할 것.
- **루프 가드**: "같은 액션 반복"만 보면 Tab 연타(정상 탐색)를 오탐 → 관측 불변까지 확인(구현됨).
- **YouTube**: 한국 IP면 UI 한국어 → live 과업은 locale en-US 강제(구현됨). Quality 서브메뉴는 ArrowDown 불가·Tab만 동작(실이슈).
- **Apple.com**: 랜딩에 국가 인터스티셜 → macbook-air 직접 시작으로 회피(구현됨). "계속" 누르면 KR 이동함(지오, 캐비앗).
- **비용**: 런당 $0.002~0.02(gpt-5.4-mini). 전체 매트릭스(120런) ≈ $1. PRICING은 `lib/agents/user/cost.ts`.
- **셸 cwd**: 이 세션 환경에서 호출 간 cwd가 리셋되는 경우 있음 — 스크립트에 절대경로 권장.

## 6. 문서 맵

| 문서 | 내용 |
|---|---|
| `HANDOVER.md` (이 문서) | 전체 인수인계 |
| `docs/RP_핵심_1_무엇을만드나_2_무엇이특별한가.md` | 교수님 피드백 (1)(2) 답 |
| `docs/RP_3_연구방향_충실한블라인드모사.md` | 연구 방향 A 기획(RQ·실험설계·리스크) |
| `docs/deep-research_신규성_실현가능성_2026-07-13.md` / `docs/RP_3_문헌검증_...md` | 신규성 방어·문헌 검증·프레임워크(belief/verifier 근거) |
| `docs/인간대조_계획_A11yCUA_2026-07-14.md` | P1~P5 계획+**전체 실측 결과**(§4.4~4.7) — 가장 많이 볼 문서 |
| `docs/증명_지각채널_2026-07-14.md` | "발화만 듣는다" 증명(감사+이중해리) + NVDA PoC 절차 |
| `lib/blvu_sim/README.md` | 하니스 사용법·지표 정의·한계 |
| `docs/results/` | 매트릭스 집계·인간대조·채널증명 결과 원본 |
| `docs/연구_Motivation_정립.md`, `docs/Research_Proposal_DATC*.md` | (아카이브) 이전 방향 |

## 7. 리포 구조 주의
- `lib/agents/user/`, `app/`, `components/` 등은 **A11y-Agents(SNC 프로덕션) 포크 시점의 기존 코드** — BLVU-sim은 `lib/blvu_sim/`+`scripts/blvu/`+`benchmarks/blvu-tasks/`만 봐도 독립적으로 이해 가능(기존 코드에서 재사용하는 건 `cost.ts`의 PRICING과 `transitions/state_capture.ts`의 live-region 계측·`transitions/cli.ts`뿐).
- `datasets/`(인간 데이터)·`.omx/`(런 결과)·`.env.local`(키)은 gitignore — 새 환경에서 각자 준비.
