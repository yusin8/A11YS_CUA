import { readFile } from "node:fs/promises";
import path from "node:path";

// 진단 중 .annotations/{key}.png 로 저장된 주석 스크린샷을 서빙한다.
// (프로덕션 next start는 런타임에 public/에 쓴 파일을 서빙하지 않으므로 API로 제공)
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key } = await params;
  if (!/^[A-Za-z0-9_-]+$/.test(key)) {
    return new Response("Invalid key", { status: 400 });
  }

  const base = path.resolve(process.cwd(), ".annotations");
  const file = path.resolve(base, `${key}.png`);
  // 경로 이탈 방지 (디렉터리 밖 접근 차단)
  if (file !== path.join(base, `${key}.png`)) {
    return new Response("Invalid key", { status: 400 });
  }

  try {
    const buf = await readFile(file);
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
