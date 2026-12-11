import { addDays, addMonths, addWeeks, format, parseISO } from 'date-fns';
import { vi } from 'date-fns/locale';
import { useLiveQuery } from '@/hooks/useForegroundLiveQuery';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { m } from 'motion/react';
import { memo, useMemo, useState } from 'react';
import { CADENCE_SPRING } from '@/components/ui/MotionPrimitives';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { db } from '@/db/dexie';
import {
  computeAnalytics,
  type AnalyticsPeriod,
} from '@/engines/analyticsEngine';
import { cn, formatDurationShort } from '@/lib/utils';

export interface AnalyticsViewProps {
  userId: string;
  logicalDate: string;
  nowMs: number;
}

const HEATMAP_LEVEL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-[var(--surface-2)]',
  1: 'bg-[var(--primary)]/25',
  2: 'bg-[var(--primary)]/50',
  3: 'bg-[var(--primary)]/75',
  4: 'bg-[var(--primary)]',
};

const TAG_FALLBACK_COLORS = [
  '#c2410c',
  '#047857',
  '#b45309',
  '#2563eb',
  '#be123c',
];

const PERIOD_LABELS: Record<AnalyticsPeriod, string> = {
  day: 'Ngày',
  week: 'Tuần',
  month: 'Tháng',
};

function AnalyticsViewContent({
  userId,
  logicalDate,
  nowMs,
}: AnalyticsViewProps) {
  const [period, setPeriod] = useState<AnalyticsPeriod>('week');
  const [anchorDate, setAnchorDate] = useState<string>(logicalDate);
  const [selectedHeatmapDate, setSelectedHeatmapDate] = useState<string | null>(
    null,
  );
  const [selectedStretchDate, setSelectedStretchDate] = useState<string | null>(
    null,
  );

  const analytics = useLiveQuery(
    () =>
      computeAnalytics({
        userId,
        period,
        anchorDate,
        now: new Date(nowMs),
        database: db,
      }),
    [userId, period, anchorDate, Math.floor(nowMs / 15000)],
  );

  const shiftPeriod = (dir: -1 | 1) => {
    const base = parseISO(anchorDate);
    const next =
      period === 'day'
        ? addDays(base, dir)
        : period === 'week'
          ? addWeeks(base, dir)
          : addMonths(base, dir);
    setAnchorDate(format(next, 'yyyy-MM-dd'));
  };

  const plannedVsActualChartData = useMemo(
    () =>
      analytics?.plannedVsActual.daily.map((d) => {
        const withinTargetSec = Math.max(0, d.actualSec - d.overtimeSec);
        return {
          day: format(parseISO(d.date), period === 'month' ? 'dd' : 'EEE', {
            locale: vi,
          }),
          actualHours: Number((withinTargetSec / 3600).toFixed(2)),
          overtimeHours: Number((d.overtimeSec / 3600).toFixed(2)),
          plannedHours: Number((d.plannedSec / 3600).toFixed(2)),
        };
      }) ?? [],
    [analytics, period],
  );

  const hoursChartData = useMemo(
    () =>
      analytics?.peakFocusHours.map((h) => ({
        hour: `${String(h.hour).padStart(2, '0')}h`,
        minutes: Math.round(h.totalSec / 60),
      })) ?? [],
    [analytics],
  );

  if (!analytics) {
    return (
      <div className="py-12 text-center text-xs text-[var(--muted-text)]">
        Đang tính toán thống kê...
      </div>
    );
  }

  const targetPct =
    analytics.plannedVsActual.plannedSec > 0
      ? Math.round(
          (analytics.plannedVsActual.actualSec /
            analytics.plannedVsActual.plannedSec) *
            100,
        )
      : 0;

  const selectedHeatmapCell = selectedHeatmapDate
    ? analytics.heatmap.find((c) => c.date === selectedHeatmapDate)
    : undefined;

  const selectedStretchDay = selectedStretchDate
    ? analytics.stretchAdherence.daily.find((d) => d.date === selectedStretchDate)
    : undefined;

  return (
    <div className="analytics-view">
      {/* Header + Period Controls */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
        <div>
          <h1 className="text-[26px] lg:text-3xl font-bold tracking-tight leading-tight">
            Thống kê
          </h1>
          <p className="text-xs text-[var(--muted-text)] mt-1 tabnums">
            {analytics.startDate} → {analytics.endDate} · Hiệu suất, khung giờ vàng &amp; giãn cơ
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {anchorDate !== logicalDate && (
            <button
              type="button"
              onClick={() => setAnchorDate(logicalDate)}
              className="min-h-10 lg:min-h-8 px-3 rounded-full border border-[var(--border)] bg-[var(--surface)] text-xs font-medium text-[var(--primary)] hover:border-[var(--primary)]"
            >
              Kỳ hiện tại
            </button>
          )}

          <div className="inline-flex items-center gap-1 p-1 rounded-xl border border-[var(--border)] bg-[var(--surface)]">
            <button
              type="button"
              aria-label="Kỳ trước"
              onClick={() => shiftPeriod(-1)}
              className="min-h-10 min-w-10 lg:min-h-7 lg:min-w-7 rounded-lg grid place-items-center text-[var(--muted-text)] hover:bg-[var(--surface-2)]"
            >
              <ChevronLeft size={16} />
            </button>
            {(['day', 'week', 'month'] as const).map((p) => {
              const active = period === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={cn(
                    'relative min-h-10 lg:min-h-7 px-3 lg:px-2.5 rounded-lg text-xs transition-colors',
                    active
                      ? 'text-[var(--text)] font-semibold'
                      : 'text-[var(--muted-text)] hover:text-[var(--text)]',
                  )}
                >
                  {active && (
                    <m.span
                      layoutId="analytics-period-pill"
                      aria-hidden="true"
                      transition={CADENCE_SPRING.pill}
                      className="absolute inset-0 rounded-lg bg-[var(--surface-2)]"
                    />
                  )}
                  <span className="relative z-10">{PERIOD_LABELS[p]}</span>
                </button>
              );
            })}
            <button
              type="button"
              aria-label="Kỳ sau"
              onClick={() => shiftPeriod(1)}
              className="min-h-10 min-w-10 lg:min-h-7 lg:min-w-7 rounded-lg grid place-items-center text-[var(--muted-text)] hover:bg-[var(--surface-2)]"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
          <div className="text-xs font-medium text-[var(--muted-text)]">
            Tỷ lệ hoàn thành
          </div>
          <strong className="block text-xl font-bold text-[var(--primary)] tabnums mt-1">
            {analytics.completion.completionPct}%
          </strong>
          <span className="text-[11px] text-[var(--muted-text)] tabnums">
            {analytics.completion.completedCount} / {analytics.completion.totalCount} việc
          </span>
        </div>

        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
          <div className="text-xs font-medium text-[var(--muted-text)]">
            Thời gian tập trung
          </div>
          <strong className="block text-xl font-bold text-[var(--text)] tabnums mt-1">
            {formatDurationShort(analytics.plannedVsActual.actualSec)}
          </strong>
          <span className="text-[11px] text-[var(--muted-text)] tabnums">
            {analytics.plannedVsActual.plannedSec > 0
              ? `${targetPct}% mục tiêu (${formatDurationShort(analytics.plannedVsActual.plannedSec)})`
              : 'Chưa đặt mục tiêu'}
          </span>
        </div>

        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
          <div className="text-xs font-medium text-[var(--muted-text)]">
            Chuỗi ngày đạt
          </div>
          <strong className="block text-xl font-bold text-[var(--green)] tabnums mt-1">
            {analytics.streak.currentStreak} ngày
          </strong>
          <span className="text-[11px] text-[var(--muted-text)] tabnums">
            Kỷ lục: {analytics.streak.bestStreak} ngày (≥{analytics.streak.thresholdPct}%)
          </span>
        </div>

        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
          <div className="text-xs font-medium text-[var(--muted-text)]">
            Tổng làm thêm
          </div>
          <strong className="block text-xl font-bold text-[var(--amber)] tabnums mt-1">
            {formatDurationShort(analytics.plannedVsActual.overtimeSec)}
          </strong>
          <span className="text-[11px] text-[var(--muted-text)]">
            Vượt mục tiêu trong kỳ
          </span>
        </div>
      </div>

      {/* Bento Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {/* 1. Planned vs Actual (+ Overtime) */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-3">
            <h2 className="text-sm font-semibold">Kế hoạch &amp; Thực tế</h2>
            <p className="text-[11px] text-[var(--muted-text)]">
              Giờ thực tế, làm thêm (vàng) và mục tiêu (nét đứt)
            </p>
          </div>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={plannedVsActualChartData}
                margin={{ top: 8, right: 6, left: -24, bottom: 0 }}
              >
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="day"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--muted-text)', fontSize: 10 }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--muted-text)', fontSize: 10 }}
                />
                <Tooltip
                  contentStyle={{
                    background: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: 12,
                    fontSize: 11,
                    color: 'var(--text)',
                    boxShadow: '0 8px 24px rgba(14, 13, 11, 0.14)',
                  }}
                />
                <Bar
                  dataKey="actualHours"
                  name="Thực tế (giờ)"
                  stackId="a"
                  fill="var(--primary)"
                  radius={[3, 3, 0, 0]}
                />
                <Bar
                  dataKey="overtimeHours"
                  name="Làm thêm (giờ)"
                  stackId="a"
                  fill="var(--amber)"
                  radius={[3, 3, 0, 0]}
                />
                <Line
                  type="monotone"
                  dataKey="plannedHours"
                  name="Mục tiêu (giờ)"
                  stroke="var(--faint)"
                  strokeDasharray="4 4"
                  dot={false}
                  strokeWidth={1.5}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <details className="lg:hidden mt-2 text-xs text-[var(--muted-text)]">
            <summary className="min-h-11 flex items-center cursor-pointer font-medium">
              Xem số liệu theo ngày
            </summary>
            <div className="overflow-x-auto">
              <table className="w-full text-left tabnums">
                <thead>
                  <tr>
                    <th className="py-1">Ngày</th>
                    <th>Thực tế (h)</th>
                    <th>Thêm giờ (h)</th>
                    <th>Mục tiêu (h)</th>
                  </tr>
                </thead>
                <tbody>
                  {plannedVsActualChartData.map((day, index) => (
                    <tr key={index} className="border-t border-[var(--border)]">
                      <td className="py-1">{day.day}</td>
                      <td>{day.actualHours}</td>
                      <td>{day.overtimeHours}</td>
                      <td>{day.plannedHours}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>

        {/* 2. Time by Tag */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-3">
            <h2 className="text-sm font-semibold">Phân bổ theo nhãn</h2>
            <p className="text-[11px] text-[var(--muted-text)]">
              Thời gian tập trung theo từng nhãn công việc
            </p>
          </div>
          {analytics.timeByTag.length === 0 ? (
            <div className="h-44 grid place-items-center text-xs text-[var(--muted-text)]">
              Chưa có dữ liệu phiên làm việc trong kỳ.
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:h-44">
              <div className="w-full sm:w-1/2 h-40 sm:h-full relative">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={analytics.timeByTag}
                      dataKey="totalSec"
                      nameKey="tagName"
                      innerRadius="62%"
                      outerRadius="88%"
                      paddingAngle={3}
                      stroke="none"
                    >
                      {analytics.timeByTag.map((entry, idx) => (
                        <Cell
                          key={entry.tagName}
                          fill={
                            entry.color ??
                            TAG_FALLBACK_COLORS[idx % TAG_FALLBACK_COLORS.length]
                          }
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val) => formatDurationShort(Number(val))}
                      contentStyle={{
                        background: 'var(--surface)',
                        border: '1px solid var(--border)',
                        borderRadius: 10,
                        fontSize: 11,
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex-1 space-y-2 overflow-y-auto max-h-40">
                {analytics.timeByTag.map((item, idx) => (
                  <div
                    key={item.tagName}
                    className="flex items-center justify-between text-xs gap-2"
                  >
                    <span className="inline-flex items-center gap-1.5 truncate text-[var(--muted-text)]">
                      <i
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{
                          backgroundColor:
                            item.color ??
                            TAG_FALLBACK_COLORS[idx % TAG_FALLBACK_COLORS.length],
                        }}
                      />
                      <span className="truncate">{item.tagName}</span>
                    </span>
                    <span className="tabnums text-xs font-medium shrink-0">
                      {formatDurationShort(item.totalSec)} ({item.pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* 3. 12-Week Focus Heatmap */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-3">
            <h2 className="text-sm font-semibold">Độ đều đặn (12 tuần)</h2>
            <p className="text-[11px] text-[var(--muted-text)]">
              Chạm vào ô bất kỳ để xem thời gian tập trung của ngày đó
            </p>
          </div>
          <div className="overflow-x-auto pb-1">
            <div className="inline-grid grid-rows-7 grid-flow-col gap-1.5">
              {analytics.heatmap.map((cell) => {
                const active = selectedHeatmapDate === cell.date;
                return (
                  <button
                    key={cell.date}
                    type="button"
                    aria-label={`${cell.date}: ${Math.round(cell.totalSec / 60)} phút`}
                    onClick={() => setSelectedHeatmapDate(cell.date)}
                    className={cn(
                      'w-3.5 h-3.5 aspect-square shrink-0 rounded-[3px] transition-transform',
                      HEATMAP_LEVEL_CLASSES[cell.level],
                      active && 'ring-2 ring-[var(--text)] scale-110',
                    )}
                  />
                );
              })}
            </div>
          </div>

          {selectedHeatmapCell && (
            <div className="mt-2.5 px-3 py-1.5 rounded-xl bg-[var(--surface-2)] text-xs flex items-center justify-between tabnums">
              <span className="text-[var(--muted-text)]">
                {selectedHeatmapCell.date}
              </span>
              <strong className="text-[var(--primary)]">
                {Math.round(selectedHeatmapCell.totalSec / 60)} phút tập trung
              </strong>
            </div>
          )}

          <details className="lg:hidden mt-2 text-xs text-[var(--muted-text)]">
            <summary className="min-h-11 flex items-center cursor-pointer font-medium">
              Xem danh sách 84 ngày
            </summary>
            <ul className="max-h-48 overflow-y-auto space-y-2 py-2">
              {analytics.heatmap.map((cell) => (
                <li
                  key={cell.date}
                  className="flex justify-between gap-3 tabnums"
                >
                  <span>{cell.date}</span>
                  <span>{Math.round(cell.totalSec / 60)} phút</span>
                </li>
              ))}
            </ul>
          </details>

          <div className="mt-3 flex items-center justify-end gap-1 text-[11px] text-[var(--muted-text)]">
            <span className="mr-1">Ít</span>
            {([0, 1, 2, 3, 4] as const).map((lvl) => (
              <span
                key={lvl}
                className={cn(
                  'w-2.5 h-2.5 aspect-square rounded-[2px]',
                  HEATMAP_LEVEL_CLASSES[lvl],
                )}
              />
            ))}
            <span className="ml-1">Nhiều</span>
          </div>
        </section>

        {/* 4. Peak Focus Hours (24h) */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-3">
            <h2 className="text-sm font-semibold">Khung giờ năng suất (24h)</h2>
            <p className="text-[11px] text-[var(--muted-text)]">
              Phút tập trung theo từng khung giờ trong ngày
            </p>
          </div>
          <div className="h-40 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={hoursChartData}
                margin={{ top: 8, right: 4, left: -26, bottom: 0 }}
              >
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="hour"
                  interval={3}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--muted-text)', fontSize: 10 }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--muted-text)', fontSize: 10 }}
                />
                <Tooltip
                  formatter={(v) => `${v} phút`}
                  contentStyle={{
                    background: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    fontSize: 11,
                  }}
                />
                <Bar
                  dataKey="minutes"
                  name="Phút"
                  fill="var(--primary)"
                  radius={[2, 2, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <details className="lg:hidden mt-2 text-xs text-[var(--muted-text)]">
            <summary className="min-h-11 flex items-center cursor-pointer font-medium">
              Xem số liệu theo khung giờ
            </summary>
            <div className="max-h-48 overflow-y-auto py-1">
              <table className="w-full text-left tabnums">
                <thead>
                  <tr>
                    <th className="py-1">Giờ</th>
                    <th>Phút tập trung</th>
                  </tr>
                </thead>
                <tbody>
                  {hoursChartData
                    .filter((h) => h.minutes > 0)
                    .map((h) => (
                      <tr
                        key={h.hour}
                        className="border-t border-[var(--border)]"
                      >
                        <td className="py-1">{h.hour}</td>
                        <td>{h.minutes} phút</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>

        {/* 5. Most Carried-Over Tasks */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-3">
            <h2 className="text-sm font-semibold">Việc dời ngày nhiều nhất</h2>
            <p className="text-[11px] text-[var(--muted-text)]">
              Các công việc bị chuyển sang ngày hôm sau nhiều lần
            </p>
          </div>
          {analytics.mostCarriedOver.length === 0 ? (
            <div className="py-6 text-xs text-[var(--muted-text)]">
              Không có việc nào bị dời ngày trong kỳ này.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {analytics.mostCarriedOver.slice(0, 5).map((item) => (
                <div
                  key={item.taskId}
                  className="py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="truncate text-[var(--text)]">
                    {item.title}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-[var(--amber)]/15 text-[var(--amber)] text-xs font-semibold tabnums shrink-0">
                    {item.carry_over_count}×
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 6. Stretch Adherence Card */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-2">
            <h2 className="text-sm font-semibold">Tuân thủ giãn cơ</h2>
            <p className="text-[11px] text-[var(--muted-text)]">
              Chạm cột ngày để xem số lần đã giãn cơ
            </p>
          </div>
          <div className="flex items-baseline gap-2.5 my-2">
            <strong className="text-2xl font-bold text-[var(--green)] tabnums">
              {analytics.stretchAdherence.adherencePct}%
            </strong>
            <span className="text-xs text-[var(--muted-text)] tabnums">
              {analytics.stretchAdherence.completedCount} /{' '}
              {analytics.stretchAdherence.totalTriggered} lần nhắc
            </span>
          </div>

          <div className="h-9 flex items-end gap-1.5 my-2">
            {analytics.stretchAdherence.daily.map((d) => {
              const pct =
                d.totalTriggered > 0
                  ? Math.max(
                      18,
                      Math.round((d.completedCount / d.totalTriggered) * 100),
                    )
                  : 12;
              const active = selectedStretchDate === d.date;
              return (
                <button
                  key={d.date}
                  type="button"
                  aria-label={`${d.date}: ${d.completedCount}/${d.totalTriggered} lần giãn cơ`}
                  onClick={() => setSelectedStretchDate(d.date)}
                  className={cn(
                    'flex-1 max-w-4 rounded-t transition-colors',
                    active ? 'bg-[var(--green)]' : 'bg-[var(--green)]/55',
                  )}
                  style={{ height: `${pct}%` }}
                />
              );
            })}
          </div>

          {selectedStretchDay && (
            <div className="mb-2 px-3 py-1.5 rounded-xl bg-[var(--surface-2)] text-xs flex items-center justify-between tabnums">
              <span className="text-[var(--muted-text)]">
                {selectedStretchDay.date}
              </span>
              <strong className="text-[var(--green)]">
                {selectedStretchDay.completedCount}/
                {selectedStretchDay.totalTriggered} lần hoàn thành
              </strong>
            </div>
          )}

          <div className="flex items-center gap-4 text-xs text-[var(--muted-text)] tabnums">
            <span>Hoàn thành: {analytics.stretchAdherence.completedCount}</span>
            <span>Hoãn: {analytics.stretchAdherence.snoozedCount}</span>
          </div>
        </section>
      </div>
    </div>
  );
}

export const AnalyticsView = memo(AnalyticsViewContent);
