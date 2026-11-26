import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const chartData = [
  { day: 'Sep 8', actual: 8.4, forecast: 8.8 },
  { day: 'Sep 9', actual: 9.1, forecast: 9.3 },
  { day: 'Sep 10', actual: 9.4, forecast: 10 },
  { day: 'Sep 11', actual: 10.2, forecast: 10.8 },
  { day: 'Sep 12', actual: 10.6, forecast: 11.4 },
  { day: 'Sep 13', forecast: 11.8 },
  { day: 'Sep 14', forecast: 12.4 }
];

export function Chart({ price = false }: { price?: boolean }) {
  return (
    <ResponsiveContainer width="100%" height={230}>
      <AreaChart data={chartData}>
        <defs>
          <linearGradient id="gradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#176b42" stopOpacity={0.28} />
            <stop offset="95%" stopColor="#176b42" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#e8ece8" />
        <XAxis dataKey="day" stroke="#87968c" fontSize={12} />
        <YAxis stroke="#87968c" fontSize={12} />
        <Tooltip />
        <Area
          type="monotone"
          dataKey={price ? 'actual' : 'forecast'}
          stroke="#176b42"
          strokeWidth={2.4}
          fill="url(#gradient)"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
