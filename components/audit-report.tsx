"use client";

import {
  Artifact,
  ArtifactAction,
  ArtifactActions,
  ArtifactContent,
  ArtifactHeader,
  ArtifactTitle,
} from "@/components/ai-elements/artifact";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  CheckCircle2Icon,
  ChevronDownIcon,
  ShieldCheckIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";
import type { ReportRecord } from "@/lib/agents/user/tools";

export type ReportSummary = {
  pass: number;
  fail: number;
  advisory: number;
  na: number;
};

export type ReportState =
  | { phase: "loading" }
  | { phase: "streaming"; violations: ReportRecord[]; summary?: ReportSummary }
  | { phase: "done"; violations: ReportRecord[]; summary?: ReportSummary };

// 우리 규칙엔 중요도가 없으므로 판정값(실패/권고)으로 표기
const verdictStyle: Record<string, string> = {
  실패: "bg-destructive/10 text-destructive border-destructive/20",
  권고: "bg-yellow-50 text-yellow-700 border-yellow-200",
  통과: "bg-green-50 text-green-700 border-green-200",
};

const IssueCard = ({ item }: { item: ReportRecord }) => {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="w-full text-left">
        <div className="rounded-lg border bg-background p-3 hover:bg-muted/40 transition-colors space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm">
              <span className="font-medium text-muted-foreground">페이지명: </span>
              {item.page_name}
            </p>
            <Badge
              variant="outline"
              className={cn("shrink-0", verdictStyle[item.verdict])}
            >
              {item.verdict}
            </Badge>
          </div>
          <p className="text-sm">
            <span className="text-muted-foreground truncate">URL: </span>
            {item.url}
          </p>
          <p className="text-sm">
            <span className="font-medium text-muted-foreground">
              검사항목:{" "}
            </span>
            {item.guideline}
          </p>
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm line-clamp-2">
              <span className="font-medium text-muted-foreground">
                오류유형:{" "}
              </span>
              {item.error_type}
            </p>
            <ChevronDownIcon
              className={cn(
                "size-4 shrink-0 text-muted-foreground transition-transform mt-0.5",
                open && "rotate-180",
              )}
            />
          </div>
        </div>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mx-1 mb-2 rounded-b-lg border border-t-0 bg-background px-4 py-3 space-y-3 text-sm">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground mb-1">
              문제점 및 개선 방안
            </p>
            <ul className="list-disc space-y-1 pl-5">
              {item.problem_and_solution.map((point, i) => (
                <li key={i} className="text-sm whitespace-pre-wrap">
                  {point}
                </li>
              ))}
            </ul>
          </div>
          {item.problematic_code && (
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground mb-1 flex items-center gap-1">
                <TriangleAlertIcon className="size-4 text-destructive" /> 문제
                코드
              </p>
              <pre className="rounded-md bg-destructive/5 border border-destructive/15 p-2 text-sm font-mono overflow-x-auto whitespace-pre-wrap break-all">
                {item.problematic_code}
              </pre>
            </div>
          )}
          {item.improved_code && (
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground mb-1 flex items-center gap-1">
                <CheckCircle2Icon className="size-4 text-green-600" /> 수정 코드
              </p>
              <pre className="rounded-md bg-green-50 border border-green-200 p-2 text-sm font-mono overflow-x-auto whitespace-pre-wrap break-all">
                {item.improved_code}
              </pre>
            </div>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
};

const ReportView = ({
  violations,
  summary,
  streaming = false,
}: {
  violations: ReportRecord[];
  summary?: ReportSummary;
  streaming?: boolean;
}) => {
  // summary가 있으면 전체 판정 분포, 없으면(구버전) violations에서 판정별로 집계
  const passCount = summary?.pass ?? 0;
  const failCount =
    summary?.fail ?? violations.filter((f) => f.verdict === "실패").length;
  const advisoryCount =
    summary?.advisory ?? violations.filter((f) => f.verdict === "권고").length;

  return (
    <div className="flex flex-col h-full">
      <div className="shrink-0 border-b bg-muted/30 px-5 py-4">
        <div className="flex items-center justify-between mb-3">
          <div>
            {streaming
              ? `${violations.length}건 분석 중…`
              : `실패·권고 ${violations.length}건 · 검사 요소 ${
                  passCount + failCount + advisoryCount
                }개`}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-lg bg-green-50 border border-green-200 px-3 py-2 text-center">
            <p className="text-lg font-bold text-green-700">{passCount}</p>
            <p className="text-sm text-green-600">통과</p>
          </div>
          <div className="rounded-lg bg-destructive/10 border border-destructive/20 px-3 py-2 text-center">
            <p className="text-lg font-bold text-destructive">{failCount}</p>
            <p className="text-sm text-destructive/70">실패</p>
          </div>
          <div className="rounded-lg bg-yellow-50 border border-yellow-200 px-3 py-2 text-center">
            <p className="text-lg font-bold text-yellow-700">{advisoryCount}</p>
            <p className="text-sm text-yellow-600">권고</p>
          </div>
        </div>
      </div>
      <div className="flex-1 overflow-auto px-4 py-3">
        <div className="space-y-1.5">
          {violations.map((item, i) => (
            <IssueCard
              key={`${item.guideline}-${item.error_type}-${i}`}
              item={item}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

const ReportSkeleton = () => (
  <div className="flex flex-col gap-4 p-4">
    {[80, 60, 90, 50, 70].map((w, i) => (
      <div key={i} className="space-y-2">
        <Skeleton className="h-4 rounded" style={{ width: `${w}%` }} />
        <Skeleton className="h-3 rounded w-1/3" />
        <Skeleton className="h-10 rounded w-full" />
      </div>
    ))}
  </div>
);

export const AuditReportArtifact = ({
  reportState,
  onClose,
}: {
  reportState: ReportState;
  onClose?: () => void;
}) => (
  <Artifact className="h-full rounded-none border-0 shadow-none">
    <ArtifactHeader>
      <div className="flex items-center gap-2">
        <ShieldCheckIcon className="size-4 text-muted-foreground" />
        <ArtifactTitle>접근성 감사 보고서</ArtifactTitle>
      </div>
      <ArtifactActions>
        <ArtifactAction tooltip="보고서 닫기" onClick={onClose}>
          <XIcon className="size-4" />
        </ArtifactAction>
      </ArtifactActions>
    </ArtifactHeader>

    <ArtifactContent className="p-0 overflow-hidden">
      {reportState.phase === "loading" ? (
        <ReportSkeleton />
      ) : reportState.phase === "streaming" ? (
        <ReportView
          violations={reportState.violations}
          summary={reportState.summary}
          streaming
        />
      ) : reportState.phase === "done" ? (
        <ReportView
          violations={reportState.violations}
          summary={reportState.summary}
        />
      ) : null}
    </ArtifactContent>
  </Artifact>
);
