import React, { useRef, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Exam, Question, TeacherProfile, ChartData } from "../../../../types";
import { XMarkIcon, PrinterIcon, CheckCircleIcon } from "../../../Icons";
import { Columns2, List, Shrink } from "lucide-react";
import { sanitizeHtml, parseList, isAnswerMatch } from "../../examUtils";
import { renderMathInHtml } from "../../../../utils/mathRenderer";
import { getSafeImageUrl } from "../../../../utils/mediaWhitelist";
import { FormalPrintDocHeader } from "../../FormalPrintDocHeader";
import { formatIndonesianDisplayDate } from "../../../../utils/timezoneUtils";
import {
  getPrintDensityMetrics,
  shouldRenderTwoColumns,
} from "../../printDocumentUtils";
import { storageService } from "../../../../services/storage";
import { Scene3DViewer } from "../../../Scene3DViewer";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  LabelList,
} from "recharts";
import { CartesianChart } from "../../../charts/CartesianChart";
import { VennChart } from "../../../charts/VennChart";
import { RelationChart } from "../../../charts/RelationChart";

const CHART_COLORS = [
  "#2563eb", // blue-600
  "#059669", // emerald-600
  "#d97706", // amber-600
  "#dc2626", // red-600
  "#7c3aed", // violet-600
  "#0891b2", // cyan-600
];

interface PrintChartRendererProps {
  data: ChartData;
}

const PrintChartRenderer: React.FC<PrintChartRendererProps> = ({ data }) => {
  const { type, title, labels = [], datasets = [] } = data;

  const chartData = React.useMemo(() => {
    return labels.map((label, index) => {
      const entry: Record<string, any> = { name: label };
      datasets.forEach((dataset) => {
        entry[dataset.label || "Data"] = Number(dataset.data[index]) || 0;
      });
      return entry;
    });
  }, [labels, datasets]);

  const pieData = React.useMemo(() => {
    if (type !== "pie") return [];
    return labels.map((label, index) => ({
      name: label,
      value: Number(datasets[0]?.data[index]) || 0,
    }));
  }, [type, labels, datasets]);

  const { yTicks, yDomain } = React.useMemo(() => {
    let max = 0;
    datasets.forEach((d) => {
      d.data.forEach((v) => {
        const num = Number(v);
        if (!isNaN(num) && num > max) max = num;
      });
    });
    if (max === 0) return { yTicks: undefined, yDomain: undefined };

    let interval = 5;
    if (max > 50 && max <= 100) interval = 10;
    else if (max > 100 && max <= 500) interval = 50;
    else if (max > 500) interval = 100;

    const ticks: number[] = [];
    const maxTick = Math.ceil(max / interval) * interval;
    for (let i = 0; i <= maxTick; i += interval) {
      ticks.push(i);
    }
    return { yTicks: ticks, yDomain: [0, maxTick] as [number, number] };
  }, [datasets]);

  const legendItems = React.useMemo(() => {
    if (type === "venn" || type === "relation" || type === "cartesian") {
      return [];
    }
    if (type === "pie") {
      return labels.map((label, index) => {
        const val = datasets[0]?.data[index] ?? 0;
        return {
          value: `${label} (${val})`,
          color: CHART_COLORS[index % CHART_COLORS.length],
        };
      });
    } else {
      return datasets.map((dataset, index) => ({
        value: dataset.label || "Data",
        color:
          dataset.backgroundColor?.[0] ||
          dataset.borderColor?.[0] ||
          CHART_COLORS[index % CHART_COLORS.length],
      }));
    }
  }, [type, labels, datasets]);

  const renderContent = () => {
    switch (type) {
      case "bar":
        return (
          <BarChart
            width={400}
            height={190}
            data={chartData}
            margin={{ top: 10, right: 15, left: -15, bottom: 20 }}
            barCategoryGap="20%"
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" opacity={0.7} />
            <XAxis
              dataKey="name"
              tick={{ fontSize: 10, fill: "#334155", fontWeight: 700 }}
              axisLine={{ stroke: "#64748b", strokeWidth: 1.2 }}
              tickLine={{ stroke: "#64748b" }}
              interval={0}
              angle={chartData.some(d => String(d.name).length > 6) ? -35 : 0}
              textAnchor={chartData.some(d => String(d.name).length > 6) ? "end" : "middle"}
              height={chartData.some(d => String(d.name).length > 6) ? 45 : 30}
              tickMargin={5}
            />
            <YAxis
              tick={{ fontSize: 10, fill: "#334155", fontWeight: 600 }}
              axisLine={{ stroke: "#64748b", strokeWidth: 1.2 }}
              tickLine={{ stroke: "#64748b" }}
              ticks={yTicks}
              domain={yDomain}
              width={35}
              tickMargin={4}
            />
            {datasets.map((dataset, index) => (
              <Bar
                key={dataset.label || index}
                dataKey={dataset.label || "Data"}
                fill={
                  dataset.backgroundColor?.[0] ||
                  CHART_COLORS[index % CHART_COLORS.length]
                }
                maxBarSize={45}
                isAnimationActive={false}
              >
                <LabelList
                  dataKey={dataset.label || "Data"}
                  position="top"
                  fill="#1e293b"
                  fontSize={10}
                  fontWeight={800}
                  offset={5}
                />
              </Bar>
            ))}
          </BarChart>
        );

      case "line":
        return (
          <LineChart
            width={400}
            height={190}
            data={chartData}
            margin={{ top: 10, right: 15, left: -15, bottom: 20 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" opacity={0.7} />
            <XAxis
              dataKey="name"
              tick={{ fontSize: 10, fill: "#334155", fontWeight: 700 }}
              axisLine={{ stroke: "#64748b", strokeWidth: 1.2 }}
              tickLine={{ stroke: "#64748b" }}
              interval={0}
              angle={chartData.some(d => String(d.name).length > 6) ? -35 : 0}
              textAnchor={chartData.some(d => String(d.name).length > 6) ? "end" : "middle"}
              height={chartData.some(d => String(d.name).length > 6) ? 45 : 30}
              tickMargin={5}
            />
            <YAxis
              tick={{ fontSize: 10, fill: "#334155", fontWeight: 600 }}
              axisLine={{ stroke: "#64748b", strokeWidth: 1.2 }}
              tickLine={{ stroke: "#64748b" }}
              ticks={yTicks}
              domain={yDomain}
              width={35}
              tickMargin={4}
            />
            {datasets.map((dataset, index) => (
              <Line
                key={dataset.label || index}
                type="monotone"
                dataKey={dataset.label || "Data"}
                stroke={
                  dataset.borderColor?.[0] ||
                  CHART_COLORS[index % CHART_COLORS.length]
                }
                strokeWidth={3}
                dot={{ r: 4, strokeWidth: 1.5, fill: "#fff" }}
                isAnimationActive={false}
              >
                <LabelList
                  dataKey={dataset.label || "Data"}
                  position="top"
                  fill="#1e293b"
                  fontSize={10}
                  fontWeight={800}
                  offset={8}
                />
              </Line>
            ))}
          </LineChart>
        );

      case "pie":
        return (
          <PieChart width={400} height={190} margin={{ top: 5, right: 5, left: 5, bottom: 5 }}>
            <Pie
              data={pieData}
              cx="50%"
              cy="50%"
              outerRadius={65}
              innerRadius={25}
              paddingAngle={3}
              fill="#8884d8"
              dataKey="value"
              isAnimationActive={false}
              label={({ name, percent }: any) =>
                percent && percent > 0 ? `${name} (${(percent * 100).toFixed(0)}%)` : ""
              }
            >
              {pieData.map((_, index) => (
                <Cell
                  key={`cell-${index}`}
                  fill={CHART_COLORS[index % CHART_COLORS.length]}
                  stroke="#fff"
                  strokeWidth={1}
                />
              ))}
            </Pie>
          </PieChart>
        );

      case "cartesian":
        return <CartesianChart data={data} className="w-full max-w-[360px] mx-auto" isLightbox={true} />;

      case "venn":
        return <VennChart data={data} />;

      case "relation":
        return <RelationChart data={data} />;

      default:
        return null;
    }
  };

  return (
    <div className="print-chart-container my-3 mx-auto w-full max-w-[420px] p-2.5 bg-white border border-slate-300 rounded-lg shadow-none flex flex-col items-center break-inside-avoid">
      {title && (
        <h4 className="text-center font-bold text-xs sm:text-sm text-slate-800 mb-1 leading-tight">
          {title}
        </h4>
      )}
      <div className="w-full flex justify-center items-center overflow-hidden">
        {renderContent()}
      </div>
      {legendItems.length > 0 && (
        <div className="mt-1 flex flex-wrap justify-center items-center gap-x-3 gap-y-1 text-[10px] font-semibold text-slate-700">
          {legendItems.map((item, index) => (
            <div key={index} className="flex items-center gap-1">
              <span
                className="w-2.5 h-2.5 rounded-full inline-block"
                style={{ backgroundColor: item.color }}
              />
              <span>{item.value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

interface PrintKunciJawabanModalProps {
  isOpen: boolean;
  onClose: () => void;
  exam: Exam | null;
  teacherProfile?: TeacherProfile;
}

export const PrintKunciJawabanModal: React.FC<PrintKunciJawabanModalProps> = ({
  isOpen,
  onClose,
  exam,
  teacherProfile,
}) => {
  const printContainerRef = useRef<HTMLDivElement>(null);
  const [isTwoColOptions, setIsTwoColOptions] = useState(true);
  const [isCompactPaper, setIsCompactPaper] = useState(false);
  const [headerMode, setHeaderMode] = useState<"default" | "kop">("default");
  const [prevExamCode, setPrevExamCode] = useState(exam?.code);
  if (exam?.code !== prevExamCode) {
    setPrevExamCode(exam?.code);
    setHeaderMode("default");
    setIsTwoColOptions(true);
    setIsCompactPaper(false);
  }
  const [fetchedProfile, setFetchedProfile] = useState<TeacherProfile | null>(null);

  useEffect(() => {
    let isMounted = true;
    if (isOpen && !teacherProfile) {
      storageService.getCurrentUser().then((u) => {
        if (isMounted && u) setFetchedProfile(u);
      });
    }
    return () => {
      isMounted = false;
    };
  }, [isOpen, teacherProfile]);

  const profile = teacherProfile || fetchedProfile;

  const formatQuestionType = (type?: string) => {
    switch (type) {
      case "MULTIPLE_CHOICE":
        return "Pilihan Ganda";
      case "COMPLEX_MULTIPLE_CHOICE":
        return "PG Kompleks";
      case "TRUE_FALSE":
        return "Benar / Salah";
      case "MATCHING":
        return "Menjodohkan";
      case "ESSAY":
        return "Uraian";
      case "FILL_IN_THE_BLANK":
        return "Isian Singkat";
      case "INFO":
        return "Informasi";
      default:
        return type || "Pilihan Ganda";
    }
  };

  const isInfoItem = (q: any): boolean => {
    if (!q) return false;
    const t = (q.questionType || q.type || "").toString().trim().toUpperCase();
    return t === "INFO" || t === "KETERANGAN" || t === "INFORMASI";
  };

  const renderFormattedHtml = (rawHtml: string) => {
    if (!rawHtml) return "";
    const sanitized = sanitizeHtml(rawHtml, { forPrint: true });
    return renderMathInHtml(sanitized);
  };

  const isCorrectMCOption = (q: Question, opt: string, index: number): boolean => {
    const ans = String(q.correctAnswer || "").trim();
    if (!ans) return false;
    const letter = String.fromCharCode(65 + index);
    if (ans.toUpperCase() === letter) return true;
    if (ans.toUpperCase().startsWith(`${letter}.`) || ans.toUpperCase().startsWith(`${letter})`)) return true;
    if (ans === String(index)) return true;
    if (isAnswerMatch(ans, opt, q.questionType, q.options)) return true;
    const strip = (s: string) => s.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
    const cleanAns = strip(ans);
    const cleanOpt = strip(opt);
    if (cleanAns.length > 0 && cleanAns === cleanOpt) return true;
    return false;
  };

  const isCorrectCMCOption = (q: Question, opt: string, index: number): boolean => {
    if (!q.correctAnswer) return false;
    const letter = String.fromCharCode(65 + index);
    const answers = parseList(q.correctAnswer, q.options);
    if (answers.length === 0) {
      const rawAns = String(q.correctAnswer).trim();
      if (rawAns.toUpperCase().includes(letter)) return true;
    }
    return answers.some((a) => {
      const cleanA = String(a).trim();
      if (cleanA.toUpperCase() === letter) return true;
      if (cleanA === String(index)) return true;
      if (cleanA.toUpperCase().startsWith(`${letter}.`) || cleanA.toUpperCase().startsWith(`${letter})`)) return true;
      if (isAnswerMatch(cleanA, opt, q.questionType, q.options)) return true;
      const strip = (s: string) => s.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
      if (strip(cleanA).length > 0 && strip(cleanA) === strip(opt)) return true;
      return false;
    });
  };

  const getTrueFalseRows = (q: Question) => {
    let rows = q.trueFalseRows || (q as any).true_false_rows;
    if ((!rows || rows.length === 0) && q.correctAnswer) {
      try {
        const parsed = typeof q.correctAnswer === "string" ? JSON.parse(q.correctAnswer) : q.correctAnswer;
        if (Array.isArray(parsed)) rows = parsed;
      } catch {
        /* ignore */
      }
    }
    const categoryLabels = q.categoryLabels || (q as any).category_labels;
    const firstLabel = categoryLabels && categoryLabels[0] ? String(categoryLabels[0]).toLowerCase() : "benar";
    return (rows || []).map((row: any) => {
      const rawAns = row.answer;
      const strAns = String(rawAns).toLowerCase().trim();
      const isTrue =
        rawAns === true ||
        strAns === "true" ||
        strAns === "1" ||
        strAns === "benar" ||
        strAns === "ya" ||
        strAns === "sesuai" ||
        strAns === "fakta" ||
        strAns === "setuju" ||
        strAns === firstLabel;
      return {
        text: row.text || "",
        answer: isTrue,
      };
    });
  };

  const getMatchingPairs = (q: Question) => {
    let pairs = q.matchingPairs || (q as any).matching_pairs;
    if ((!pairs || pairs.length === 0) && q.correctAnswer) {
      try {
        const parsed = typeof q.correctAnswer === "string" ? JSON.parse(q.correctAnswer) : q.correctAnswer;
        if (Array.isArray(parsed)) pairs = parsed;
      } catch {
        /* ignore */
      }
    }
    return pairs || [];
  };

  const getExplanation = (q: Question): string => {
    return (
      q.explanation ||
      (q as any).solution ||
      (q as any).pembahasan ||
      q.solutionSteps ||
      (q as any).solution_steps ||
      ""
    );
  };

  // Ringkasan kunci jawaban singkat untuk tabel matriks
  const getShortAnswerSummary = (q: Question): string => {
    if (q.questionType === "MULTIPLE_CHOICE") {
      if (q.options) {
        const idx = q.options.findIndex((opt, i) => isCorrectMCOption(q, opt, i));
        if (idx >= 0) return String.fromCharCode(65 + idx);
      }
      return String(q.correctAnswer || "-").replace(/<[^>]*>/g, "").trim();
    }
    if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
      if (q.options) {
        const letters = q.options
          .map((opt, i) => (isCorrectCMCOption(q, opt, i) ? String.fromCharCode(65 + i) : null))
          .filter(Boolean);
        if (letters.length > 0) return letters.join(", ");
      }
      const parsed = parseList(q.correctAnswer, q.options);
      return parsed.length > 0 ? parsed.join(", ") : String(q.correctAnswer || "-");
    }
    if (q.questionType === "TRUE_FALSE") {
      const rows = getTrueFalseRows(q);
      const tLabel = (q.categoryLabels && q.categoryLabels[0]) || "B";
      const fLabel = (q.categoryLabels && q.categoryLabels[1]) || "S";
      return rows.map((r, i) => `${i + 1}:${r.answer ? tLabel : fLabel}`).join(" | ");
    }
    if (q.questionType === "MATCHING") {
      const pairs = getMatchingPairs(q);
      return pairs.map((_, i) => `${i + 1}→${String.fromCharCode(65 + i)}`).join(", ");
    }
    return String(q.correctAnswer || (q as any).correct_answer || "-").replace(/<[^>]*>/g, "").trim();
  };

  useEffect(() => {
    if (isOpen) {
      const styleId = "print-kunci-style";
      const existing = document.getElementById(styleId);
      if (existing) existing.remove();

      const density = getPrintDensityMetrics(isCompactPaper);
      const style = document.createElement("style");
      style.id = styleId;
      style.innerHTML = `
        @media print {
          @page {
            size: A4 portrait;
            margin: ${density.pageMarginCss};
          }

          /* Reset html & body to allow natural multi-page pagination */
          html, body {
            width: 100% !important;
            height: auto !important;
            min-height: 100% !important;
            overflow: visible !important;
            position: static !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #000000 !important;
            font-size: ${density.printFontPt}pt !important;
            line-height: ${density.lineHeight} !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          /* Hide everything in the body except the dedicated print portal */
          body > :not(#print-portal-root) {
            display: none !important;
          }

          /* Dedicated print portal root must be static and unconstrained */
          #print-portal-root {
            position: static !important;
            display: block !important;
            width: 100% !important;
            height: auto !important;
            min-height: auto !important;
            overflow: visible !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #000000 !important;
            z-index: auto !important;
          }

          .no-print {
            display: none !important;
          }

          .print-kunci-modal-wrapper {
            position: static !important;
            inset: auto !important;
            display: block !important;
            width: 100% !important;
            height: auto !important;
            min-height: auto !important;
            overflow: visible !important;
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
            box-shadow: none !important;
            z-index: auto !important;
          }

          .print-kunci-content {
            position: static !important;
            width: 100% !important;
            max-width: 100% !important;
            height: auto !important;
            overflow: visible !important;
            display: block !important;
            padding: 0 !important;
            margin: 0 !important;
            background: #ffffff !important;
            color: #000000 !important;
            box-shadow: none !important;
            font-size: ${density.printFontPt}pt !important;
            line-height: ${density.lineHeight} !important;
          }

          .print-kunci-header {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            break-after: avoid !important;
            page-break-after: avoid !important;
            margin-bottom: 8px !important;
            padding-bottom: 4px !important;
          }

          .print-kunci-section-title {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            break-after: avoid !important;
            page-break-after: avoid !important;
          }

          .print-kunci-summary-table thead {
            display: table-header-group !important;
          }

          .print-kunci-summary-table tr {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }

          .math-visual {
            font-size: 1em !important;
            vertical-align: baseline !important;
            line-height: normal !important;
          }
          .katex {
            font-size: 1.10em !important;
            line-height: 1.2 !important;
            text-indent: 0 !important;
            text-rendering: auto !important;
          }
          .katex .katex {
            font-size: 1em !important;
          }
          .katex .msupsub .katex-sizing.reset-size6.size3,
          .katex .msupsub .sizing.reset-size6.size3,
          .katex .op-limits .katex-sizing.reset-size6.size3,
          .katex .op-limits .sizing.reset-size6.size3,
          .katex .katex-sizing.reset-size6.size3,
          .katex .sizing.reset-size6.size3 {
            font-size: 0.68em !important;
          }
          .katex .msupsub .katex-sizing.reset-size6.size1,
          .katex .msupsub .sizing.reset-size6.size1,
          .katex .op-limits .katex-sizing.reset-size6.size1,
          .katex .op-limits .sizing.reset-size6.size1,
          .katex .sqrt .root .katex-sizing.reset-size6.size3,
          .katex .sqrt .root .sizing.reset-size6.size3,
          .katex .sqrt .root .katex-sizing.reset-size6.size1,
          .katex .sqrt .root .sizing.reset-size6.size1,
          .katex .katex-sizing.reset-size6.size1,
          .katex .sizing.reset-size6.size1 {
            font-size: 0.54em !important;
          }
          .katex-display {
            margin: 0.2em 0 !important;
          }
          .print-kunci-content .geometry-shape {
            display: block !important;
            max-width: 250px !important;
            width: auto !important;
            margin: 0.35rem auto !important;
            text-align: center !important;
          }
          .print-kunci-content .geometry-shape svg {
            display: block !important;
            margin: 0 auto !important;
            max-width: 250px !important;
            max-height: 180px !important;
            width: auto !important;
            height: auto !important;
          }
          /* Uniform School Letterhead Print Styling (Calibrated to match Screen Preview) */
          .school-letterhead-root {
            width: 100% !important;
            margin-bottom: 0 !important;
          }
          .school-letterhead-root .school-letterhead-logo-container {
            width: 46pt !important;
            height: 46pt !important;
            max-width: 46pt !important;
            max-height: 46pt !important;
            flex-shrink: 0 !important;
            display: flex !important;
            align-items: center !important;
            justify-content: center !important;
          }
          .school-letterhead-root img.school-letterhead-logo,
          .school-letterhead-root .school-letterhead-logo {
            max-width: 45pt !important;
            max-height: 45pt !important;
            width: auto !important;
            height: auto !important;
            object-fit: contain !important;
            margin: 0 auto !important;
          }
          .school-letterhead-root .kop-aksara-pemda,
          .school-letterhead-root .kop-aksara-dinas {
            font-size: 8pt !important;
            line-height: 1.25 !important;
          }
          .school-letterhead-root .kop-text-pemda {
            font-size: 8.5pt !important;
            font-weight: 800 !important;
            line-height: 1.25 !important;
            margin-bottom: 0.5pt !important;
          }
          .school-letterhead-root .kop-text-dinas {
            font-size: 9pt !important;
            font-weight: 800 !important;
            line-height: 1.25 !important;
            margin-bottom: 0.5pt !important;
          }
          .school-letterhead-root .kop-aksara-sekolah {
            font-size: 9.25pt !important;
            line-height: 1.25 !important;
          }
          .school-letterhead-root .kop-text-sekolah {
            font-size: 10.5pt !important;
            font-weight: 900 !important;
            letter-spacing: 0.4px !important;
            line-height: 1.25 !important;
            margin-bottom: 1.5pt !important;
          }
          .school-letterhead-root .kop-aksara-alamat {
            font-size: 7.5pt !important;
            line-height: 1.2 !important;
          }
          .school-letterhead-root .kop-text-alamat {
            font-size: 7.5pt !important;
            line-height: 1.25 !important;
            color: #000000 !important;
          }
          .school-letterhead-root .kop-text-kontak {
            font-size: 7pt !important;
            line-height: 1.2 !important;
            color: #1e293b !important;
          }
          .school-letterhead-root .letterhead-divider-double {
            border-top: 2pt solid #000000 !important;
            border-bottom: 0.75pt solid #000000 !important;
            height: 2.5pt !important;
            background: transparent !important;
            box-sizing: content-box !important;
            margin: 3pt 0 5pt 0 !important;
            padding: 0 !important;
          }

          /* Formal Title & Identity Block in Print */
          .formal-title-container {
            margin: 2pt 0 4pt 0 !important;
          }
          .formal-title-eval {
            font-size: 9.75pt !important;
            font-weight: 800 !important;
            line-height: 1.3 !important;
          }
          .formal-title-year {
            font-size: 8.5pt !important;
            font-weight: 700 !important;
            line-height: 1.3 !important;
          }
          .formal-title-doc {
            font-size: 10.25pt !important;
            font-weight: 900 !important;
            line-height: 1.3 !important;
          }
          .formal-id-block {
            font-size: 8.5pt !important;
            line-height: 1.35 !important;
            max-width: 440px !important;
            margin: 3pt auto 6pt auto !important;
          }
          .formal-id-row {
            margin-bottom: 1pt !important;
          }
          .print-kunci-content img:not(.school-letterhead-root *) {
            max-width: min(100%, 340px) !important;
            width: auto !important;
            max-height: 230px !important;
            height: auto !important;
            object-fit: contain !important;
            display: block !important;
            margin: 6px auto !important;
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          .print-kunci-content svg:not(.katex *):not(.lucide):not(.geometry-shape *):not(.geometry-shape):not(.school-letterhead-root *):not(.recharts-wrapper *):not([data-scene3d-viewer] *):not([data-chart-renderer] *) {
            max-width: min(100%, 460px) !important;
            width: auto !important;
            max-height: 310px !important;
            height: auto !important;
            object-fit: contain !important;
            display: block !important;
            margin: 6px auto !important;
            padding: 3px !important;
            background-color: #ffffff !important;
            border: 1px solid #e2e8f0 !important;
            border-radius: 6px !important;
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          .print-kunci-content .option-content img:not(.school-letterhead-root *),
          .print-kunci-content .option-content svg:not(.katex *):not(.lucide):not(.geometry-shape *):not(.geometry-shape):not(.school-letterhead-root *):not(.recharts-wrapper *):not([data-scene3d-viewer] *):not([data-chart-renderer] *) {
            max-width: min(100%, 220px) !important;
            max-height: 150px !important;
            margin: 3px 0 !important;
          }
          .print-chart-container {
            width: 100% !important;
            max-width: 400px !important;
            max-height: 230px !important;
            margin: 6px auto !important;
            padding: 4px 6px !important;
            border: 1px solid #94a3b8 !important;
            border-radius: 6px !important;
            background: #ffffff !important;
            display: flex !important;
            flex-direction: column !important;
            align-items: center !important;
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            box-shadow: none !important;
            overflow: hidden !important;
          }
          .print-chart-container svg {
            display: block !important;
            margin: 0 auto !important;
            max-width: 100% !important;
            height: auto !important;
            max-height: 190px !important;
            overflow: hidden !important;
          }
          .print-kunci-content .table-responsive-wrapper {
            border: none !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            overflow: visible !important;
            margin: 4pt 0 !important;
            padding: 0 !important;
            max-width: 100% !important;
          }
          .print-kunci-content .print-table-scroll {
            overflow: visible !important;
            max-width: 100% !important;
          }
          .print-kunci-content table:not(.default-identity-table) {
            width: 100% !important;
            max-width: 100% !important;
            border-collapse: collapse !important;
            border-spacing: 0 !important;
            table-layout: auto !important;
            word-break: normal !important;
            overflow-wrap: break-word !important;
            border: 1px solid #000000 !important;
          }
          .print-kunci-content table:not(.default-identity-table) th,
          .print-kunci-content table:not(.default-identity-table) td {
            border: 1px solid #000000 !important;
            padding: 4px 7px !important;
            vertical-align: top !important;
            color: #000000 !important;
          }
          .print-kunci-content table:not(.default-identity-table) th,
          .print-kunci-content table:not(.default-identity-table) thead th {
            background-color: #f1f5f9 !important;
            font-weight: 700 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .print-kunci-content table.default-identity-table {
            width: 100% !important;
            border-collapse: collapse !important;
            border: none !important;
            border-top: 1px solid #000000 !important;
          }
          .print-kunci-content table.default-identity-table td {
            border: none !important;
            padding: 2px 6px 2px 0 !important;
            vertical-align: top !important;
            color: #000000 !important;
            background: transparent !important;
          }
          .page-break-before {
            break-before: page !important;
            page-break-before: always !important;
          }
          .avoid-break {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          .print-border-black {
            border-color: #000 !important;
          }
        }

        /* Screen Preview Rules for Print Kunci Modal Container */
        .school-letterhead-root img,
        .school-letterhead-logo {
          max-width: 62px !important;
          max-height: 60px !important;
          width: auto !important;
          height: auto !important;
          object-fit: contain !important;
          margin: 0 auto !important;
        }
        .print-kunci-content .table-responsive-wrapper {
          border: none !important;
          border-radius: 0 !important;
          box-shadow: none !important;
          margin: 0.4rem 0 !important;
          padding: 0 !important;
          overflow-x: auto !important;
          max-width: 100% !important;
        }
        .print-kunci-content table:not(.default-identity-table) {
          width: 100% !important;
          max-width: 100% !important;
          border-collapse: collapse !important;
          border-spacing: 0 !important;
          border: 1px solid #000000 !important;
        }
        .print-kunci-content table:not(.default-identity-table) th,
        .print-kunci-content table:not(.default-identity-table) td {
          border: 1px solid #000000 !important;
          padding: 5px 8px !important;
          vertical-align: top !important;
          color: #000000 !important;
        }
        .print-kunci-content table:not(.default-identity-table) th,
        .print-kunci-content table:not(.default-identity-table) thead th {
          background-color: #f1f5f9 !important;
          font-weight: 700 !important;
        }
        .print-kunci-content table.default-identity-table {
          width: 100% !important;
          border-collapse: collapse !important;
          border: none !important;
          border-top: 1px solid #000000 !important;
        }
        .print-kunci-content table.default-identity-table td {
          border: none !important;
          padding: 2px 6px 2px 0 !important;
          vertical-align: top !important;
          color: #000000 !important;
          background: transparent !important;
        }

        .print-kunci-content .geometry-shape {
          display: block !important;
          max-width: 250px !important;
          width: auto !important;
          margin: 0.35rem auto !important;
          text-align: center !important;
        }
        .print-kunci-content .geometry-shape svg {
          display: block !important;
          margin: 0 auto !important;
          max-width: 250px !important;
          max-height: 180px !important;
          width: auto !important;
          height: auto !important;
        }
        .print-kunci-content img:not(.school-letterhead-root *) {
          max-width: min(100%, 340px) !important;
          width: auto !important;
          max-height: 230px !important;
          height: auto !important;
          object-fit: contain !important;
          display: block !important;
          margin: 6px auto !important;
        }
        .print-kunci-content svg:not(.katex *):not(.lucide):not(.geometry-shape *):not(.geometry-shape):not(.school-letterhead-root *):not(.recharts-wrapper *):not([data-scene3d-viewer] *):not([data-chart-renderer] *) {
          max-width: min(100%, 460px) !important;
          width: auto !important;
          max-height: 310px !important;
          height: auto !important;
          object-fit: contain !important;
          display: block !important;
          margin: 6px auto !important;
          padding: 3px !important;
          background-color: #ffffff !important;
          border: 1px solid #e2e8f0 !important;
          border-radius: 6px !important;
        }
        .print-kunci-content .option-content img:not(.school-letterhead-root *),
        .print-kunci-content .option-content svg:not(.katex *):not(.lucide):not(.geometry-shape *):not(.geometry-shape):not(.school-letterhead-root *):not(.recharts-wrapper *):not([data-scene3d-viewer] *):not([data-chart-renderer] *) {
          max-width: min(100%, 220px) !important;
          max-height: 150px !important;
          margin: 3px 0 !important;
        }

        /* Smartphone Screen Preview Only (never affects @media print / A4 output) */
        @media screen and (max-width: 639px) {
          .print-kunci-modal-wrapper {
            overflow-x: hidden !important;
          }
          .print-kunci-content {
            width: 100% !important;
            max-width: 100% !important;
            overflow-x: hidden !important;
            box-sizing: border-box !important;
          }
          .print-kunci-content .school-letterhead-root .flex {
            gap: 6px !important;
          }
          .print-kunci-content .school-letterhead-root .school-letterhead-logo-container {
            width: 40px !important;
            height: 40px !important;
            max-width: 40px !important;
            max-height: 40px !important;
          }
          .print-kunci-content .school-letterhead-root img.school-letterhead-logo,
          .print-kunci-content .school-letterhead-root .school-letterhead-logo {
            max-width: 38px !important;
            max-height: 38px !important;
          }
          .print-kunci-content .school-letterhead-root .kop-aksara-pemda,
          .print-kunci-content .school-letterhead-root .kop-aksara-dinas {
            font-size: 8.5px !important;
            line-height: 1.2 !important;
          }
          .print-kunci-content .school-letterhead-root .kop-text-pemda,
          .print-kunci-content .school-letterhead-root .kop-text-dinas {
            font-size: 9px !important;
            line-height: 1.2 !important;
          }
          .print-kunci-content .school-letterhead-root .kop-aksara-sekolah {
            font-size: 9.5px !important;
            line-height: 1.2 !important;
          }
          .print-kunci-content .school-letterhead-root .kop-text-sekolah {
            font-size: 10.5px !important;
            line-height: 1.2 !important;
          }
          .print-kunci-content .school-letterhead-root .kop-aksara-alamat,
          .print-kunci-content .school-letterhead-root .kop-text-alamat,
          .print-kunci-content .school-letterhead-root .kop-text-kontak {
            font-size: 8px !important;
            line-height: 1.2 !important;
          }
          .print-kunci-content .formal-id-block {
            max-width: 100% !important;
            font-size: 10.5px !important;
          }
          .print-kunci-content .formal-id-row {
            grid-template-columns: 110px 10px 1fr !important;
          }
          .print-kunci-content table.default-identity-table {
            font-size: 10px !important;
            line-height: 1.3 !important;
          }
          .print-kunci-content table.default-identity-table td {
            padding: 2px 3px 2px 0 !important;
            word-break: break-word !important;
          }
          .print-kunci-content .table-responsive-wrapper,
          .print-kunci-content .print-table-scroll {
            display: block !important;
            width: 100% !important;
            max-width: 100% !important;
            overflow-x: auto !important;
            overflow-y: hidden !important;
            -webkit-overflow-scrolling: touch !important;
            margin: 0.4rem 0 !important;
          }
          .print-kunci-content table:not(.default-identity-table) {
            width: 100% !important;
            max-width: none !important;
            font-size: 10.5px !important;
            line-height: 1.35 !important;
          }
          .print-kunci-content table:not(.default-identity-table) th,
          .print-kunci-content table:not(.default-identity-table) td {
            padding: 4px 5px !important;
            font-size: 10.5px !important;
          }
          .print-kunci-content .print-chart-container {
            width: 100% !important;
            max-width: 100% !important;
            padding: 6px !important;
            overflow: hidden !important;
          }
          .print-kunci-content .recharts-wrapper {
            width: 100% !important;
            max-width: 100% !important;
            height: auto !important;
            aspect-ratio: 400 / 190;
          }
          .print-kunci-content .recharts-surface {
            width: 100% !important;
            max-width: 100% !important;
            height: auto !important;
          }
          .print-kunci-content .geometry-shape {
            max-width: 100% !important;
            width: 100% !important;
            overflow: hidden !important;
          }
          .print-kunci-content .geometry-shape svg {
            max-width: 100% !important;
            width: auto !important;
            height: auto !important;
          }
          .print-kunci-content img:not(.school-letterhead-root *) {
            max-width: min(320px, 100%) !important;
            height: auto !important;
          }
          .print-kunci-content svg:not(.katex *):not(.lucide):not(.geometry-shape *):not(.geometry-shape):not(.school-letterhead-root *):not(.recharts-wrapper *):not([data-scene3d-viewer] *):not([data-chart-renderer] *) {
            max-width: min(460px, 100%) !important;
            max-height: 310px !important;
            height: auto !important;
          }
          .print-kunci-content .katex-display {
            max-width: 100% !important;
            overflow-x: auto !important;
            overflow-y: hidden !important;
            padding-bottom: 2px !important;
          }
        }

        /* Mode Hemat Kertas: line spacing sangat rapat (1.05) + kartu pembahasan & tabel ringkas */
        .print-kunci-content.print-hemat-kertas {
          line-height: 1.05 !important;
        }
        .print-kunci-content.print-hemat-kertas :is(p, div, span, li, td, th, h1, h2, h3, h4):not(.katex *):not(.math-visual):not(.math-visual *) {
          line-height: 1.05 !important;
        }
        .print-kunci-content.print-hemat-kertas .katex,
        .print-kunci-content.print-hemat-kertas .math-visual {
          line-height: 1.2 !important;
        }
        .print-kunci-content.print-hemat-kertas .print-kunci-header {
          margin-bottom: 6px !important;
          padding-bottom: 4px !important;
        }
        .print-kunci-content.print-hemat-kertas .print-kunci-section-title {
          padding: 3px 8px !important;
          margin-bottom: 6px !important;
        }
        .print-kunci-content.print-hemat-kertas .avoid-break {
          padding: 6px 8px !important;
        }
        .print-kunci-content.print-hemat-kertas .avoid-break > * + * {
          margin-top: 4px !important;
        }
        .print-kunci-content.print-hemat-kertas table:not(.default-identity-table) th,
        .print-kunci-content.print-hemat-kertas table:not(.default-identity-table) td {
          padding: 2px 5px !important;
          line-height: 1.05 !important;
        }
      `;
      document.head.appendChild(style);
      return () => {
        const el = document.getElementById(styleId);
        if (el) el.remove();
        const existingRoot = document.getElementById("print-portal-root");
        if (existingRoot && existingRoot.parentNode && existingRoot.childElementCount === 0) {
          existingRoot.parentNode.removeChild(existingRoot);
        }
      };
    }
  }, [isOpen, isCompactPaper]);

  if (!isOpen || !exam) return null;

  let portalRoot = typeof document !== "undefined" ? document.getElementById("print-portal-root") : null;
  if (!portalRoot && typeof document !== "undefined") {
    portalRoot = document.createElement("div");
    portalRoot.id = "print-portal-root";
    document.body.appendChild(portalRoot);
  }

  if (!portalRoot) return null;

  const actualQuestions = (exam.questions || []).filter((q) => !isInfoItem(q));
  const currentYear = new Date().getFullYear();

  return createPortal(
    <div className="print-kunci-modal-wrapper fixed inset-0 bg-white z-[9999] overflow-y-auto overflow-x-hidden print:static print:overflow-visible">
      {/* Screen Toolbar */}
      <div className="no-print sticky top-0 w-full max-w-full bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 px-3 py-2 sm:px-4 sm:py-3 flex flex-col sm:flex-row sm:justify-between sm:items-center shadow-sm z-20 gap-2 sm:gap-3">
        {/* Row 1 (Mobile): Title + Metadata + Close Button */}
        <div className="flex items-center justify-between gap-2 min-w-0 sm:flex-1">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <div className="p-1.5 sm:p-2 bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 rounded-lg sm:rounded-xl shrink-0">
              <CheckCircleIcon className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm sm:text-base font-bold text-slate-800 dark:text-white truncate">
                Pratinjau Kunci Jawaban & Pembahasan
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                <span className="sm:hidden">
                  {exam.config?.subject || "Ujian"} · {actualQuestions.length} Soal{isCompactPaper ? " · Hemat Kertas" : ""}
                </span>
                <span className="hidden sm:inline">
                  {exam.config?.subject || "Ujian"} • {actualQuestions.length} Butir Soal •{" "}
                  {isCompactPaper ? "Mode Hemat Kertas" : "Format Cetak Standar"}
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="sm:hidden shrink-0 min-h-[40px] min-w-[40px] inline-flex items-center justify-center border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-400 transition-colors cursor-pointer"
            title="Tutup Pratinjau"
            aria-label="Tutup Pratinjau"
          >
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>

        {/* Row 2 (Mobile) / Right Controls (Tablet & Desktop) */}
        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-1.5 sm:gap-2 min-w-0 shrink-0">
          {/* Tombol Pengalihan Tampilan Kop: Default vs Kop Sekolah */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-700/60 p-0.5 rounded-lg border border-slate-200 dark:border-slate-600 shrink-0">
            <button
              type="button"
              onClick={() => setHeaderMode("default")}
              className={`min-h-[36px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 rounded-md text-[11px] sm:text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                headerMode === "default"
                  ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
              title="Tampilkan Kop Standar Bawaan"
            >
              Default
            </button>
            <button
              type="button"
              onClick={() => setHeaderMode("kop")}
              className={`min-h-[36px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 rounded-md text-[11px] sm:text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                headerMode === "kop"
                  ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
              title="Tampilkan Kop Resmi Sekolah (Dwibahasa Aksara Bali / Latin)"
            >
              <span className="sm:hidden">Kop</span>
              <span className="hidden sm:inline">Kop Sekolah</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsTwoColOptions((prev) => !prev)}
            className={`min-h-[36px] sm:min-h-0 inline-flex items-center justify-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold border whitespace-nowrap shrink-0 transition-all cursor-pointer ${
              isTwoColOptions
                ? "bg-indigo-50 text-indigo-700 border-indigo-300 dark:bg-indigo-900/40 dark:text-indigo-300 dark:border-indigo-700"
                : "bg-white text-slate-600 border-slate-300 dark:bg-slate-700 dark:text-slate-300"
            }`}
            title="Susun opsi jawaban pendek menjadi 2 kolom (Mode Standar)"
          >
            {isTwoColOptions ? (
              <Columns2 className="w-3.5 h-3.5 shrink-0 sm:hidden" />
            ) : (
              <List className="w-3.5 h-3.5 shrink-0 sm:hidden" />
            )}
            <span>{isTwoColOptions ? "✓ 2 Kolom" : "1 Kolom"}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsCompactPaper((prev) => !prev)}
            className={`min-h-[36px] sm:min-h-0 inline-flex items-center justify-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold border whitespace-nowrap shrink-0 transition-all cursor-pointer ${
              isCompactPaper
                ? "bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-900/40 dark:text-amber-300 dark:border-amber-700"
                : "bg-white text-slate-600 border-slate-300 dark:bg-slate-700 dark:text-slate-300"
            }`}
            title="Rapatkan jarak baris (line spacing) dan margin cetak agar lebih hemat kertas"
          >
            <Shrink className="w-3.5 h-3.5 shrink-0 sm:hidden" />
            <span>{isCompactPaper ? "✓ Hemat Kertas" : "Hemat Kertas"}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="shrink-0 min-h-[36px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] sm:text-xs font-bold whitespace-nowrap transition-colors shadow-sm cursor-pointer"
          >
            <PrinterIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="sm:hidden">Cetak PDF</span>
            <span className="hidden sm:inline">Cetak (PDF)</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="hidden sm:inline-flex p-1.5 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-400 transition-colors cursor-pointer"
            title="Tutup Pratinjau"
            aria-label="Tutup Pratinjau"
          >
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Printable Sheet (Calibrated A4 Width 794px with 14mm padding) */}
      <div
        className={`print-kunci-content ${isCompactPaper ? "print-hemat-kertas" : ""} w-full max-w-[794px] mx-auto bg-white px-3 py-4 sm:px-[14mm] sm:py-[12mm] print:px-0 print:py-0 text-black box-border`}
        ref={printContainerRef}
      >
        {/* Render Kop Sekolah Resmi jika mode "kop", atau Kop Resmi Standar jika mode "default" */}
        {headerMode === "kop" ? (
          <div className="print-kunci-header mb-4 sm:mb-5 print:mb-5 pb-2 min-w-0 max-w-full">
            <FormalPrintDocHeader
              profile={profile}
              examType={exam.config?.examType}
              documentTitle="KUNCI JAWABAN DAN PEDOMAN PENILAIAN"
              identityFields={[
                { label: "MATA PELAJARAN", value: exam.config?.subject || "-" },
                { label: "KELAS / JENJANG", value: exam.config?.classLevel || "-" },
                { label: "HARI, TANGGAL", value: "" },
                { label: "WAKTU", value: "" },
                { label: "KODE NASKAH", value: exam.code },
                { label: "JUMLAH SOAL", value: `${actualQuestions.length} Butir Soal` },
              ]}
            />
          </div>
        ) : (
          <div className="print-kunci-header mb-4 sm:mb-5 print:mb-5 border-b-2 border-black pb-2.5 sm:pb-3 print:pb-3">
            <div className="mb-2">
              <div className="flex items-center justify-between gap-2 border-b border-black pb-2 mb-2">
                <div className="text-left min-w-0 flex-1">
                  <h2 className="text-xs sm:text-sm print:text-sm font-extrabold uppercase tracking-wide text-black leading-tight break-words">
                    {exam.authorSchool || profile?.school || "SATUAN PENDIDIKAN"}
                  </h2>
                  <p className="text-[10px] sm:text-[11px] print:text-[11px] font-semibold text-slate-700">
                    TAHUN PELAJARAN {currentYear}/{currentYear + 1}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="inline-block px-2 sm:px-2.5 print:px-2.5 py-0.5 border border-black font-bold text-[10px] sm:text-[11px] print:text-[11px] uppercase tracking-wider whitespace-nowrap">
                    KUNCI JAWABAN
                  </span>
                </div>
              </div>

              <div className="text-center my-2.5 sm:my-3 print:my-3">
                <h3 className="text-xs sm:text-sm print:text-sm font-extrabold uppercase tracking-wider text-black underline underline-offset-4">
                  KUNCI JAWABAN & PEDOMAN PENILAIAN
                </h3>
              </div>
            </div>

            <table className="default-identity-table w-full text-[10.5px] sm:text-xs print:text-xs font-semibold mt-2 border-t border-black pt-2">
              <tbody>
                <tr>
                  <td className="w-[78px] sm:w-28 print:w-28 py-0.5">Mata Pelajaran</td>
                  <td className="w-2.5 sm:w-3 print:w-3">:</td>
                  <td className="font-bold">{exam.config?.subject || "-"}</td>
                  <td className="w-[68px] sm:w-24 print:w-24 py-0.5">Kelas / Jenjang</td>
                  <td className="w-2.5 sm:w-3 print:w-3">:</td>
                  <td className="font-bold">{exam.config?.classLevel || "-"}</td>
                </tr>
                <tr>
                  <td className="py-0.5">Bentuk Evaluasi</td>
                  <td>:</td>
                  <td>{exam.config?.examType || "Evaluasi"}</td>
                  <td className="py-0.5">Kode Soal</td>
                  <td>:</td>
                  <td className="font-mono font-bold">{exam.code}</td>
                </tr>
                <tr>
                  <td className="py-0.5">Jumlah Soal</td>
                  <td>:</td>
                  <td>{actualQuestions.length} Butir Soal</td>
                  <td className="py-0.5">Tanggal Draf</td>
                  <td>:</td>
                  <td>
                    {exam.config?.date
                      ? formatIndonesianDisplayDate(
                          exam.config.date,
                          exam.config.timezone || "WIB",
                          {
                            day: "numeric",
                            month: "long",
                            year: "numeric",
                          },
                        ) || "-"
                      : "-"}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {/* SEKSI 1: TABEL MATRIKS RINGKASAN KUNCI JAWABAN */}
        <div className="mb-6 min-w-0 max-w-full">
          <div className="print-kunci-section-title bg-slate-100 border border-black px-2.5 sm:px-3 print:px-3 py-1.5 font-bold text-[11px] sm:text-xs print:text-xs uppercase tracking-wide mb-2">
            I. Tabel Ringkasan Kunci Jawaban
          </div>
          <div className="print-table-scroll overflow-x-auto print:overflow-visible max-w-full">
            <table className="print-kunci-summary-table w-full border-collapse border border-black text-xs">
              <thead>
                <tr className="bg-slate-50 text-black">
                  <th className="border border-black px-2 py-1.5 text-center w-10 sm:w-12 print:w-12 font-bold">No.</th>
                  <th className="border border-black px-2 sm:px-3 print:px-3 py-1.5 text-left w-24 sm:w-36 print:w-36 font-bold">Bentuk Soal</th>
                  <th className="border border-black px-2 sm:px-3 print:px-3 py-1.5 text-left font-bold">Kunci Jawaban</th>
                  <th className="border border-black px-2 py-1.5 text-center w-14 sm:w-20 print:w-20 font-bold">Bobot</th>
                </tr>
              </thead>
              <tbody>
                {actualQuestions.map((q, idx) => (
                  <tr key={q.id || idx} className="hover:bg-slate-50/50">
                    <td className="border border-black px-2 py-1 text-center font-bold tabular-nums">{idx + 1}</td>
                    <td className="border border-black px-2 sm:px-3 print:px-3 py-1 font-medium">{formatQuestionType(q.questionType)}</td>
                    <td className="border border-black px-2 sm:px-3 print:px-3 py-1 font-bold text-slate-900 font-mono text-[10.5px] sm:text-[11px] print:text-[11px] break-words">
                      {getShortAnswerSummary(q)}
                    </td>
                    <td className="border border-black px-2 py-1 text-center tabular-nums">{q.scoreWeight || 1}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* SEKSI 2: NASKAH SOAL LENGKAP DENGAN KUNCI & PEMBAHASAN */}
        <div className="page-break-before pt-2 min-w-0 max-w-full">
          <div className="print-kunci-section-title bg-slate-100 border border-black px-2.5 sm:px-3 print:px-3 py-1.5 font-bold text-[11px] sm:text-xs print:text-xs uppercase tracking-wide mb-4">
            II. Pembahasan Butir Soal Terperinci
          </div>

          <div className={isCompactPaper ? "space-y-1.5 min-w-0 max-w-full" : "space-y-4 sm:space-y-5 print:space-y-5 min-w-0 max-w-full"}>
            {actualQuestions.map((q, qIdx) => {
              const explanation = getExplanation(q);
              const tfRows = q.questionType === "TRUE_FALSE" ? getTrueFalseRows(q) : [];
              const matchingPairs = q.questionType === "MATCHING" ? getMatchingPairs(q) : [];

              return (
                <div
                  key={q.id || qIdx}
                  className="avoid-break p-2.5 sm:p-3.5 print:p-3.5 border border-slate-300 rounded-lg text-[11.5px] sm:text-xs print:text-xs space-y-2.5 min-w-0 max-w-full"
                >
                  {/* Nomor dan Meta */}
                  <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-1.5 min-w-0">
                    <div className="flex items-center flex-wrap gap-1.5 sm:gap-2 min-w-0 flex-1">
                      <span className="w-5 h-5 bg-black text-white rounded-full flex items-center justify-center font-bold text-[10px] shrink-0 tabular-nums">
                        {qIdx + 1}
                      </span>
                      <span className="font-bold text-[11px] text-slate-800">
                        {formatQuestionType(q.questionType)}
                      </span>
                      {q.category && (
                        <span className="text-[10px] text-slate-500 font-medium break-words">
                          • {q.category}
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 text-[10px] font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 tabular-nums">
                      Bobot: {q.scoreWeight || 1}
                    </span>
                  </div>

                  {/* Teks Soal */}
                  <div
                    className="font-normal text-slate-900 leading-relaxed min-w-0 max-w-full break-words"
                    dangerouslySetInnerHTML={{ __html: renderFormattedHtml(q.questionText) }}
                  />

                  {/* Chart Visual Stimulus */}
                  {q.chartData && (
                    <PrintChartRenderer data={q.chartData} />
                  )}

                  {/* Static 3D Blueprint Stimulus for Print */}
                  {q.scene3d && (
                    <Scene3DViewer scene={q.scene3d} forPrint={true} />
                  )}

                  {/* Image Stimulus */}
                  {getSafeImageUrl(q.imageUrl) && (
                    <div className="my-2 text-center max-w-full">
                      <img 
                        src={getSafeImageUrl(q.imageUrl)!} 
                        alt="Gambar Soal" 
                        className="max-w-full sm:max-w-[340px] print:max-w-[340px] max-h-[230px] object-contain rounded border border-slate-200 mx-auto" 
                        onError={(e) => {
                          (e.currentTarget as HTMLElement).style.display = "none";
                        }}
                      />
                    </div>
                  )}

                  {/* Pilihan Ganda (MC) */}
                  {q.questionType === "MULTIPLE_CHOICE" && q.options && (
                    <div
                      className={`pl-1 sm:pl-2 print:pl-2 min-w-0 max-w-full ${
                        isTwoColOptions && shouldRenderTwoColumns(q.options, 26)
                          ? "grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-3 gap-y-1"
                          : isCompactPaper
                            ? "space-y-0.5"
                            : "space-y-1.5"
                      }`}
                    >
                      {q.options.map((opt, oIdx) => {
                        const isCorrect = isCorrectMCOption(q, opt, oIdx);
                        return (
                          <div
                            key={oIdx}
                            className={`flex items-baseline gap-1.5 sm:gap-2 print:gap-2 ${isCompactPaper ? "p-1" : "p-1.5"} rounded border text-[11px] sm:text-xs print:text-xs min-w-0 max-w-full ${
                              isCorrect
                                ? "bg-emerald-50 border-emerald-400 font-bold text-emerald-950"
                                : "border-transparent text-slate-700"
                            }`}
                          >
                            <span className="w-4 font-bold shrink-0">{String.fromCharCode(65 + oIdx)}.</span>
                            <div
                              className="flex-1 min-w-0 max-w-full break-words"
                            >
                              <div className="option-content min-w-0 max-w-full" dangerouslySetInnerHTML={{ __html: renderFormattedHtml(opt) }} />
                              {(() => {
                                const safeOptImg = getSafeImageUrl(q.optionImages?.[oIdx]);
                                if (!safeOptImg) return null;
                                return (
                                  <img
                                    src={safeOptImg}
                                    alt={`Opsi ${String.fromCharCode(65 + oIdx)}`}
                                    className="max-w-[120px] max-h-[120px] object-contain mt-1 rounded border border-slate-200"
                                    onError={(e) => {
                                      (e.currentTarget as HTMLElement).style.display = "none";
                                    }}
                                  />
                                );
                              })()}
                            </div>
                            {isCorrect && (
                              <span className="text-[9px] font-bold text-emerald-700 uppercase tracking-wider shrink-0 bg-emerald-100 px-1.5 py-0.5 rounded border border-emerald-200 whitespace-nowrap">
                                Kunci Benar
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Pilihan Ganda Kompleks (CMC) */}
                  {q.questionType === "COMPLEX_MULTIPLE_CHOICE" && q.options && (
                    <div
                      className={`pl-1 sm:pl-2 print:pl-2 min-w-0 max-w-full ${
                        isTwoColOptions && shouldRenderTwoColumns(q.options, 26)
                          ? "grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-3 gap-y-1"
                          : isCompactPaper
                            ? "space-y-0.5"
                            : "space-y-1.5"
                      }`}
                    >
                      {q.options.map((opt, oIdx) => {
                        const isSelected = isCorrectCMCOption(q, opt, oIdx);
                        return (
                          <div
                            key={oIdx}
                            className={`flex items-baseline gap-1.5 sm:gap-2 print:gap-2 ${isCompactPaper ? "p-1" : "p-1.5"} rounded border text-[11px] sm:text-xs print:text-xs min-w-0 max-w-full ${
                              isSelected
                                ? "bg-emerald-50 border-emerald-400 font-bold text-emerald-950"
                                : "border-transparent text-slate-700"
                            }`}
                          >
                            <span className="w-4 font-bold shrink-0">{String.fromCharCode(65 + oIdx)}.</span>
                            <div
                              className="flex-1 min-w-0 max-w-full break-words"
                            >
                              <div className="option-content min-w-0 max-w-full" dangerouslySetInnerHTML={{ __html: renderFormattedHtml(opt) }} />
                              {(() => {
                                const safeOptImg = getSafeImageUrl(q.optionImages?.[oIdx]);
                                if (!safeOptImg) return null;
                                return (
                                  <img
                                    src={safeOptImg}
                                    alt="Opsi"
                                    className="max-w-[120px] max-h-[120px] object-contain mt-1 rounded border border-slate-200"
                                    onError={(e) => {
                                      (e.currentTarget as HTMLElement).style.display = "none";
                                    }}
                                  />
                                );
                              })()}
                            </div>
                            {isSelected && (
                              <span className="text-[9px] font-bold text-emerald-700 uppercase tracking-wider shrink-0 bg-emerald-100 px-1.5 py-0.5 rounded border border-emerald-200 whitespace-nowrap">
                                Kunci Benar
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Benar / Salah (TF) */}
                  {q.questionType === "TRUE_FALSE" && tfRows.length > 0 && (
                    <div className="print-table-scroll max-w-full overflow-x-auto print:overflow-visible">
                      <table className="w-full border-collapse border border-black text-[10.5px] sm:text-[11px] print:text-[11px] mt-1 table-fixed">
                        <thead>
                          <tr className="bg-slate-100">
                            <th className="border border-black px-2 py-1 text-left font-bold">Pernyataan</th>
                            <th className="border border-black px-2 py-1 text-center w-[80px] sm:w-[100px] print:w-[100px] font-bold">Kunci</th>
                          </tr>
                        </thead>
                        <tbody>
                          {tfRows.map((row, rIdx) => (
                            <tr key={rIdx}>
                              <td
                                className="border border-black px-2 py-1 leading-snug"
                                dangerouslySetInnerHTML={{ __html: renderFormattedHtml(row.text) }}
                              />
                              <td className="border border-black px-2 py-1 text-center font-bold text-emerald-800 bg-emerald-50/50 w-[80px] sm:w-[100px] print:w-[100px]">
                                {row.answer
                                  ? (q.categoryLabels && q.categoryLabels[0]) || "Benar"
                                  : (q.categoryLabels && q.categoryLabels[1]) || "Salah"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Menjodohkan (Matching) */}
                  {q.questionType === "MATCHING" && matchingPairs.length > 0 && (
                    <div className="print-table-scroll max-w-full overflow-x-auto print:overflow-visible">
                      <table className="w-full border-collapse border border-slate-300 text-[10.5px] sm:text-xs print:text-xs mt-1">
                        <thead>
                          <tr className="bg-slate-100">
                            <th className="border border-slate-300 px-2 py-1 text-left font-bold w-1/2">Pernyataan / Kiri</th>
                            <th className="border border-slate-300 px-2 py-1 text-left font-bold w-1/2">Pasangan Benar / Kanan</th>
                          </tr>
                        </thead>
                        <tbody>
                          {matchingPairs.map((pair, pIdx) => (
                            <tr key={pIdx}>
                              <td
                                className="border border-slate-300 px-2 py-1"
                                dangerouslySetInnerHTML={{ __html: renderFormattedHtml(pair.left) }}
                              />
                              <td
                                className="border border-slate-300 px-2 py-1 font-bold text-emerald-800 bg-emerald-50/50"
                                dangerouslySetInnerHTML={{ __html: renderFormattedHtml(pair.right) }}
                              />
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Isian Singkat & Esai */}
                  {(q.questionType === "FILL_IN_THE_BLANK" || q.questionType === "ESSAY") && (
                    <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded min-w-0 max-w-full break-words">
                      <span className="font-bold text-[10px] uppercase text-emerald-800 block mb-0.5">
                        Kunci Jawaban / Pedoman Penskoran:
                      </span>
                      <div
                        className="font-medium text-emerald-950 min-w-0 max-w-full"
                        dangerouslySetInnerHTML={{
                          __html: renderFormattedHtml(q.correctAnswer || (q as any).correct_answer || "-"),
                        }}
                      />
                    </div>
                  )}

                  {/* Kotak Pembahasan */}
                  {explanation && (
                    <div className="p-2.5 sm:p-3 print:p-3 bg-indigo-50/70 border border-indigo-200 rounded text-slate-800 space-y-1 min-w-0 max-w-full break-words">
                      <span className="font-bold text-[10px] uppercase tracking-wider text-indigo-700 block">
                        Pembahasan & Solusi:
                      </span>
                      <div
                        className="leading-relaxed text-slate-800 font-normal min-w-0 max-w-full"
                        dangerouslySetInnerHTML={{ __html: renderFormattedHtml(explanation) }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>,
    portalRoot,
  );
};
