import React, { useRef } from "react";
import { Maximize2 } from "lucide-react";
import { openVisualLightbox } from "../utils/lightboxUtils";
import { VennChart } from "./charts/VennChart";
import { RelationChart } from "./charts/RelationChart";
import { CartesianChart } from "./charts/CartesianChart";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  LabelList,
} from "recharts";
import { ChartData } from "../types";
import { useIsMobileViewport } from "../utils/viewportStore";

interface ChartRendererProps {
  data: ChartData;
  isLightbox?: boolean;
}

const COLORS = [
  "#0088FE",
  "#00C49F",
  "#FFBB28",
  "#FF8042",
  "#8884d8",
  "#82ca9d",
];

interface CustomTooltipProps {
  active?: boolean;
  payload?: { color: string; name: string; value: number | string }[];
  label?: string;
}

const CustomTooltip = ({ active, payload, label }: CustomTooltipProps) => {
  if (active && payload && payload.length) {
    return (
      <div
        style={{ colorScheme: "light", forcedColorAdjust: "none" }}
        className="bg-white/95 backdrop-blur-md p-4 border-2 border-indigo-100 shadow-2xl rounded-2xl z-[100] min-w-[200px] mx-auto transform -translate-x-1/2 left-1/2 relative text-slate-900"
      >
        <p className="font-black text-slate-800 mb-2 border-b border-slate-100 pb-2 text-center">
          {label}
        </p>
        {payload.map(
          (
            entry: { color: string; name: string; value: number | string },
            index: number,
          ) => (
            <div
              key={index}
              className="flex items-center justify-center gap-3 text-sm mt-2"
            >
              <div
                className="w-4 h-4 rounded-md shadow-sm"
                style={{ backgroundColor: entry.color }}
              />
              <span className="text-slate-600 font-medium">
                {entry.name}:
              </span>
              <span className="font-black text-indigo-600 text-base">
                {entry.value}
              </span>
            </div>
          ),
        )}
      </div>
    );
  }
  return null;
};

const BAR_CHART_MARGIN = { top: 30, right: 25, left: -10, bottom: 5 };
const EMPTY_LABELS: string[] = [];
const EMPTY_DATASETS: ChartData["datasets"] = [];

export const ChartRenderer: React.FC<ChartRendererProps> = ({ data, isLightbox = false }) => {
  const { type, title } = data;
  const labels = React.useMemo(
    () => (Array.isArray(data.labels) ? data.labels : EMPTY_LABELS),
    [data.labels],
  );
  const datasets = React.useMemo(
    () => (Array.isArray(data.datasets) ? data.datasets : EMPTY_DATASETS),
    [data.datasets],
  );
  const isMobile = useIsMobileViewport();

  const legendItems = React.useMemo(() => {
    if (type === "venn" || type === "relation") {
      return [];
    }
    if (type === "pie") {
      return labels.map((label, index) => {
        const val = datasets[0]?.data[index] ?? 0;
        return {
          value: `${label} (${val})`,
          color: COLORS[index % COLORS.length],
        };
      });
    } else {
      return datasets.map((dataset, index) => ({
        value: dataset.label,
        color:
          (Array.isArray(dataset.backgroundColor)
            ? dataset.backgroundColor[0]
            : dataset.backgroundColor) ||
          (Array.isArray(dataset.borderColor)
            ? dataset.borderColor[0]
            : dataset.borderColor) ||
          COLORS[index % COLORS.length],
      }));
    }
  }, [type, labels, datasets]);

  // Transform data for Recharts
  const chartData = React.useMemo(() => {
    return labels.map((label, index) => {
      const entry: Record<string, any> = { name: label };
      datasets.forEach((dataset) => {
        if (type === "bar" || type === "line") {
          entry[dataset.label] = Number(dataset.data[index]) || 0;
        } else {
          entry[dataset.label] = dataset.data[index];
        }
      });
      return entry;
    });
  }, [labels, datasets, type]);

  const pieData = React.useMemo(() => {
    if (type !== "pie") return [];
    return labels.map((label, index) => ({
      name: label,
      value: Number(datasets[0]?.data[index]) || 0,
    }));
  }, [type, labels, datasets]);

  const renderPieLabel = React.useCallback((props: any) => {
    const { name, percent, x, y, textAnchor, fill, value } = props;
    if (!percent || percent === 0) return null;
    const valueText = value !== undefined && value !== null ? `${value} ` : "";
    return (
      <text
        x={x}
        y={y}
        textAnchor={textAnchor}
        dominantBaseline="central"
        fill={fill}
        fontWeight={700}
        style={{ fontSize: "clamp(9px, 2.5vw, 13px)" }}
      >
        {`${name}: ${valueText}(${(percent * 100).toFixed(0)}%)`}
      </text>
    );
  }, []);

  const labelLineConfig = React.useMemo(() => {
    return { stroke: "#64748b", strokeWidth: 1 };
  }, []);

  const pieChartMargin = React.useMemo(() => {
    return {
      top: 10,
      right: isMobile ? 10 : 40,
      left: isMobile ? 10 : 40,
      bottom: 10,
    };
  }, [isMobile]);

  // Calculate Y-axis ticks based on max data value
  const yTicks = React.useMemo(() => {
    let max = 0;
    datasets.forEach((d) => {
      d.data.forEach((v) => {
        const num = Number(v);
        if (!isNaN(num) && num > max) max = num;
      });
    });

    // Fallback if no numeric max found
    if (max === 0) return undefined;

    let interval = 5;
    if (max <= 10) interval = 2;
    else if (max <= 25) interval = 5;
    else if (max <= 50) interval = 10;
    else if (max <= 100) interval = 20;
    else if (max > 100 && max <= 500) interval = 50;
    else if (max > 500) interval = 100;

    const ticks = [];
    const maxTick = Math.ceil(max / interval) * interval;
    const upperLimit = maxTick === max ? maxTick + interval : maxTick;
    for (let i = 0; i <= upperLimit; i += interval) {
      ticks.push(i);
    }
    return ticks;
  }, [datasets]);

  const yDomain =
    yTicks && yTicks.length > 0 ? [0, yTicks[yTicks.length - 1]] : undefined;

  const renderChart = () => {
    switch (type) {
      case "bar":
        return (
          <ResponsiveContainer
            width="100%"
            height="100%"
            minWidth={100}
            minHeight={isLightbox ? 280 : 220}
            debounce={120}
          >
            <BarChart
              data={chartData}
              margin={BAR_CHART_MARGIN}
              barCategoryGap="15%"
            >
              <CartesianGrid
                strokeDasharray="5 5"
                stroke="#cbd5e1"
                opacity={0.8}
              />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 12, fill: "#334155", fontWeight: 700 }}
                axisLine={{ stroke: "#64748b", strokeWidth: 1.5 }}
                tickLine={{ stroke: "#64748b" }}
                interval={0}
                angle={chartData.some((d) => String(d.name).length > 5) ? -30 : 0}
                textAnchor={chartData.some((d) => String(d.name).length > 5) ? "end" : "middle"}
                height={chartData.some((d) => String(d.name).length > 5) ? 65 : 40}
                tickMargin={6}
              />
              <YAxis
                tick={{ fontSize: 13, fill: "#475569", fontWeight: 600 }}
                axisLine={{ stroke: "#64748b", strokeWidth: 1.5 }}
                tickLine={{ stroke: "#64748b" }}
                tickMargin={5}
                width={45}
                ticks={yTicks}
                domain={yDomain}
              />
              {isLightbox && data.showTooltip !== false && (
                <Tooltip
                  content={<CustomTooltip />}
                  cursor={{ fill: "rgba(99, 102, 241, 0.08)" }}
                  wrapperStyle={{ zIndex: 1000, pointerEvents: "none" }}
                  position={{ y: 250 }}
                  allowEscapeViewBox={{ x: false, y: false }}
                />
              )}
              {datasets.map((dataset, index) => (
                <Bar
                  key={`bar-${dataset.label || "ds"}-${index}`}
                  dataKey={dataset.label}
                  fill={
                    (Array.isArray(dataset.backgroundColor)
                      ? dataset.backgroundColor[0]
                      : dataset.backgroundColor) ||
                    COLORS[index % COLORS.length]
                  }
                  maxBarSize={80}
                  isAnimationActive={false}
                >
                  <LabelList
                    dataKey={dataset.label}
                    position="top"
                    fill="#1e293b"
                    fontSize={12}
                    fontWeight={800}
                    offset={6}
                  />
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
        );
      case "line":
        return (
          <ResponsiveContainer
            width="100%"
            height="100%"
            minWidth={100}
            minHeight={isLightbox ? 280 : 220}
            debounce={120}
          >
            <LineChart data={chartData} margin={BAR_CHART_MARGIN}>
              <CartesianGrid
                strokeDasharray="5 5"
                stroke="#cbd5e1"
                opacity={0.8}
              />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 12, fill: "#334155", fontWeight: 700 }}
                axisLine={{ stroke: "#64748b", strokeWidth: 1.5 }}
                tickLine={{ stroke: "#64748b" }}
                interval={0}
                angle={chartData.some((d) => String(d.name).length > 5) ? -30 : 0}
                textAnchor={chartData.some((d) => String(d.name).length > 5) ? "end" : "middle"}
                height={chartData.some((d) => String(d.name).length > 5) ? 65 : 40}
                tickMargin={6}
              />
              <YAxis
                tick={{ fontSize: 13, fill: "#475569", fontWeight: 600 }}
                axisLine={{ stroke: "#64748b", strokeWidth: 1.5 }}
                tickLine={{ stroke: "#64748b" }}
                tickMargin={5}
                width={45}
                ticks={yTicks}
                domain={yDomain}
              />
              {isLightbox && data.showTooltip !== false && (
                <Tooltip
                  content={<CustomTooltip />}
                  cursor={{ stroke: "rgba(99, 102, 241, 0.2)", strokeWidth: 2 }}
                  wrapperStyle={{ zIndex: 1000, pointerEvents: "none" }}
                  position={{ y: 250 }}
                  allowEscapeViewBox={{ x: false, y: false }}
                />
              )}
              {datasets.map((dataset, index) => (
                <Line
                  key={`line-${dataset.label || "ds"}-${index}`}
                  type="monotone"
                  dataKey={dataset.label}
                  stroke={
                    (Array.isArray(dataset.borderColor)
                      ? dataset.borderColor[0]
                      : dataset.borderColor) || COLORS[index % COLORS.length]
                  }
                  strokeWidth={4}
                  dot={{ r: 6, strokeWidth: 2, fill: "#fff" }}
                  activeDot={{ r: 8, strokeWidth: 0 }}
                  isAnimationActive={false}
                >
                  <LabelList
                    dataKey={dataset.label}
                    position="top"
                    fill="#1e293b"
                    fontSize={11}
                    fontWeight={800}
                    offset={8}
                  />
                </Line>
              ))}
            </LineChart>
          </ResponsiveContainer>
        );
      case "venn":
        return <VennChart data={data} />;
      case "relation":
        return <RelationChart data={data} />;
      case "cartesian":
        return <CartesianChart data={data} isLightbox={isLightbox} />;
      case "pie": {
        return (
          <ResponsiveContainer
            width="100%"
            height="100%"
            minWidth={100}
            minHeight={isLightbox ? 280 : 220}
            debounce={120}
          >
            <PieChart margin={pieChartMargin}>
              <Pie
                data={pieData}
                cx="50%"
                cy="50%"
                labelLine={labelLineConfig}
                label={renderPieLabel}
                outerRadius={isMobile ? "60%" : "70%"}
                innerRadius={isMobile ? "30%" : "35%"}
                paddingAngle={5}
                fill="#8884d8"
                dataKey="value"
                isAnimationActive={false}
              >
                {pieData.map((entry, index) => (
                  <Cell
                    key={`cell-${index}`}
                    fill={COLORS[index % COLORS.length]}
                    stroke="none"
                  />
                ))}
              </Pie>
              {isLightbox && data.showTooltip !== false && (
                <Tooltip
                  content={<CustomTooltip />}
                  wrapperStyle={{ zIndex: 1000, pointerEvents: "none" }}
                  position={{ y: 250 }}
                  allowEscapeViewBox={{ x: false, y: false }}
                />
              )}
            </PieChart>
          </ResponsiveContainer>
        );
      }
    }
  };

  const chartAriaSummary = React.useMemo(() => {
    const titlePrefix = title ? ` berjudul ${title}` : "";
    if (type === "pie") {
      const total = pieData.reduce((acc, item) => acc + (Number(item.value) || 0), 0);
      const parts = pieData.slice(0, 12).map((item) => {
        const pct = total > 0 ? Math.round(((Number(item.value) || 0) / total) * 100) : 0;
        return `${item.name} sebesar ${item.value} (${pct}%)`;
      });
      return `Diagram lingkaran${titlePrefix}${parts.length > 0 ? `: ${parts.join(", ")}` : ""}.`;
    }
    if (type === "bar" || type === "line") {
      const typeLabel = type === "bar" ? "Grafik batang" : "Grafik garis";
      const points = labels.slice(0, 14).map((label, idx) => {
        const dsSummary = datasets
          .map((ds) => `${ds.label || "Nilai"} ${ds.data?.[idx] ?? 0}`)
          .join(", ");
        return `${label}: ${dsSummary}`;
      });
      return `${typeLabel}${titlePrefix}${points.length > 0 ? `. Data: ${points.join("; ")}` : ""}.`;
    }
    if (type === "venn") {
      const setNames = datasets.map((d) => d.label).filter(Boolean).join(", ");
      const items = labels.filter(Boolean).slice(0, 10).join(", ");
      return `Diagram Venn${titlePrefix}${setNames ? ` dengan himpunan ${setNames}` : ""}${items ? `, elemen: ${items}` : ""}.`;
    }
    if (type === "relation") {
      const dsSummary = datasets
        .slice(0, 8)
        .map((d) => `${d.label}: ${Array.isArray(d.data) ? d.data.join(", ") : ""}`)
        .join("; ");
      return `Diagram relasi${titlePrefix}${labels.length ? ` untuk ${labels.join(" ke ")}` : ""}${dsSummary ? `. ${dsSummary}` : ""}.`;
    }
    const dsSummary = datasets
      .slice(0, 6)
      .map((d) => d.label || (d.isFunction && d.functionStr ? `fungsi ${d.functionStr}` : "grafik"))
      .join(", ");
    return `Bidang koordinat Kartesius${titlePrefix}${dsSummary ? ` memuat ${dsSummary}` : ""}.`;
  }, [type, title, labels, datasets, pieData]);

  const chartBoxRef = useRef<HTMLDivElement>(null);

  const handleOpenFullscreen = (e?: React.MouseEvent | React.KeyboardEvent) => {
    if (e) e.stopPropagation();
    if (isLightbox) return;

    openVisualLightbox({
      chartData: data,
      title: title || "Grafik Data Soal",
    });
  };

  return (
    <div
      ref={chartBoxRef}
      data-chart-renderer="true"
      role={!isLightbox ? "button" : "img"}
      tabIndex={!isLightbox ? 0 : undefined}
      aria-label={
        !isLightbox
          ? `${chartAriaSummary} Ketuk atau tekan Enter untuk memperbesar grafik.`
          : chartAriaSummary
      }
      onClick={!isLightbox ? handleOpenFullscreen : undefined}
      onKeyDown={
        !isLightbox
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                handleOpenFullscreen(e);
              }
            }
          : undefined
      }
      style={{ colorScheme: "light", forcedColorAdjust: "none" }}
      className={`chart-renderer-container w-full ${
        isLightbox
          ? "h-full min-h-[320px] flex"
          : ["venn", "relation", "cartesian"].includes(type)
          ? "h-auto max-w-[380px] mx-auto flex cursor-pointer hover:border-indigo-400 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          : "min-h-[190px] h-[230px] sm:h-[260px] max-h-[35vh] max-w-[460px] mx-auto flex cursor-pointer hover:border-indigo-400 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      } flex-col bg-white text-slate-900 p-2.5 sm:p-3.5 my-1.5 rounded-2xl border border-dashed border-slate-300 shadow-sm transition-all relative group select-none`}
    >
      {title && (
        <h3
          aria-hidden="true"
          className="text-center font-bold mb-1 text-slate-800 tracking-tight text-sm sm:text-base shrink-0 px-2 truncate"
        >
          {title}
        </h3>
      )}
      <div
        aria-hidden="true"
        className={`w-full ${["venn", "relation", "cartesian"].includes(type) ? "flex justify-center flex-col" : "flex-1 relative min-h-[1px] min-w-[1px]"}`}
      >
        <div
          className={
            ["venn", "relation", "cartesian"].includes(type)
              ? "w-full h-auto"
              : "absolute inset-0 min-h-[1px] min-w-[1px]"
          }
        >
          {renderChart()}
        </div>
      </div>
      {data.showLegend !== false && legendItems.length > 0 && (
        <div
          aria-hidden="true"
          className="mt-1 flex flex-wrap justify-center items-center gap-x-3 gap-y-1 shrink-0"
        >
          {legendItems.map((item, index) => (
            <div
              key={`item-${index}`}
              className="flex items-center text-[11px] sm:text-[12px] font-semibold"
              style={{ color: item.color }}
            >
              <span
                className="w-2.5 h-2.5 rounded-full mr-1 shrink-0"
                style={{ backgroundColor: item.color }}
              />
              <span className="truncate max-w-[130px] sm:max-w-[180px]">
                {item.value}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
