## rule-content-architecture - 2026-07-12

### Resolved (Architect Review 2026-07-12)

- [x] 공용 UI 파일(chat.tsx, conversation.tsx, audit-report.tsx, chat-history.tsx)을 이번에 커밋할 것인가, 선임과 조율 후 커밋할 것인가? — **결정: 분리 커밋으로 이번에 커밋한다(Step 0-2 유지). push 후 선임에게 공용 UI 변경 커밋 해시를 공유하여 충돌 가능성 사전 고지.**
- [x] .gitignore의 .gstack/ 추가를 커밋할 것인가? — **결정: 커밋한다. chore 커밋으로 확정(Step 0-4, "선택" 표기 제거).**
- [x] dom_analyzer의 nativeKindOf/exclusionOf 로직도 향후 JSON.stringify 삽입 방식으로 파라미터화할 필요가 있는가? — **결정: 현 시점 보류 확정. RULES.md 6장에 "dom_analyzer 선별/제외는 코드 수정 필요 + SPEC2_NATIVE가 dom_analyzer 문자열 내 nativeKindOf와 이중 관리됨(동기화 주의)" 명시.**
- [x] JSON 로드 경로를 __dirname 기준으로 할 것인가, process.cwd() 기준으로 할 것인가? — **결정: process.cwd() 확정. Next 16 Turbopack에서 __dirname은 .next/server를 가리켜 크래시. 기존 코드베이스 패턴(tools.ts:42,231, annotations route:18)과 일치.**
