import { addDays, addMonths, addWeeks, format, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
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
  1: 'bg-[#6366F1]/25',
  2: 'bg-[#6366F1]/50',
  3: 'bg-[#6366F1]/75',
  4: 'bg-[#6366F1]',
};

const TAG_FALLBACK_COLORS = [
  '#6366F1',
  '#10B981',
  '#F59E0B',
  '#3B82F6',
  '#EC4899',
];

function AnalyticsViewContent({
  userId,
  logicalDate,
  nowMs,
}: AnalyticsViewProps) {
  const [period, setPeriod] = useState<AnalyticsPeriod>('week');
  const [anchorDate, setAnchorDate] = useState<string>(logicalDate);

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

  const plannedVsActualChartData = useMemo(() => analytics?.plannedVsActual.daily.map((d) => {
    const withinTargetSec = Math.max(0, d.actualSec - d.overtimeSec);
    return {
      day: format(parseISO(d.date), period === 'month' ? 'dd' : 'EEE'),
      actualHours: Number((withinTargetSec / 3600).toFixed(2)),
      overtimeHours: Number((d.overtimeSec / 3600).toFixed(2)),
      plannedHours: Number((d.plannedSec / 3600).toFixed(2)),
    };
  }) ?? [], [analytics, period]);

  const hoursChartData = useMemo(() => analytics?.peakFocusHours.map((h) => ({
    hour: `${String(h.hour).padStart(2, '0')}h`,
    minutes: Math.round(h.totalSec / 60),
  })) ?? [], [analytics]);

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

  return (
    <div className="analytics-view">
      {/* Header + Period Controls */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <div className="text-[10px] font-bold tracking-widest text-[var(--faint)] uppercase">
            Your Insights · {analytics.startDate} → {analytics.endDate}
          </div>
          <h1 className="text-3xl font-bold tracking-tight mt-1.5 mb-2">
            Analytics<span className="text-[var(--indigo)]">.</span>
          </h1>
          <p className="text-xs text-[var(--muted-text)]">
            Hiệu suất làm việc, khung giờ vàng và mức độ tuân thủ giãn cơ.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] self-start sm:self-auto">
          <button
            type="button"
            aria-label="Kỳ trước"
            onClick={() => shiftPeriod(-1)}
            className="w-7 h-7 rounded grid place-items-center text-[var(--muted-text)] hover:bg-[var(--surface-2)]"
          >
            <ChevronLeft size={14} />
          </button>
          {(['day', 'week', 'month'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={cn(
                'px-2.5 py-1 rounded text-xs capitalize',
                period === p
                  ? 'bg-[var(--surface-2)] text-[var(--text)] font-medium'
                  : 'text-[var(--muted-text)]',
              )}
            >
              {p}
            </button>
          ))}
          <button
            type="button"
            aria-label="Kỳ sau"
            onClick={() => shiftPeriod(1)}
            className="w-7 h-7 rounded grid place-items-center text-[var(--muted-text)] hover:bg-[var(--surface-2)]"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
          <div className="text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase">
            Completion Rate
          </div>
          <strong className="block text-xl font-bold text-[var(--indigo)] tabnums mt-1">
            {analytics.completion.completionPct}%
          </strong>
          <span className="text-[11px] text-[var(--muted-text)] tabnums">
            {analytics.completion.completedCount} / {analytics.completion.totalCount} tasks
          </span>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
          <div className="text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase">
            Focus Time
          </div>
          <strong className="block text-xl font-bold text-[var(--text)] tabnums mt-1">
            {formatDurationShort(analytics.plannedVsActual.actualSec)}
          </strong>
          <span className="text-[11px] text-[var(--muted-text)] tabnums">
            {analytics.plannedVsActual.plannedSec > 0
              ? `${targetPct}% so với mục tiêu ${formatDurationShort(analytics.plannedVsActual.plannedSec)}`
              : 'Chưa đặt mục tiêu'}
          </span>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
          <div className="text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase">
            Current Streak
          </div>
          <strong className="block text-xl font-bold text-[var(--green)] tabnums mt-1">
            {analytics.streak.currentStreak} ngày
          </strong>
          <span className="text-[11px] text-[var(--muted-text)] tabnums">
            Kỷ lục: {analytics.streak.bestStreak} ngày (≥{analytics.streak.thresholdPct}%)
          </span>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
          <div className="text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase">
            Total Overtime
          </div>
          <strong className="block text-xl font-bold text-[var(--amber)] tabnums mt-1">
            {formatDurationShort(analytics.plannedVsActual.overtimeSec)}
          </strong>
          <span className="text-[11px] text-[var(--muted-text)]">
            Vượt target trong kỳ
          </span>
        </div>
      </div>

      {/* Bento Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {/* 1. Planned vs Actual (+ Overtime) */}
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-3">
            <h3 className="text-xs font-semibold">Planned vs. Actual</h3>
            <p className="text-[11px] text-[var(--faint)]">
              Giờ thực tế (Indigo), Overtime (Amber) &amp; Mục tiêu (nét đứt)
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
                    borderRadius: 8,
                    fontSize: 11,
                  }}
                />
                <Bar
                  dataKey="actualHours"
                  name="Actual (h)"
                  stackId="a"
                  fill="#6366F1"
                  radius={[3, 3, 0, 0]}
                />
                <Bar
                  dataKey="overtimeHours"
                  name="Overtime (h)"
                  stackId="a"
                  fill="#F59E0B"
                  radius={[3, 3, 0, 0]}
                />
                <Line
                  type="monotone"
                  dataKey="plannedHours"
                  name="Planned (h)"
                  stroke="var(--faint)"
                  strokeDasharray="4 4"
                  dot={false}
                  strokeWidth={1.5}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <details className="lg:hidden mt-2 text-xs text-[var(--muted-text)]">
            <summary className="min-h-[44px] flex items-center cursor-pointer">Xem số liệu theo ngày</summary>
            <div className="overflow-x-auto">
              <table className="w-full text-left tabnums">
                <thead><tr><th>Ngày</th><th>Thực tế (h)</th><th>Thêm giờ (h)</th><th>Mục tiêu (h)</th></tr></thead>
                <tbody>{plannedVsActualChartData.map((day, index) => (
                  <tr key={index}><td>{day.day}</td><td>{day.actualHours}</td><td>{day.overtimeHours}</td><td>{day.plannedHours}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </details>
        </section>

        {/* 2. Time by Tag */}
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-3">
            <h3 className="text-xs font-semibold">Time by Tag</h3>
            <p className="text-[11px] text-[var(--faint)]">
              Phân bổ thời gian tập trung theo tag
            </p>
          </div>
          {analytics.timeByTag.length === 0 ? (
            <div className="h-44 grid place-items-center text-xs text-[var(--faint)]">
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
                        borderRadius: 8,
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
                        className="w-2 h-2 rounded-sm shrink-0"
                        style={{
                          backgroundColor:
                            item.color ??
                            TAG_FALLBACK_COLORS[idx % TAG_FALLBACK_COLORS.length],
                        }}
                      />
                      <span className="truncate">{item.tagName}</span>
                    </span>
                    <span className="tabnums text-[11px] font-medium shrink-0">
                      {formatDurationShort(item.totalSec)} ({item.pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* 3. 12-Week Focus Heatmap (strictly square cells) */}
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-3">
            <h3 className="text-xs font-semibold">Focus Consistency</h3>
            <p className="text-[11px] text-[var(--faint)]">
              84 ngày gần nhất (7 hàng × 12 tuần)
            </p>
          </div>
          <div className="overflow-x-auto pb-1">
            <div className="inline-grid grid-rows-7 grid-flow-col gap-1">
              {analytics.heatmap.map((cell) => (
                <div
                  key={cell.date}
                  title={`${cell.date}: ${Math.round(cell.totalSec / 60)} phút`}
                  className={cn(
                    'w-3 h-3 sm:w-3.5 sm:h-3.5 aspect-square shrink-0 rounded-[2px]',
                    HEATMAP_LEVEL_CLASSES[cell.level],
                  )}
                />
              ))}
            </div>
          </div>
          <details className="lg:hidden mt-3 text-xs text-[var(--muted-text)]">
            <summary className="min-h-[44px] flex items-center cursor-pointer">Xem thời gian theo ngày</summary>
            <ul className="max-h-48 overflow-y-auto space-y-2 py-2">
              {analytics.heatmap.map((cell) => (
                <li key={cell.date} className="flex justify-between gap-3 tabnums">
                  <span>{cell.date}</span><span>{Math.round(cell.totalSec / 60)} phút</span>
                </li>
              ))}
            </ul>
          </details>
          <div className="mt-3 flex items-center justify-end gap-1 text-[10px] text-[var(--faint)]">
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
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-3">
            <h3 className="text-xs font-semibold">Peak Productivity (24h)</h3>
            <p className="text-[11px] text-[var(--faint)]">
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
                    borderRadius: 8,
                    fontSize: 11,
                  }}
                />
                <Bar
                  dataKey="minutes"
                  name="Phút"
                  fill="#6366F1"
                  radius={[2, 2, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* 5. Most Carried-Over Tasks */}
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-3">
            <h3 className="text-xs font-semibold">Most Carried Over</h3>
            <p className="text-[11px] text-[var(--faint)]">
              Các task bị dời ngày nhiều nhất
            </p>
          </div>
          {analytics.mostCarriedOver.length === 0 ? (
            <div className="py-6 text-xs text-[var(--faint)]">
              Không có task nào bị dời ngày trong kỳ này.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {analytics.mostCarriedOver.slice(0, 5).map((item) => (
                <div
                  key={item.taskId}
                  className="py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="truncate text-[var(--muted-text)]">
                    {item.title}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[var(--amber)]/15 text-[var(--amber)] text-[11px] font-semibold tabnums shrink-0">
                    {item.carry_over_count}×
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 6. Stretch Adherence Card */}
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-2">
            <h3 className="text-xs font-semibold">Stretch Break Adherence</h3>
            <p className="text-[11px] text-[var(--faint)]">
              Tỷ lệ tuân thủ đứng dậy giãn cơ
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

          <div className="h-7 flex items-end gap-1 my-2">
            {analytics.stretchAdherence.daily.map((d) => {
              const pct =
                d.totalTriggered > 0
                  ? Math.max(15, Math.round((d.completedCount / d.totalTriggered) * 100))
                  : 8;
              return (
                <div
                  key={d.date}
                  title={`${d.date}: ${d.completedCount}/${d.totalTriggered}`}
                  className="flex-1 max-w-3.5 rounded-t bg-[var(--green)]/60"
                  style={{ height: `${pct}%` }}
                />
              );
            })}
          </div>

          <div className="flex items-center gap-4 text-[11px] text-[var(--faint)] tabnums">
            <span>Hoàn thành: {analytics.stretchAdherence.completedCount}</span>
            <span>Hoãn (Snooze): {analytics.stretchAdherence.snoozedCount}</span>
          </div>
        </section>
      </div>
    </div>
  );
}

export const AnalyticsView = memo(AnalyticsViewContent);
