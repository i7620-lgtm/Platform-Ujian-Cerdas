import React, { useRef, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Exam, ChartData, TeacherProfile } from "../../../../types";
import { XMarkIcon, PrinterIcon } from "../../../Icons";
import { Columns2, FileCheck2, List, Shrink } from "lucide-react";
import { sanitizeHtml } from "../../examUtils";
import { renderMathInHtml } from "../../../../utils/mathRenderer";
import { getSafeImageUrl } from "../../../../utils/mediaWhitelist";
import { FormalPrintDocHeader } from "../../FormalPrintDocHeader";
import { PrintAnswerSheet } from "./PrintAnswerSheet";
import {
  formatExamAcademicYear,
  formatExamIndonesianDayDate,
  formatExamTimeAllocation,
  generateDynamicPetunjukUmum,
  getPrintDensityMetrics,
  shouldRenderTwoColumns,
} from "../../printDocumentUtils";
import { storageService } from "../../../../services/storage";
import { Scene3DViewer } from "../../../Scene3DViewer";
import { splitHtmlByScene3dMarker } from "../../../../utils/stimulusMarker";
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

  // Transform data for Bar & Line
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

  // Y-axis tick calculation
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
        return <CartesianChart data={data} className="w-full max-w-[360px] mx-auto" />;

      case "venn":
        return <VennChart data={data} />;

      case "relation":
        return <RelationChart data={data} />;

      default:
        return null;
    }
  };

  return (
    <div className="print-chart-container my-3 mx-auto w-full max-w-[420px] p-2.5 bg-white border border-slate-300 rounded-lg shadow-none flex flex-col items-center">
      {title && (
        <h4 className="text-center font-bold text-xs sm:text-sm text-slate-800 mb-1 leading-tight">
          {title}
        </h4>
      )}
      <div className="w-full flex justify-center items-center overflow-hidden">
        {renderContent()}
      </div>
      {legendItems.length > 0 && (
        <div className="mt-1 flex flex-wrap justify-center items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-slate-700">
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

interface PrintSoalModalProps {
  isOpen: boolean;
  onClose: () => void;
  exam: Exam | null;
  teacherProfile?: TeacherProfile;
}

export const PrintSoalModal: React.FC<PrintSoalModalProps> = ({
  isOpen,
  onClose,
  exam,
  teacherProfile,
}) => {
  const printContainerRef = useRef<HTMLDivElement>(null);
  const [isTwoColOptions, setIsTwoColOptions] = useState(true);
  const [isCompactPaper, setIsCompactPaper] = useState(false);
  const [includeAnswerSheet, setIncludeAnswerSheet] = useState(true);
  const [headerMode, setHeaderMode] = useState<"default" | "kop">("default");
  const [prevExamCode, setPrevExamCode] = useState(exam?.code);
  if (exam?.code !== prevExamCode) {
    setPrevExamCode(exam?.code);
    setHeaderMode("default");
    setIsTwoColOptions(true);
    setIsCompactPaper(false);
    setIncludeAnswerSheet(true);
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

  useEffect(() => {
    if (isOpen) {
      const existingBefore = document.getElementById("print-style");
      if (existingBefore) existingBefore.remove();
      const density = getPrintDensityMetrics(isCompactPaper);
      const style = document.createElement("style");
      style.id = "print-style";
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

          /* Override fixed position, inset-0, and overflow-y-auto on the modal wrapper */
          .print-soal-modal-wrapper {
            position: static !important;
            inset: auto !important;
            width: 100% !important;
            height: auto !important;
            min-height: auto !important;
            overflow: visible !important;
            display: block !important;
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
            box-shadow: none !important;
            z-index: auto !important;
          }

          /* Printable document container */
          .print-soal-content {
            position: static !important;
            width: 100% !important;
            max-width: 100% !important;
            height: auto !important;
            overflow: visible !important;
            display: block !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #000000 !important;
            font-size: ${density.printFontPt}pt !important;
            line-height: ${density.lineHeight} !important;
          }

          /* Compact Paragraphs inside questions */
          .print-soal-content p {
            margin-top: 0 !important;
            margin-bottom: ${density.paragraphGapPx}px !important;
          }
          .print-soal-content p:last-child {
            margin-bottom: 0 !important;
          }

          .print-soal-header {
            break-after: avoid !important;
            page-break-after: avoid !important;
            margin-bottom: 8px !important;
            padding-bottom: 4px !important;
          }

          /* Question pagination & sensible breaking */
          .print-question-card {
            break-inside: auto !important;
            page-break-inside: auto !important;
            margin-bottom: 12px !important;
            padding-bottom: 2px !important;
            display: block !important;
            position: static !important;
            width: 100% !important;
          }

          .print-question-stem {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            break-after: auto !important;
            page-break-after: auto !important;
          }

          .print-question-answer-area,
          .print-question-options {
            break-inside: auto !important;
            page-break-inside: auto !important;
          }

          .print-option-row {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }

          .print-info-card {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            -webkit-column-break-inside: avoid !important;
            margin-bottom: 12px !important;
            padding-bottom: 4px !important;
            display: block !important;
            position: static !important;
            width: 100% !important;
            background-color: #f0f7ff !important;
            border: 1px solid #bfdbfe !important;
            border-left: 4px solid #2563eb !important;
            padding: 10px 14px !important;
            border-radius: 6px !important;
            margin-top: 6px !important;
          }

          /* KaTeX print protection - consistent 1.10em scaling & baseline parity with screen preview */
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
          .print-soal-content p:has(.math-visual) {
            line-height: 1.75 !important;
          }
          .print-soal-content .option-content p {
            display: inline !important;
            margin: 0 !important;
          }
          .katex-display {
            margin: 0.35em 0 !important;
            text-align: center !important;
          }
          .katex-display > .katex {
            display: inline-block !important;
          }
          .katex .hide-tail {
            overflow: hidden !important;
          }
          .katex .sqrt .sqrt-sign {
            overflow: hidden !important;
          }
          .katex .sqrt > .vlist-t {
            display: inline-table !important;
          }
          .katex .frac-line {
            border-bottom-style: solid !important;
          }

          /* Chart and SVG overflow clipping to prevent stray lines bleeding to other pages */
          svg {
            max-width: 100% !important;
            overflow: hidden !important;
          }
          .recharts-wrapper, .recharts-surface {
            overflow: hidden !important;
          }

          /* Compact Chart Container for Print */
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

          .print-chart-container h4 {
            font-size: 10pt !important;
            margin-bottom: 2px !important;
          }

          /* Compact & Responsive Printable Tables with Full Cell Gridlines */
          .print-soal-content .table-responsive-wrapper {
            border: none !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            overflow: visible !important;
            margin: 5pt 0 !important;
            padding: 0 !important;
            max-width: 100% !important;
          }
          .print-soal-content .print-table-scroll {
            overflow: visible !important;
            max-width: 100% !important;
          }
          .print-soal-content table {
            width: 100% !important;
            max-width: 100% !important;
            border-collapse: collapse !important;
            border-spacing: 0 !important;
            table-layout: auto !important;
            word-break: normal !important;
            overflow-wrap: break-word !important;
            page-break-inside: auto !important;
            margin: 0 !important;
            border: 1px solid #000000 !important;
          }
          .print-soal-content tr {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          .print-soal-content th,
          .print-soal-content td {
            border: 1px solid #000000 !important;
            padding: 4px 7px !important;
            vertical-align: top !important;
            word-break: normal !important;
            overflow-wrap: break-word !important;
            color: #000000 !important;
          }
          .print-soal-content th,
          .print-soal-content thead th {
            background-color: #f1f5f9 !important;
            font-weight: 700 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .print-soal-content th:not(.text-center) {
            text-align: left !important;
          }

          /* Strict Geometry Shape & SVG Boundaries for Screen Modal Preview & PDF Print */
          .print-soal-content .geometry-shape {
            display: block !important;
            max-width: 250px !important;
            width: auto !important;
            margin: 0.35rem auto !important;
            text-align: center !important;
          }
          .print-soal-content .geometry-shape svg {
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

          /* Petunjuk Umum Spasi Kompak di Print */
          .print-petunjuk-container {
            margin-top: 3pt !important;
            margin-bottom: 5pt !important;
            font-size: 8.5pt !important;
            line-height: 1.35 !important;
          }
          .print-petunjuk-title {
            font-size: 9pt !important;
            font-weight: 800 !important;
            margin-bottom: 2pt !important;
          }
          .print-petunjuk-list {
            margin-bottom: 2pt !important;
          }
          .print-petunjuk-list li {
            margin-bottom: 1pt !important;
          }
          .print-selamat-bekerja {
            margin-top: 3pt !important;
            margin-bottom: 5pt !important;
            font-size: 9pt !important;
            font-weight: 700 !important;
          }

          .print-soal-content img:not(.school-letterhead-root *) {
            max-width: min(100%, 360px) !important;
            width: auto !important;
            max-height: 230px !important;
            height: auto !important;
            object-fit: contain !important;
            display: block !important;
            margin: 6px auto !important;
            border-radius: 4px !important;
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }

          .print-soal-content svg:not(.katex *):not(.lucide):not(.geometry-shape *):not(.geometry-shape):not(.school-letterhead-root *):not(.recharts-wrapper *):not([data-scene3d-viewer] *):not([data-chart-renderer] *) {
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

          .print-soal-content.print-hemat-kertas svg:not(.katex *):not(.lucide):not(.geometry-shape *):not(.geometry-shape):not(.school-letterhead-root *):not(.recharts-wrapper *):not([data-scene3d-viewer] *):not([data-chart-renderer] *) {
            max-width: min(100%, 400px) !important;
            max-height: 265px !important;
          }

          .print-soal-content .print-question-options img:not(.school-letterhead-root *),
          .print-soal-content .print-question-options svg:not(.katex *):not(.lucide):not(.geometry-shape *):not(.geometry-shape):not(.school-letterhead-root *):not(.recharts-wrapper *):not([data-scene3d-viewer] *):not([data-chart-renderer] *) {
            max-width: min(100%, 220px) !important;
            max-height: 150px !important;
            margin: 3px 0 !important;
          }

          .print-soal-content p:has(> img),
          .print-soal-content p:has(> svg),
          .print-soal-content p:has(> .geometry-shape) {
            margin-top: 3px !important;
            margin-bottom: 3px !important;
            text-align: center !important;
          }

          .no-print {
            display: none !important;
          }

          .page-break {
            break-before: page !important;
            page-break-before: always !important;
          }

          .print-answer-sheet-section {
            break-before: page !important;
            page-break-before: always !important;
            margin-top: 0 !important;
            padding-top: 0 !important;
          }

          .print-lj-student-inner {
            padding: 8px 12px !important;
          }

          .print-lj-card {
            padding: 7px 10px !important;
          }

          .print-lj-essay-card {
            padding: 8px 12px !important;
          }

          .print-lj-table th,
          .print-lj-table td {
            padding: 3px 5px !important;
            font-size: 9pt !important;
          }

          .print-hemat-kertas .print-lj-table th,
          .print-hemat-kertas .print-lj-table td {
            padding: 1.5px 3px !important;
            font-size: 8pt !important;
            line-height: 1.05 !important;
          }

          .print-lj-columns {
            column-fill: balance !important;
          }

          .print-lj-columns > * {
            break-inside: avoid !important;
            -webkit-column-break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
        }

        /* Screen Preview Rules for Print Soal Modal Container */
        .school-letterhead-root img,
        .school-letterhead-logo {
          max-width: 62px !important;
          max-height: 60px !important;
          width: auto !important;
          height: auto !important;
          object-fit: contain !important;
          margin: 0 auto !important;
        }

        /* Screen Preview Table Rules: Full Cell Gridlines without outer rounded wrapper box */
        .print-soal-content .table-responsive-wrapper {
          border: none !important;
          border-radius: 0 !important;
          box-shadow: none !important;
          margin: 0.5rem 0 !important;
          padding: 0 !important;
          overflow-x: auto !important;
          max-width: 100% !important;
        }
        .print-soal-content table {
          width: 100% !important;
          max-width: 100% !important;
          border-collapse: collapse !important;
          border-spacing: 0 !important;
          margin: 0 !important;
          border: 1px solid #000000 !important;
          writing-mode: horizontal-tb !important;
        }
        .print-soal-content th,
        .print-soal-content td {
          border: 1px solid #000000 !important;
          padding: 5px 8px !important;
          vertical-align: top !important;
          word-break: normal !important;
          overflow-wrap: break-word !important;
          color: #000000 !important;
        }
        .print-soal-content .print-lj-table th,
        .print-soal-content .print-lj-table td {
          padding: 3px 4px !important;
          vertical-align: middle !important;
        }
        .print-soal-content th,
        .print-soal-content thead th {
          background-color: #f1f5f9 !important;
          font-weight: 700 !important;
        }
        .print-soal-content th:not(.text-center) {
          text-align: left !important;
        }

        .print-soal-content .geometry-shape {
          display: block !important;
          max-width: 250px !important;
          width: auto !important;
          margin: 0.35rem auto !important;
          text-align: center !important;
        }
        .print-soal-content .geometry-shape svg {
          display: block !important;
          margin: 0 auto !important;
          max-width: 250px !important;
          max-height: 180px !important;
          width: auto !important;
          height: auto !important;
        }

        .print-soal-content img:not(.school-letterhead-root *) {
          max-width: min(100%, 360px) !important;
          width: auto !important;
          max-height: 230px !important;
          height: auto !important;
          object-fit: contain !important;
          display: block !important;
          margin: 6px auto !important;
          border-radius: 4px !important;
        }

        .print-soal-content svg:not(.katex *):not(.lucide):not(.geometry-shape *):not(.geometry-shape):not(.school-letterhead-root *):not(.recharts-wrapper *):not([data-scene3d-viewer] *):not([data-chart-renderer] *) {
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

        .print-soal-content.print-hemat-kertas svg:not(.katex *):not(.lucide):not(.geometry-shape *):not(.geometry-shape):not(.school-letterhead-root *):not(.recharts-wrapper *):not([data-scene3d-viewer] *):not([data-chart-renderer] *) {
          max-width: min(100%, 400px) !important;
          max-height: 265px !important;
        }

        .print-soal-content .print-question-options img:not(.school-letterhead-root *),
        .print-soal-content .print-question-options svg:not(.katex *):not(.lucide):not(.geometry-shape *):not(.geometry-shape):not(.school-letterhead-root *):not(.recharts-wrapper *):not([data-scene3d-viewer] *):not([data-chart-renderer] *) {
          max-width: min(100%, 220px) !important;
          max-height: 150px !important;
          margin: 3px 0 !important;
        }

        .print-soal-content p:has(> img),
        .print-soal-content p:has(> svg),
        .print-soal-content p:has(> .geometry-shape) {
          margin-top: 3px !important;
          margin-bottom: 3px !important;
          text-align: center !important;
        }

        .print-soal-content .math-visual {
          display: inline-block;
          vertical-align: baseline !important;
          font-size: 1em !important;
          line-height: normal !important;
        }
        .print-soal-content p:has(.math-visual) {
          line-height: 1.75 !important;
        }
        .print-soal-content .option-content p {
          display: inline;
          margin-top: 0 !important;
          margin-bottom: 0 !important;
        }

        /* Smartphone Screen Preview Only (never affects @media print / A4 output) */
        @media screen and (max-width: 639px) {
          .print-soal-modal-wrapper {
            overflow-x: hidden !important;
          }
          .print-soal-content {
            width: 100% !important;
            max-width: 100% !important;
            overflow-x: hidden !important;
            box-sizing: border-box !important;
          }
          .print-soal-content .school-letterhead-root .flex {
            gap: 6px !important;
          }
          .print-soal-content .school-letterhead-root .school-letterhead-logo-container {
            width: 40px !important;
            height: 40px !important;
            max-width: 40px !important;
            max-height: 40px !important;
          }
          .print-soal-content .school-letterhead-root img.school-letterhead-logo,
          .print-soal-content .school-letterhead-root .school-letterhead-logo {
            max-width: 38px !important;
            max-height: 38px !important;
          }
          .print-soal-content .school-letterhead-root .kop-aksara-pemda,
          .print-soal-content .school-letterhead-root .kop-aksara-dinas {
            font-size: 8.5px !important;
            line-height: 1.2 !important;
          }
          .print-soal-content .school-letterhead-root .kop-text-pemda,
          .print-soal-content .school-letterhead-root .kop-text-dinas {
            font-size: 9px !important;
            line-height: 1.2 !important;
          }
          .print-soal-content .school-letterhead-root .kop-aksara-sekolah {
            font-size: 9.5px !important;
            line-height: 1.2 !important;
          }
          .print-soal-content .school-letterhead-root .kop-text-sekolah {
            font-size: 10.5px !important;
            line-height: 1.2 !important;
          }
          .print-soal-content .school-letterhead-root .kop-aksara-alamat,
          .print-soal-content .school-letterhead-root .kop-text-alamat,
          .print-soal-content .school-letterhead-root .kop-text-kontak {
            font-size: 8px !important;
            line-height: 1.2 !important;
          }
          .print-soal-content .formal-id-block {
            max-width: 100% !important;
            font-size: 10.5px !important;
          }
          .print-soal-content .formal-id-row {
            grid-template-columns: 110px 10px 1fr !important;
          }
          .print-soal-content .table-responsive-wrapper,
          .print-soal-content .print-table-scroll {
            display: block !important;
            width: 100% !important;
            max-width: 100% !important;
            overflow-x: auto !important;
            overflow-y: hidden !important;
            -webkit-overflow-scrolling: touch !important;
            margin: 0.4rem 0 !important;
          }
          .print-soal-content table {
            width: 100% !important;
            max-width: none !important;
            font-size: 10.5px !important;
            line-height: 1.35 !important;
          }
          .print-soal-content th,
          .print-soal-content td {
            padding: 3.5px 5px !important;
            font-size: 10.5px !important;
          }
          .print-soal-content .print-chart-container {
            width: 100% !important;
            max-width: 100% !important;
            padding: 6px !important;
            overflow: hidden !important;
          }
          .print-soal-content .recharts-wrapper {
            width: 100% !important;
            max-width: 100% !important;
            height: auto !important;
            aspect-ratio: 400 / 190;
          }
          .print-soal-content .recharts-surface {
            width: 100% !important;
            max-width: 100% !important;
            height: auto !important;
          }
          .print-soal-content .geometry-shape {
            max-width: 100% !important;
            width: 100% !important;
            overflow: hidden !important;
          }
          .print-soal-content .geometry-shape svg {
            max-width: 100% !important;
            width: auto !important;
            height: auto !important;
          }
          .print-soal-content img:not(.school-letterhead-root *) {
            max-width: min(320px, 100%) !important;
            height: auto !important;
          }
          .print-soal-content svg:not(.katex *):not(.lucide):not(.geometry-shape *):not(.geometry-shape):not(.school-letterhead-root *):not(.recharts-wrapper *):not([data-scene3d-viewer] *):not([data-chart-renderer] *) {
            max-width: min(460px, 100%) !important;
            max-height: 310px !important;
            height: auto !important;
          }
          .print-soal-content .katex-display {
            max-width: 100% !important;
            overflow-x: auto !important;
            overflow-y: hidden !important;
            padding-bottom: 2px !important;
          }
        }

        /* Mode Hemat Kertas: line spacing sangat rapat (1.05) + spasi elemen ringkas di layar & cetak */
        .print-soal-content.print-hemat-kertas {
          line-height: 1.05 !important;
        }
        .print-soal-content.print-hemat-kertas :is(p, div, span, li, td, th, h1, h2, h3, h4):not(.katex *):not(.math-visual):not(.math-visual *):not(.print-lj-bubble) {
          line-height: 1.05 !important;
        }
        .print-soal-content.print-hemat-kertas .katex,
        .print-soal-content.print-hemat-kertas .math-visual {
          line-height: 1.2 !important;
        }
        .print-soal-content.print-hemat-kertas p {
          margin-top: 0 !important;
          margin-bottom: 1.5px !important;
        }
        .print-soal-content.print-hemat-kertas p:last-child {
          margin-bottom: 0 !important;
        }
        .print-soal-content.print-hemat-kertas .print-soal-header {
          margin-bottom: 5px !important;
          padding-bottom: 3px !important;
        }
        .print-soal-content.print-hemat-kertas .school-letterhead-root .letterhead-divider-double {
          margin: 2px 0 3px 0 !important;
        }
        .print-soal-content.print-hemat-kertas .formal-title-container {
          margin: 1px 0 2px 0 !important;
        }
        .print-soal-content.print-hemat-kertas .formal-id-block {
          margin: 2px auto 3px auto !important;
        }
        .print-soal-content.print-hemat-kertas .print-petunjuk-container {
          margin-top: 2px !important;
          margin-bottom: 4px !important;
          font-size: 11px !important;
        }
        .print-soal-content.print-hemat-kertas .print-petunjuk-list li {
          margin-top: 0 !important;
          margin-bottom: 0.5px !important;
        }
        .print-soal-content.print-hemat-kertas .print-selamat-bekerja {
          margin-top: 3px !important;
          margin-bottom: 4px !important;
        }
        .print-soal-content.print-hemat-kertas .print-question-card {
          margin-bottom: 0 !important;
          padding-bottom: 0 !important;
        }
        .print-soal-content.print-hemat-kertas .print-info-card {
          padding: 6px 10px !important;
          margin-top: 2px !important;
          margin-bottom: 2px !important;
        }
        .print-soal-content.print-hemat-kertas .print-question-options {
          margin-top: 2px !important;
          row-gap: 1px !important;
        }
        .print-soal-content.print-hemat-kertas .print-question-options > * + * {
          margin-top: 1px !important;
        }
        .print-soal-content.print-hemat-kertas th,
        .print-soal-content.print-hemat-kertas td {
          padding: 2px 5px !important;
        }
        .print-soal-content.print-hemat-kertas .print-lj-student-inner {
          padding: 5px 8px !important;
        }
        .print-soal-content.print-hemat-kertas .print-lj-essay-card {
          padding: 5px 8px !important;
        }
        .print-soal-content.print-hemat-kertas .print-lj-table th,
        .print-soal-content.print-hemat-kertas .print-lj-table td {
          padding: 1.5px 3px !important;
          font-size: 8pt !important;
          line-height: 1.05 !important;
        }

        .print-lj-columns {
          column-fill: balance !important;
        }
        .print-lj-columns > * {
          break-inside: avoid !important;
          -webkit-column-break-inside: avoid !important;
        }
      `;
      document.head.appendChild(style);

      return () => {
        const existingStyle = document.getElementById("print-style");
        if (existingStyle) existingStyle.remove();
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

  const renderFormattedHtml = (rawHtml: string) => {
    if (!rawHtml) return "";
    const sanitized = sanitizeHtml(rawHtml, { forPrint: true });
    return renderMathInHtml(sanitized);
  };

  const isInfoItem = (q: any): boolean => {
    if (!q) return false;
    const t = (q.questionType || q.type || "").toString().trim().toUpperCase();
    return t === "INFO" || t === "KETERANGAN" || t === "INFORMASI";
  };

  const currentYear = new Date().getFullYear();
  const academicYear = formatExamAcademicYear(exam.config);
  const formattedDayDate = formatExamIndonesianDayDate(exam.config);
  const formattedTimeAllocation = formatExamTimeAllocation(exam.config);
  const resolvedDefaultAcademicYear =
    academicYear || `${currentYear}/${currentYear + 1}`;
  const allQuestions = exam.questions || [];
  const actualQuestionsCount = allQuestions.filter((q) => !isInfoItem(q)).length;
  const infoCount = allQuestions.filter((q) => isInfoItem(q)).length;
  const dynamicPetunjuk = generateDynamicPetunjukUmum(allQuestions);

  return createPortal(
    <div className="print-soal-modal-wrapper fixed inset-0 bg-white z-[9999] overflow-y-auto overflow-x-hidden print:static print:overflow-visible">
      {/* Screen Toolbar */}
      <div className="no-print sticky top-0 w-full max-w-full bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 px-3 py-2 sm:px-4 sm:py-3 flex flex-col sm:flex-row sm:justify-between sm:items-center shadow-sm z-20 gap-2 sm:gap-3">
        {/* Row 1 (Mobile): Title + Metadata + Close Button */}
        <div className="flex items-center justify-between gap-2 min-w-0 sm:flex-1">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <div className="p-1.5 sm:p-2 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-lg sm:rounded-xl shrink-0">
              <PrinterIcon className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm sm:text-base font-bold text-slate-800 dark:text-white truncate">
                Pratinjau Cetak Naskah Soal
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                <span className="sm:hidden">
                  {exam.config?.subject || "Ujian"} · {actualQuestionsCount} Soal{isCompactPaper ? " · Hemat Kertas" : ""}
                </span>
                <span className="hidden sm:inline">
                  {exam.config?.subject || "Ujian"} • {actualQuestionsCount} Butir Soal •{" "}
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
            onClick={() => setIsTwoColOptions(!isTwoColOptions)}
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
            <span className="sm:hidden">{isTwoColOptions ? "✓ 2 Kolom" : "1 Kolom"}</span>
            <span className="hidden sm:inline">
              {isTwoColOptions ? "✓ 2 Kolom" : "1 Kolom"}
            </span>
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
            onClick={() => setIncludeAnswerSheet((prev) => !prev)}
            className={`min-h-[36px] sm:min-h-0 inline-flex items-center justify-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold border whitespace-nowrap shrink-0 transition-all cursor-pointer ${
              includeAnswerSheet
                ? "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-900/40 dark:text-emerald-300 dark:border-emerald-700"
                : "bg-white text-slate-600 border-slate-300 dark:bg-slate-700 dark:text-slate-300"
            }`}
            title="Sertakan Lembar Jawaban Siswa di bagian paling akhir dokumen"
          >
            <FileCheck2 className="w-3.5 h-3.5 shrink-0 sm:hidden" />
            <span className="sm:hidden">
              {includeAnswerSheet ? "✓ LJK" : "LJK"}
            </span>
            <span className="hidden sm:inline">
              {includeAnswerSheet ? "✓ Lembar Jawaban" : "Tanpa Lembar Jawaban"}
            </span>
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
        className={`print-soal-content ${isCompactPaper ? "print-hemat-kertas" : ""} w-full max-w-[794px] mx-auto bg-white px-3 py-4 sm:px-[14mm] sm:py-[12mm] print:px-0 print:py-0 text-black box-border`}
        ref={printContainerRef}
      >
        {/* Render Kop Sekolah Resmi jika mode "kop", atau Kop Soal Standar jika mode "default" */}
        {headerMode === "kop" ? (
          <>
            <div className="print-soal-header mb-2.5 print:mb-1 pb-0.5 min-w-0 max-w-full">
              <FormalPrintDocHeader
                profile={profile}
                examType={exam.config?.examType}
                academicYear={academicYear}
                documentTitle="LEMBAR SOAL"
                identityFields={[
                  { label: "MATA PELAJARAN", value: exam.config?.subject || "-" },
                  { label: "KELAS", value: exam.config?.classLevel || "-" },
                  { label: "HARI, TANGGAL", value: formattedDayDate },
                  { label: "WAKTU", value: formattedTimeAllocation },
                ]}
              />
            </div>

            {/* Dynamic General Instructions (Baku tanpa kotak latar) */}
            <div className="print-petunjuk-container mb-3 print:mb-2 text-[11px] sm:text-[13px] print:text-[8.5pt] text-black leading-relaxed">
              <h2 className="print-petunjuk-title text-center font-bold uppercase tracking-wider mb-1">
                PETUNJUK UMUM
              </h2>
              <ol className="print-petunjuk-list list-decimal pl-5 sm:pl-6 print:pl-6 space-y-0.5 max-w-3xl mx-auto">
                {dynamicPetunjuk.map((item, idx) => (
                  <li key={idx} className="pl-1">
                    {item}
                  </li>
                ))}
              </ol>
              <p className="print-selamat-bekerja text-center font-semibold mt-3 mb-2 tracking-wide">
                ------Selamat Bekerja------
              </p>
            </div>
          </>
        ) : (
          <>
            {/* Official Indonesian School Exam Header (Kop Soal Standar) */}
            <div className="print-soal-header mb-4 sm:mb-5 print:mb-5 border-b-2 border-black pb-2.5 sm:pb-3 print:pb-3">
              <div className="flex items-center justify-between gap-2 border-b border-black pb-2 mb-2">
                <div className="text-left min-w-0 flex-1">
                  <h2 className="text-xs sm:text-sm print:text-sm font-extrabold uppercase tracking-wide text-black leading-tight break-words">
                    {exam.authorSchool || profile?.school || "UJIAN SEKOLAH / ASESMEN AKADEMIK"}
                  </h2>
                  <p className="text-[10px] sm:text-[11px] print:text-[11px] font-semibold text-slate-700">
                    TAHUN PELAJARAN {resolvedDefaultAcademicYear}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="inline-block px-2 sm:px-2.5 print:px-2.5 py-0.5 border border-black font-bold text-[10px] sm:text-[11px] print:text-[11px] uppercase tracking-wider whitespace-nowrap">
                    NASKAH SOAL
                  </span>
                </div>
              </div>

              <h1 className="text-sm sm:text-base print:text-base font-black uppercase tracking-wider text-black text-center my-1.5 break-words">
                {exam.config?.examType || "PENILAIAN AKHIR SEMESTER"} - {exam.config?.subject || ""}
              </h1>

              <div className="grid grid-cols-2 gap-x-3 sm:gap-x-6 print:gap-x-6 gap-y-1 text-left text-[10.5px] sm:text-xs print:text-xs font-medium border-t border-slate-300 pt-2 mt-2">
                <div className="min-w-0 break-words">
                  <span className="font-bold">Mata Pelajaran:</span> {exam.config?.subject || "-"}
                </div>
                <div className="min-w-0 break-words">
                  <span className="font-bold">Alokasi Waktu:</span> {formattedTimeAllocation || "Sesuai Jadwal"}
                </div>
                <div className="min-w-0 break-words">
                  <span className="font-bold">Kelas / Jenjang:</span> {exam.config?.classLevel || "-"}
                </div>
                <div className="min-w-0 break-words">
                  <span className="font-bold">Jumlah Soal:</span> {actualQuestionsCount} Butir ({exam.code})
                </div>
                {formattedDayDate && (
                  <div className="col-span-2 min-w-0 break-words">
                    <span className="font-bold">Hari, Tanggal:</span> {formattedDayDate}
                  </div>
                )}
              </div>
            </div>

            {/* General Instruction */}
            <div className="mb-4 p-2 bg-slate-50 border border-slate-300 rounded text-[10.5px] sm:text-[11px] print:text-[11px] leading-tight text-slate-800">
              <span className="font-bold">PETUNJUK UMUM:</span> Periksa dan bacalah lembar soal dengan teliti sebelum menjawab. Laporkan kepada pengawas jika terdapat butir soal yang kurang jelas atau tidak lengkap.
            </div>
          </>
        )}

        {/* Questions List */}
        <div className={`print-questions-list min-w-0 max-w-full ${isCompactPaper ? "space-y-1.5" : "space-y-4"}`}>
          {allQuestions.map((q, idx) => {
            const isInfo = isInfoItem(q);
            const questionNumber = allQuestions
              .slice(0, idx)
              .filter((item) => !isInfoItem(item)).length + 1;

            if (isInfo) {
              return (
                <div 
                  key={q.id || idx} 
                  className="print-info-card break-inside-avoid bg-blue-50/70 border border-blue-200 print:border-blue-700/60 rounded-lg p-3 sm:p-4 print:p-[10px_14px] my-3 border-l-4 border-l-blue-600 min-w-0 max-w-full"
                >
                  {/* Stem / Stimulus (dengan 3D blueprint inline pada baris [STIMULUS] bila tersedia) */}
                  {(() => {
                    const formatted = renderFormattedHtml(q.questionText);
                    const split = q.scene3d
                      ? splitHtmlByScene3dMarker(formatted)
                      : { parts: [formatted], hasMarker: false };
                    return (
                      <>
                        {split.parts.map((part, pIdx) => (
                          <React.Fragment key={pIdx}>
                            <div
                              className="text-black font-normal text-[11.5px] sm:text-sm print:text-sm leading-relaxed min-w-0 max-w-full break-words"
                              dangerouslySetInnerHTML={{ __html: part }}
                            />
                            {pIdx < split.parts.length - 1 && q.scene3d && (
                              <Scene3DViewer scene={q.scene3d} forPrint={true} />
                            )}
                          </React.Fragment>
                        ))}
                        {/* Chart Visual Stimulus */}
                        {q.chartData && (
                          <PrintChartRenderer data={q.chartData} />
                        )}
                        {/* Static 3D Blueprint Stimulus fallback */}
                        {q.scene3d && !split.hasMarker && (
                          <Scene3DViewer scene={q.scene3d} forPrint={true} />
                        )}
                      </>
                    );
                  })()}

                  {/* Image Stimulus */}
                  {getSafeImageUrl(q.imageUrl) && (
                    <div className="my-2 max-w-sm">
                      <img 
                        src={getSafeImageUrl(q.imageUrl)!} 
                        alt="Gambar Keterangan" 
                        className="max-w-full max-h-48 object-contain rounded border border-slate-200 print:border-black" 
                        onError={(e) => {
                          (e.currentTarget as HTMLElement).style.display = "none";
                        }}
                      />
                    </div>
                  )}

                  {/* Audio Stimulus Note */}
                  {q.audioUrl && (
                    <div className="my-2 p-1.5 bg-white rounded text-xs text-slate-700 border border-slate-300 inline-flex items-center gap-2">
                      <span className="font-bold">[Audio]:</span>
                      <span className="text-slate-500 break-all">{q.audioUrl}</span>
                    </div>
                  )}
                </div>
              );
            }

            return (
              <div key={q.id || idx} className="print-question-card min-w-0 max-w-full">
                <div className="print-question-stem flex gap-1.5 sm:gap-2.5 print:gap-2.5 items-start min-w-0 max-w-full">
                  <span className="font-bold w-5 sm:w-6 print:w-6 text-right shrink-0 select-none text-[11.5px] sm:text-sm print:text-sm pt-0.5 tabular-nums">
                    {questionNumber}.
                  </span>
                  <div className="flex-1 min-w-0 max-w-full text-[11.5px] sm:text-sm print:text-sm text-black leading-relaxed break-words">
                    {/* Question Stem / Stimulus (dengan 3D blueprint inline pada baris [STIMULUS] bila tersedia) */}
                    {(() => {
                      const formatted = renderFormattedHtml(q.questionText);
                      const split = q.scene3d
                        ? splitHtmlByScene3dMarker(formatted)
                        : { parts: [formatted], hasMarker: false };
                      return (
                        <>
                          {split.parts.map((part, pIdx) => (
                            <React.Fragment key={pIdx}>
                              <div
                                className="text-black font-normal min-w-0 max-w-full"
                                dangerouslySetInnerHTML={{ __html: part }}
                              />
                              {pIdx < split.parts.length - 1 && q.scene3d && (
                                <Scene3DViewer scene={q.scene3d} forPrint={true} />
                              )}
                            </React.Fragment>
                          ))}
                          {/* Chart Visual Stimulus (Dedicated Print Chart Renderer) */}
                          {q.chartData && (
                            <PrintChartRenderer data={q.chartData} />
                          )}
                          {/* Static 3D Blueprint Stimulus fallback */}
                          {q.scene3d && !split.hasMarker && (
                            <Scene3DViewer scene={q.scene3d} forPrint={true} />
                          )}
                        </>
                      );
                    })()}

                    {/* Image Stimulus */}
                    {getSafeImageUrl(q.imageUrl) && (
                      <div className="my-2 max-w-sm">
                        <img 
                          src={getSafeImageUrl(q.imageUrl)!} 
                          alt="Gambar Soal" 
                          className="max-w-full max-h-48 object-contain rounded border border-slate-200" 
                          onError={(e) => {
                            (e.currentTarget as HTMLElement).style.display = "none";
                          }}
                        />
                      </div>
                    )}

                    {/* Audio Stimulus Note */}
                    {q.audioUrl && (
                      <div className="my-2 p-2 bg-slate-50 rounded text-xs text-slate-700 border border-slate-300 inline-flex items-center gap-2 max-w-full">
                        <span className="font-bold shrink-0">[Audio Soal]:</span>
                        <span className="text-slate-500 break-all">{q.audioUrl}</span>
                      </div>
                    )}

                    {/* Listening Script Note for Teacher Print */}
                    {q.listeningScript && (
                      <div className="my-2 p-2 bg-slate-50 rounded text-xs text-slate-700 border border-slate-300 block max-w-full">
                        <span className="font-bold block mb-1 text-slate-800">[Naskah Menyimak / Listening]:</span>
                        <p className="whitespace-pre-line text-slate-600 font-sans italic">{q.listeningScript}</p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Question Answer Area (Sibling to stem so stem on page 1 + options on page 2 can paginate cleanly) */}
                <div className="print-question-answer-area pl-4 sm:pl-[34px] print:pl-[34px] min-w-0 max-w-full text-[11.5px] sm:text-sm print:text-sm text-black leading-relaxed">
                  {/* Multiple Choice Options */}
                  {q.questionType === "MULTIPLE_CHOICE" && q.options && (
                    <div
                      className={`print-question-options min-w-0 max-w-full ${
                        isTwoColOptions && shouldRenderTwoColumns(q.options)
                          ? "grid grid-cols-2 gap-x-3 sm:gap-x-6 print:gap-x-6 gap-y-1 mt-1.5 pl-2 sm:pl-6 print:pl-6"
                          : "space-y-1 mt-1.5 pl-2 sm:pl-6 print:pl-6"
                      }`}
                    >
                      {q.options.map((opt, oIdx) => (
                        <div key={oIdx} className="print-option-row flex gap-1.5 sm:gap-2 print:gap-2 items-baseline text-[11px] sm:text-[13px] print:text-[13px] min-w-0 max-w-full">
                          <span className="font-bold shrink-0 text-black">
                            {String.fromCharCode(65 + oIdx)}.
                          </span>
                          <div className="flex-1 min-w-0 max-w-full text-black font-normal break-words">
                            <div
                              className="option-content min-w-0 max-w-full"
                              dangerouslySetInnerHTML={{ __html: renderFormattedHtml(opt) }}
                            />
                            {(() => {
                              const safeOptImg = getSafeImageUrl(q.optionImages?.[oIdx]);
                              if (!safeOptImg) return null;
                              return (
                                <img
                                  src={safeOptImg}
                                  alt={`Opsi ${String.fromCharCode(65 + oIdx)}`}
                                  className="max-w-[100px] max-h-[100px] object-contain mt-1 rounded border border-slate-200"
                                  onError={(e) => {
                                    (e.currentTarget as HTMLElement).style.display = "none";
                                  }}
                                />
                              );
                            })()}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Complex Multiple Choice Options */}
                  {q.questionType === "COMPLEX_MULTIPLE_CHOICE" && q.options && (
                    <div className="print-question-options space-y-1.5 mt-2 pl-2 sm:pl-6 print:pl-6 min-w-0 max-w-full">
                      {!/lebih\s+dari\s+satu|pilih(?:lah)?\s+(?:semua|beberapa|dua|2|tiga|3|empat|4)\s+(?:jawaban|pernyataan|opsi|pilihan)|centang(?:lah)?\s+(?:pada\s+)?(?:setiap|semua|lebih\s+dari\s+satu)/i.test(
                        (q.questionText || "").replace(/<[^>]+>/g, " "),
                      ) && (
                        <p className="text-[10.5px] sm:text-[11px] print:text-[11px] italic text-slate-600 mb-1">
                          (Pilih lebih dari satu jawaban yang benar)
                        </p>
                      )}
                      {q.options.map((opt, oIdx) => (
                        <div key={oIdx} className="print-option-row flex gap-2 items-start text-[11px] sm:text-[13px] print:text-[13px] min-w-0 max-w-full">
                          <div className="w-3.5 h-3.5 border border-black rounded-sm shrink-0 mt-0.5"></div>
                          <div className="flex-1 min-w-0 max-w-full text-black font-normal break-words">
                            <div
                              className="option-content min-w-0 max-w-full"
                              dangerouslySetInnerHTML={{ __html: renderFormattedHtml(opt) }}
                            />
                            {(() => {
                              const safeOptImg = getSafeImageUrl(q.optionImages?.[oIdx]);
                              if (!safeOptImg) return null;
                              return (
                                <img
                                  src={safeOptImg}
                                  alt="Opsi"
                                  className="max-w-[100px] max-h-[100px] object-contain mt-1 rounded border border-slate-200"
                                  onError={(e) => {
                                    (e.currentTarget as HTMLElement).style.display = "none";
                                  }}
                                />
                              );
                            })()}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Fill In The Blank */}
                  {q.questionType === "FILL_IN_THE_BLANK" && (
                    <div className="mt-2 text-xs italic text-slate-700 max-w-full overflow-hidden break-all">
                      Jawaban: ..........................................................................................................................................
                    </div>
                  )}

                  {/* Essay */}
                  {q.questionType === "ESSAY" && (
                    <div className="mt-2 space-y-3">
                      <div className="border-b border-black border-dashed"></div>
                      <div className="border-b border-black border-dashed"></div>
                      <div className="border-b border-black border-dashed"></div>
                    </div>
                  )}

                  {/* True / False Table */}
                  {q.questionType === "TRUE_FALSE" && q.trueFalseRows && (
                    <div className="print-table-scroll mt-2 pl-2 sm:pl-6 print:pl-6 max-w-full overflow-x-auto print:overflow-visible">
                      <table className="w-full border-collapse border border-black text-[10.5px] sm:text-[11px] print:text-[11px] table-fixed">
                        <thead>
                          <tr className="bg-slate-100">
                            <th className="border border-black px-2 py-1.5 text-left font-bold">Pernyataan</th>
                            <th className="border border-black px-1 py-1.5 w-[56px] sm:w-[75px] print:w-[75px] text-center font-bold">
                              {(q.categoryLabels && q.categoryLabels[0]) || "Benar"}
                            </th>
                            <th className="border border-black px-1 py-1.5 w-[56px] sm:w-[75px] print:w-[75px] text-center font-bold">
                              {(q.categoryLabels && q.categoryLabels[1]) || "Salah"}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {q.trueFalseRows.map((row, rIdx) => (
                            <tr key={rIdx}>
                              <td 
                                className="border border-black px-2 py-1.5 leading-snug" 
                                dangerouslySetInnerHTML={{ __html: renderFormattedHtml(row.text) }}
                              />
                              <td className="border border-black px-1 py-1.5 text-center w-[56px] sm:w-[75px] print:w-[75px]">
                                <div className="w-3.5 h-3.5 border border-black rounded-full mx-auto"></div>
                              </td>
                              <td className="border border-black px-1 py-1.5 text-center w-[56px] sm:w-[75px] print:w-[75px]">
                                <div className="w-3.5 h-3.5 border border-black rounded-full mx-auto"></div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Matching Pairs */}
                  {q.questionType === "MATCHING" && q.matchingPairs && (
                    <div className="print-table-scroll mt-2 pl-2 sm:pl-6 print:pl-6 max-w-full overflow-x-auto print:overflow-visible">
                      <table className="w-full border-collapse border border-black text-[10.5px] sm:text-xs print:text-xs">
                        <thead>
                          <tr className="bg-slate-100">
                            <th className="border border-black px-2 sm:px-3 print:px-3 py-1.5 text-left font-bold w-1/2">Pernyataan / Soal</th>
                            <th className="border border-black px-2 sm:px-3 print:px-3 py-1.5 text-left font-bold w-1/2">Pasangan Jawaban</th>
                          </tr>
                        </thead>
                        <tbody>
                          {q.matchingPairs.map((pair, pIdx) => (
                            <tr key={pIdx}>
                              <td className="border border-black px-2 sm:px-3 print:px-3 py-1.5">
                                <span className="font-bold mr-1">({pIdx + 1})</span>
                                <span dangerouslySetInnerHTML={{ __html: renderFormattedHtml(pair.left) }} />
                              </td>
                              <td className="border border-black px-2 sm:px-3 print:px-3 py-1.5">
                                <span className="font-bold mr-1">({String.fromCharCode(65 + pIdx)})</span>
                                <span dangerouslySetInnerHTML={{ __html: renderFormattedHtml(pair.right) }} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Lampiran Akhir: Lembar Jawaban Siswa (halaman baru otomatis saat cetak) */}
        {includeAnswerSheet && (
          <PrintAnswerSheet
            exam={exam}
            profile={profile}
            headerMode={headerMode}
            academicYear={academicYear}
            formattedDayDate={formattedDayDate}
            formattedTimeAllocation={formattedTimeAllocation}
            isCompactPaper={isCompactPaper}
          />
        )}
      </div>
    </div>,
    portalRoot,
  );
};
