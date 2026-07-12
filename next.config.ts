import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // user 에이전트 실측 도구가 서버에서 Playwright(Chromium)를 직접 구동
  serverExternalPackages: ["playwright"],
  // 규칙 JSON은 fs.readFileSync로 런타임 로드(핫리로드)되므로 파일 트레이서가 자동 포함하지
  // 않는다. standalone 빌드로 전환해도 출력에 포함되도록 명시(예방적 하드닝).
  outputFileTracingIncludes: {
    "/api/**/*": ["./lib/agents/user/rules/data/*"],
  },
};

export default nextConfig;
