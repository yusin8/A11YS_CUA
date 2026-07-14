import { describe, expect, test } from "bun:test";
import { synthesizeUtterance } from "../../lib/blvu_sim/speech";
import { PRESETS, configLabel, resolvePreset } from "../../lib/blvu_sim/config";
import { expectedBlvuSuccess, getTask } from "../../lib/blvu_sim/tasks";

describe("synthesizeUtterance", () => {
  test("버튼: 이름 + 역할", () => {
    const result = synthesizeUtterance({ role: "button", name: "구독", states: [], value: null, level: null });
    expect(result.utterance).toBe("구독, 버튼");
    expect(result.onDocument).toBe(false);
  });

  test("빈 편집창: 값 빈칸 표기", () => {
    const result = synthesizeUtterance({ role: "textbox", name: "이메일", states: ["required"], value: "", level: null });
    expect(result.utterance).toBe("이메일, 편집창, 필수, 빈칸");
  });

  test("체크박스 선택 안 됨 상태", () => {
    const result = synthesizeUtterance({ role: "checkbox", name: "할인 상품만 보기", states: ["unchecked"], value: null, level: null });
    expect(result.utterance).toBe("할인 상품만 보기, 체크박스, 선택 안 됨");
  });

  test("문서 포커스(요소 없음)", () => {
    const result = synthesizeUtterance({ role: "document", name: "미니샵", states: [], value: null, level: null });
    expect(result.onDocument).toBe(true);
    expect(result.utterance).toContain("문서");
  });

  test("제목 레벨", () => {
    const result = synthesizeUtterance({ role: "heading", name: "상품", states: [], value: null, level: 2 });
    expect(result.utterance).toBe("상품, 제목, 레벨 2");
  });
});

describe("config presets", () => {
  test("누적 프리셋 6종 존재", () => {
    expect(Object.keys(PRESETS)).toEqual(["baseline", "sr-cua", "tree", "speech", "speech-b", "speech-bv"]);
  });

  test("baseline은 아무 제한 없음, speech-bv는 전부 켜짐", () => {
    expect(resolvePreset("baseline")).toEqual({ perception: "full", keyboardOnly: false, belief: false, verifier: false });
    expect(resolvePreset("speech-bv")).toEqual({ perception: "speech", keyboardOnly: true, belief: true, verifier: true });
  });

  test("라벨 형식", () => {
    expect(configLabel(resolvePreset("baseline"))).toBe("full");
    expect(configLabel(resolvePreset("speech-bv"))).toBe("speech+K+B+V");
  });

  test("알 수 없는 프리셋은 에러", () => {
    expect(() => resolvePreset("nope")).toThrow(/Unknown preset/);
  });
});

describe("측정 ground truth", () => {
  test("fixture: fixed=성공, broken=실패 / live: 데이터셋 인간 결과", () => {
    const fixture = getTask("subscribe");
    expect(expectedBlvuSuccess(fixture, "fixed")).toBe(true);
    expect(expectedBlvuSuccess(fixture, "broken")).toBe(false);
    const live = getTask("a11ycua-7-form");
    expect(live.kind).toBe("live");
    expect(expectedBlvuSuccess(live, "live")).toBe(true);
  });
});
