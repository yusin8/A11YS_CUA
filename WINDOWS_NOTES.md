# Windows 셋업 노트 (2026-07-14)

HANDOVER.md §3-1의 공통 셋업에 더해, **Windows에서 브라우저 구동 스크립트를 돌리기 위한 워크어라운드**를 기록함.

## 핵심 이슈: Bun + Playwright 브라우저 실행 불가 (Windows)

- Windows에서 `bun scripts/blvu/run.ts`는 Playwright 브라우저 실행에서 **180초 타임아웃**으로 실패함.
  chrome-headless-shell 프로세스는 뜨지만 `--remote-debugging-pipe`(fd 3/4 파이프) 연결이 성립되지 않음.
  → Bun on Windows의 알려진 Playwright 파이프 전송 비호환. (동일 스크립트를 Node로 실행하면 즉시 성공)
- **테스트·집계 등 비-브라우저 작업은 bun으로 정상** 동작함 (`bun test`, `bun scripts/blvu/evaluate.ts`).

## 해결: 브라우저 구동 스크립트만 Node + tsx 로 실행

`package.json`에 다음을 추가함:
- `"type": "module"` — tsx/esbuild가 top-level await를 ESM으로 변환하게 함 (프로젝트에 CommonJS `.js`가 없어 안전).
- devDependency `tsx` — 확장자 없는 상대 import 해석 + Node 기반 실행.
- Windows용 스크립트(`--env-file=.env.local`로 키 자동 로드):
  - `npm run blvu:run:win -- <args>`
  - `npm run blvu:channel-probe:win`
  - `npm run blvu:site-drift:win`

### 사용 예 (Windows)
```powershell
# bun을 PATH에 (설치 위치: C:\Users\<user>\.bun\bin). 새 터미널이면 자동 등록됨.
npm install
npx playwright install chromium
"OPENAI_API_KEY=sk-..." | Out-File -Encoding utf8 .env.local

# 검증 (비-브라우저는 bun 그대로)
npx tsc --noEmit
bun test tests/blvu/                     # 10/10

# 브라우저 구동은 :win 스크립트 (Node+tsx)
npm run blvu:run:win -- --presets baseline --tasks subscribe --variants fixed --run-id hello --concurrency 1
bun scripts/blvu/evaluate.ts --run hello
```

- Linux/macOS에서는 기존 `bun scripts/blvu/run.ts`가 그대로 동작하므로 HANDOVER의 원래 명령을 쓰면 됨.
  `:win` 스크립트도 Node 기반이라 크로스플랫폼으로 동작함(선택).

## Python (인간 대조 분석)
- `winget install -e --id Python.Python.3.12` 후 새 터미널에서 `python --version` 확인.
  Store stub이 가로채면 설정 → 앱 → 앱 실행 별칭에서 python 별칭 끄기.
- blvu Python 스크립트는 표준 라이브러리만 사용 → 추가 pip 불필요. 데이터 다운로드에만 `huggingface_hub` 필요.

### A11y-CUA 인간 데이터셋 다운로드 + 대조 분석 (재현됨 2026-07-14)
```powershell
python -m pip install huggingface_hub
# metadata + 이벤트로그만 (a11y_tree/web_logs/mp4/wav 제외) → ≈3,166 json, 960세션
python scripts/blvu/download_human_data.py         # → datasets/a11y-cua/reduced/{BLVU,SU}/

# 콘솔 한글 깨짐 방지
$env:PYTHONUTF8="1"; chcp 65001 > $null

# ④ 인간 지표 검증: 성공률 재현 + BLVU/SU 분리력(Cohen's d)
python scripts/blvu/human_profile.py --root datasets/a11y-cua/reduced
#   → BLVU 85.3% / SU 99.2% (논문 84.6%/99.2%), keyboard d=8.0·nav d=2.6·tempo d=-1.8 ...

# ② 인간 대조: 에이전트 프리셋이 BLVU/SU 중 어디에 가까운가
python scripts/blvu/compare_human.py --run live-win-1                 # 라이브 과업 매칭
python scripts/blvu/compare_human.py --run matrix-win-1 --all-tasks   # 전체 인간 세션 대조
#   → baseline=SU 근접 / 제한 조합 전부=BLVU 근접 (연구 가설 직접 증거)
```
- `datasets/`는 gitignore. full 데이터셋(`berkeley-hci/A11y-CUA`, +mp4/wav)은 NVDA 발화 대조(주장 B)용.

## NVDA 발화 충실도 PoC (주장 B) — ✅ 자동 캡처로 측정 완료

목표: 우리 speech 채널 합성 발화가 **실제 NVDA 발화와 일치**함을 수치로 증명(role/name/state 일치율 + 순서 Kendall τ).
**실측 결과**: fixed = role/name/state **100%**·τ **+1.000**, broken = role/name **100%**·state 66.7%·τ **+1.000**. 상세: `docs/증명_지각채널_2026-07-14.md §3`.

### 셋업 (관리자 불필요, 완료됨)
- **포터블 NVDA**: `C:\Users\82108\nvda-portable\nvda.exe`
  (관리자 없어도 됨 — `nvda_<ver>.exe --create-portable-silent --portable-path=<dir> --minimal`. winget/시스템 설치는 관리자 필요.)
- **Speech Logger 애드온**: `nvda-portable\userConfig\addons\speechLogger\` (manifest lastTestedNVDAVersion을 2026.1.0으로 올려 호환 경고 회피)
- **우리 발화 시퀀스(기준)**: `scripts/blvu/nvda-capture.ts` → `docs/results/nvda-our-utterances-{fixed,broken}.json`
- **대조 하니스**: `scripts/blvu/nvda_compare.py` (이중언어 매핑 후 role/name/state + Kendall τ; `--self-test` ALL PASS)

### 완전 자동 캡처 (키 입력까지 자동)
`scripts/blvu/nvda-autocapture.ps1` — NVDA 조용히 실행 → 자동 로깅 → 전용 프로필 Chrome로 fixture 열기 → Tab 자동 전송 → 로그 슬라이스.
- Speech Logger가 `speech.speak`을 후킹 → **오디오 장치 없이도** 발화 텍스트 기록(NVDA는 실제 Korean oneCore 음성 사용, 이름까지 대조됨).
- **전제**: 로그인된 인터랙티브 데스크톱 세션(NVDA는 헤드리스 불가 — NvdaSpy도 동일). RDP/VNC 금지(접근성 API 원격 미전송).
- 실행(실행 정책 우회 불필요 — 스크립트블록으로 실행):
  ```powershell
  $env:PYTHONUTF8="1"; chcp 65001 > $null
  & ([scriptblock]::Create((Get-Content -Raw scripts/blvu/nvda-autocapture.ps1))) -Variant fixed -Tabs 5   # broken은 -Tabs 3
  python scripts/blvu/nvda_compare.py --ours docs/results/nvda-our-utterances-fixed.json --nvda .omx/state/nvda-poc/nvda-fixed.clean.log
  ```
  - **Tabs = 그 변형의 Tab 도달 컨트롤 수**(fixed 5 / broken 3) — 오버슛/wrap 방지.
  - 발화 0줄이면 모달·다른 창이 포커스를 가로챈 것 → 잔여 창 닫고 재실행.
- 부산물: broken의 구독·담기 **div버튼을 NVDA도 "클릭 가능"으로만 읽고 Tab/버튼으로 노출 안 함** → 우리 합성 broken 누락과 일치(장벽 이중 확인).
- (선택·최강) A11y-CUA full 데이터셋의 `system_audio.wav`(참가자 JAWS 실음성) STT 전사 → 동일 하니스로 대조.
