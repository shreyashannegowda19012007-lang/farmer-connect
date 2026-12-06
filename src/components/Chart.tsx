import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const demandData = [
  { day: 'Sep 8', forecast: 8.8 },
  { day: 'Sep 9', forecast: 9.3 },
  { day: 'Sep 10', forecast: 10.0 },
  { day: 'Sep 11', forecast: 10.8 },
  { day: 'Sep 12', forecast: 11.4 },
  { day: 'Sep 13', forecast: 11.8 },
  { day: 'Sep 14', forecast: 12.4 }
];

const priceData = [
  { day: 'Sep 8', price: 25.5 },
  { day: 'Sep 9', price: 26.2 },
  { day: 'Sep 10', price: 27.0 },
  { day: 'Sep 11', price: 27.6 },
  { day: 'Sep 12', price: 28.0 },
  { day: 'Sep 13', price: 29.5 },
  { day: 'Sep 14', price: 31.0 }
];

export function Chart({ price = false }: { price?: boolean }) {
  const data = price ? priceData : demandData;
  const dataKey = price ? 'price' : 'forecast';
  const unit = price ? '₹/kg' : 'MT';

  return (
    <ResponsiveContainer width="100%" height={230}>
      <AreaChart data={data}>
        <defs>
          <linearGradient id="gradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#176b42" stopOpacity={0.28} />
            <stop offset="95%" stopColor="#176b42" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#e8ece8" />
        <XAxis dataKey="day" stroke="#87968c" fontSize={12} />
        <YAxis
          stroke="#87968c"
          fontSize={12}
          domain={price ? [24, 32] : ['auto', 'auto']}
          tickFormatter={v => (price ? `₹${v}` : `${v}`)}
        />
        <Tooltip formatter={(value: number) => [`${price ? '₹' : ''}${value}${price ? '/kg' : ` ${unit}`}`, price ? 'Price' : 'Demand']} />
        <Area
          type="monotone"
          dataKey={dataKey}
          stroke="#176b42"
          strokeWidth={2.4}
          fill="url(#gradient)"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
