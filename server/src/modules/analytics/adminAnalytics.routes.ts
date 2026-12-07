import { Router } from 'express';
import { authenticate, authorize } from '../../infra/middleware/auth';
import {
  analyticsDashboardService,
  WarehouseFormat,
  WarehouseTable,
} from './analyticsDashboard.service';

const VALID_TABLES = new Set<WarehouseTable>(['events', 'orders', 'payments', 'price_points']);

export const adminAnalyticsRouter = Router();
adminAnalyticsRouter.use(authenticate, authorize(['ADMIN']));

adminAnalyticsRouter.get('/overview', async (req, res) => {
  try {
    const days = req.query.days ? Number(req.query.days) : 30;
    const data = await analyticsDashboardService.getOverview(days);
    return res.json({ success: true, data });
  } catch (err) {
    req.log?.error({ err }, 'Analytics overview error');
    return res.status(500).json({ success: false, message: 'Failed to load analytics overview' });
  }
});

adminAnalyticsRouter.get('/funnels', async (req, res) => {
  try {
    const days = req.query.days ? Number(req.query.days) : 30;
    const data = await analyticsDashboardService.getFunnels(days);
    return res.json({ success: true, data });
  } catch (err) {
    req.log?.error({ err }, 'Analytics funnels error');
    return res.status(500).json({ success: false, message: 'Failed to load analytics funnels' });
  }
});

adminAnalyticsRouter.get('/crops', async (req, res) => {
  try {
    const days = req.query.days ? Number(req.query.days) : 30;
    const data = await analyticsDashboardService.getCropPerformance(days);
    return res.json({ success: true, data });
  } catch (err) {
    req.log?.error({ err }, 'Analytics crops error');
    return res.status(500).json({ success: false, message: 'Failed to load crop performance' });
  }
});

adminAnalyticsRouter.get('/warehouse-export', async (req, res) => {
  try {
    const tableRaw = String(req.query.table || 'events').toLowerCase() as WarehouseTable;
    if (!VALID_TABLES.has(tableRaw)) {
      return res.status(400).json({
        success: false,
        message: 'table must be one of events, orders, payments, price_points',
      });
    }

    const format: WarehouseFormat = req.query.format === 'csv' ? 'csv' : 'ndjson';
    let since: Date | undefined;
    if (typeof req.query.since === 'string' && req.query.since.trim()) {
      const parsed = new Date(req.query.since);
      if (isNaN(parsed.getTime())) {
        return res.status(400).json({ success: false, message: 'Invalid since timestamp' });
      }
      since = parsed;
    }

    const exported = await analyticsDashboardService.exportWarehouseData({
      table: tableRaw,
      format,
      since,
      actorId: req.user!.id,
      req,
    });

    res.setHeader('Content-Type', exported.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    return res.send(exported.body);
  } catch (err) {
    req.log?.error({ err }, 'Warehouse export error');
    return res.status(500).json({ success: false, message: 'Failed to export warehouse dataset' });
  }
});
