import React, { useEffect, useMemo, useRef } from "react";
import type { Result, Exam } from "../../../../types";
import { filterEvaluationSection } from "../archiveUtils";
import { isStudentSubmissionBlank } from "../archivePrintUtils";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ClassPerformanceDistribution } from "../ClassPerformanceDistribution";
import { hydrateMathInContainer } from "../../../../utils/mathRenderer";

interface PrintAIAnalysisProps {
  title: string;
  badge?: string;
  isOverall?: boolean;
  content: string;
  results: Result[];
  exam: Exam;
}

export const PrintAIAnalysis: React.FC<PrintAIAnalysisProps> = ({
  title,
  badge,
  isOverall = false,
  content,
  results,
  exam,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  const isTKA = useMemo(() => {
    const typeStr = (exam.config.examType || "").toLowerCase().trim();
    return typeStr === "tka" || typeStr.includes("tka");
  }, [exam.config.examType]);

  const sanitizedContent = useMemo(() => {
    if (!content) return "";
    const filtered = filterEvaluationSection(content, isTKA);
    return filtered.replace(
      /^(#{1,6}\s+LAPORAN\s+ANALISIS)\s+ANALISIS\b/gim,
      "$1",
    );
  }, [content, isTKA]);

  let splitAnalysis = { before: "", after: "", splitFound: false };
  if (sanitizedContent && isTKA) {
    const regex =
      /(?:^|\n)(#{1,6}\s+.*Evaluasi Nilai Rata-Rata Berdasarkan Standar Nasional.*|\*\*(?:Evaluasi Nilai Rata-Rata Berdasarkan Standar Nasional|Evaluasi Nilai Rata-Rata)\*\*:?)/i;
    const match = sanitizedContent.match(regex);

    if (match && match.index !== undefined) {
      splitAnalysis = {
        before: sanitizedContent.substring(0, match.index),
        after: sanitizedContent.substring(match.index),
        splitFound: true,
      };
    } else {
      splitAnalysis = { before: sanitizedContent, after: "", splitFound: false };
    }
  } else {
    splitAnalysis = { before: sanitizedContent, after: "", splitFound: false };
  }

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    try {
      hydrateMathInContainer(el);
    } catch {
      // Abaikan kesalahan non-kritis agar cetak tetap berjalan
    }
  }, [sanitizedContent]);

  const markdownComponents = useMemo<Components>(
    () => ({
      table: ({ node: _node, ...props }: React.HTMLAttributes<HTMLTableElement> & { node?: unknown }) => (
        <div className="my-4 rounded-lg border border-slate-300 overflow-hidden bg-white avoid-break-inside">
          <table
            className="w-full divide-y divide-slate-300 text-[9pt] text-left border-collapse"
            {...props}
          />
        </div>
      ),
      thead: ({ node: _node, ...props }: React.HTMLAttributes<HTMLTableSectionElement> & { node?: unknown }) => (
        <thead
          className="bg-slate-100 text-[8.5pt] font-bold text-slate-800 uppercase tracking-wider border-b border-slate-300"
          {...props}
        />
      ),
      th: ({ node: _node, ...props }: React.ThHTMLAttributes<HTMLTableCellElement> & { node?: unknown }) => (
        <th
          className="px-2.5 py-2 font-bold border border-slate-300 text-slate-900"
          {...props}
        />
      ),
      td: ({ node: _node, ...props }: React.TdHTMLAttributes<HTMLTableCellElement> & { node?: unknown }) => (
        <td
          className="px-2.5 py-2 border border-slate-300 align-top text-slate-800 leading-relaxed"
          {...props}
        />
      ),
      tr: ({ node: _node, ...props }: React.HTMLAttributes<HTMLTableRowElement> & { node?: unknown }) => (
        <tr className="avoid-break odd:bg-slate-50/40" {...props} />
      ),
      h1: ({ node: _node, ...props }: React.HTMLAttributes<HTMLHeadingElement> & { node?: unknown }) => (
        <h1
          className="break-after-avoid avoid-break-inside mt-5 mb-2.5 pb-1.5 border-b border-slate-300 font-black text-base text-slate-900"
          {...props}
        />
      ),
      h2: ({ node: _node, ...props }: React.HTMLAttributes<HTMLHeadingElement> & { node?: unknown }) => (
        <h2
          className="break-after-avoid avoid-break-inside mt-4 mb-2 border-l-4 border-indigo-600 pl-2.5 font-bold text-sm text-slate-900"
          {...props}
        />
      ),
      h3: ({ node: _node, ...props }: React.HTMLAttributes<HTMLHeadingElement> & { node?: unknown }) => (
        <h3
          className="break-after-avoid avoid-break-inside mt-3 mb-1.5 font-bold text-xs text-indigo-800"
          {...props}
        />
      ),
      h4: ({ node: _node, ...props }: React.HTMLAttributes<HTMLHeadingElement> & { node?: unknown }) => (
        <h4
          className="break-after-avoid avoid-break-inside mt-3 mb-1 font-bold text-xs text-slate-800"
          {...props}
        />
      ),
      blockquote: ({ node: _node, ...props }: React.HTMLAttributes<HTMLQuoteElement> & { node?: unknown }) => (
        <blockquote
          className="border-l-4 border-amber-500 bg-amber-50/70 text-slate-800 p-3 rounded-r-lg my-3 text-[9pt] avoid-break-inside"
          {...props}
        />
      ),
      p: ({ node, children, ...props }) => {
        const firstChild = node?.children?.[0];
        const isSubheading =
          node?.children?.length === 1 &&
          Boolean(firstChild && "tagName" in firstChild && firstChild.tagName === "strong");
        return (
          <p
            className={`avoid-break-inside mb-2 ${isSubheading ? "break-after-avoid font-bold" : ""}`}
            {...props}
          >
            {children}
          </p>
        );
      },
      ul: ({ node: _node, ...props }: React.HTMLAttributes<HTMLUListElement> & { node?: unknown }) => (
        <ul className="mb-3 pl-5 list-disc space-y-0.5" {...props} />
      ),
      ol: ({ node: _node, ...props }: React.HTMLAttributes<HTMLOListElement> & { node?: unknown }) => (
        <ol className="mb-3 pl-5 list-decimal space-y-0.5" {...props} />
      ),
      li: ({ node: _node, ...props }: React.LiHTMLAttributes<HTMLLIElement> & { node?: unknown }) => (
        <li className="avoid-break-inside pl-0.5" {...props} />
      ),
    }),
    [],
  );

  const renderDistribution = () => {
    if (results.length === 0) return null;
    return (
      <div
        data-print-distribution="true"
        className="my-3 p-2.5 rounded-xl border border-slate-300 bg-slate-50/50"
      >
        <div className="mb-2">
          <h4 className="font-bold text-xs text-slate-900 uppercase tracking-wide">
            Visualisasi Sebaran Performa ({title})
          </h4>
        </div>
        <ClassPerformanceDistribution
          results={results}
          kkm={exam.config.kkm}
          subject={exam.config.subject}
          printMode={true}
        />
      </div>
    );
  };

  const unattemptedCount = useMemo(
    () => results.filter((r) => isStudentSubmissionBlank(r, exam.questions)).length,
    [results, exam.questions],
  );
  const activeCount = Math.max(0, results.length - unattemptedCount);

  return (
    <div ref={containerRef} className="mb-6">
      {/* Header Badge matching ArchiveClassAnalysis */}
      <div className="mb-3 p-3 rounded-xl bg-slate-50 border border-slate-300 flex items-center justify-between gap-3 avoid-break-inside">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-sm">
            {isOverall ? "🌐" : "🏫"}
          </div>
          <div>
            <h3 className="font-extrabold text-sm text-slate-900 m-0">{title}</h3>
            <p className="text-[9pt] text-slate-600 m-0">
              {unattemptedCount > 0
                ? `Menganalisis hasil belajar ${activeCount} siswa mengerjakan (${unattemptedCount} siswa Tidak mengerjakan dihitung terpisah)`
                : `Menganalisis hasil belajar ${results.length} siswa terdaftar`}
            </p>
          </div>
        </div>
        {badge && (
          <span className="px-2.5 py-1 bg-indigo-50 text-indigo-800 border border-indigo-200 rounded-md text-[8.5pt] font-bold">
            {badge}
          </span>
        )}
      </div>

      {splitAnalysis.splitFound ? (
        <>
          <div
            key={`${sanitizedContent}-before`}
            className="prose prose-sm max-w-none text-slate-800 print-question-text"
          >
            <div className="markdown-body">
              <Markdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                {splitAnalysis.before}
              </Markdown>
            </div>
          </div>
          {renderDistribution()}
          {splitAnalysis.after && (
            <div
              key={`${sanitizedContent}-after`}
              className="prose prose-sm max-w-none text-slate-800 print-question-text mt-3"
            >
              <div className="markdown-body">
                <Markdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                  {splitAnalysis.after}
                </Markdown>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          {renderDistribution()}
          <div
            key={sanitizedContent}
            className="prose prose-sm max-w-none text-slate-800 print-question-text mt-3"
          >
            <div className="markdown-body">
              <Markdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                {sanitizedContent}
              </Markdown>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
