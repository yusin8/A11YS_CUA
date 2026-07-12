/**
 * 규칙 데이터 배포 전 검증 게이트 — 운영 업데이트 절차의 첫 관문.
 * 4개 JSON을 zod 스키마로 전수 검증 + 현재 버전 출력 + check2 목록과
 * dom_analyzer(nativeKindOf) 반환값의 이중 관리 동기화 여부를 경고한다.
 *
 * 실행: npm run rules:check   (bun scripts/rules-check.ts)
 * 정상=exit 0, 검증 실패=exit 1(파일·필드 명시).
 */
import fs from "node:fs";
import path from "node:path";
import {
  getKeyboardRules, getRulesVersion, getCheck2Params, getCheck4Params, getMethodLabels,
} from "../lib/agents/user/rules/keyboard_rules";

let ok = true;
const fail = (msg: string) => { console.error(`✗ ${msg}`); ok = false; };

// 1) zod 전수 검증 (로더가 스키마 위반 시 throw — 파일·필드 명시)
try {
  const rules = getKeyboardRules();
  const p2 = getCheck2Params();
  const p4 = getCheck4Params();
  const labels = getMethodLabels();
  console.log(`✓ keyboard-rules.json — 규칙 ${rules.length}개 · 버전 ${getRulesVersion()}`);
  console.log(`✓ check2-params.json — 네이티브 대화형 ${p2.nativeInteractiveKinds.length}종`);
  console.log(`✓ check4-params.json — 임계값 ${Object.keys(p4).length}개 (contrastMin=${p4.contrastMin}, scaleChangeMin=${p4.scaleChangeMin})`);
  console.log(`✓ method-labels.json — 방식 라벨 ${Object.keys(labels).length}종`);

  // 2) 이중 관리 동기화 경고: check2 목록이 dom_analyzer 문자열의 nativeKindOf 반환값과 일치하는가
  const domSrc = fs.readFileSync(
    path.resolve(process.cwd(), "lib/agents/user/crawler/dom_analyzer.ts"), "utf-8"
  );
  const missing = p2.nativeInteractiveKinds.filter((kind) => !domSrc.includes(`"${kind}"`));
  if (missing.length) {
    console.warn(`⚠️ check2-params.json의 다음 종류가 dom_analyzer.ts nativeKindOf에 없음(동기화 확인 필요): ${missing.join(", ")}`);
    console.warn(`   — 대상 선별 목록과 판정 목록이 어긋나면 오탐/누락이 생깁니다. RULES.md 6장 참조.`);
  } else {
    console.log(`✓ check2 목록 ↔ dom_analyzer nativeKindOf 동기화 확인`);
  }
} catch (err) {
  fail((err as Error).message);
}

if (ok) { console.log("\nrules:check 통과 — 배포 가능"); process.exit(0); }
console.error("\nrules:check 실패 — 위 오류를 수정 후 다시 실행하세요.");
process.exit(1);
