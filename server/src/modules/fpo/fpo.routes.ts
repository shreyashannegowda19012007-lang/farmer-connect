import { Router } from 'express';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { fpoService } from './fpo.service';
import { isValidUUID } from '../../utils/validation';

const router = Router();

router.use(authenticate, authorize(['FPO']));

router.get('/members', async (req, res) => {
  try {
    const members = await fpoService.listMembers(req.user!.id);
    return res.json({ success: true, data: { members } });
  } catch (error) {
    req.log?.error({ err: error }, 'FPO list members error');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.post('/members', async (req, res) => {
  try {
    const { phone, email, name, location, canManageListings, canReceivePayouts } = req.body ?? {};
    const membership = await fpoService.addMember(
      req.user!.id,
      { phone, email, name, location, canManageListings, canReceivePayouts },
      req
    );
    return res.status(201).json({ success: true, message: 'Member farmer added to FPO', data: { membership } });
  } catch (error: any) {
    if (error.message === 'ALREADY_MEMBER' || error.code === 'P2002') {
      return res.status(409).json({ success: false, message: 'Farmer is already a member of this FPO' });
    }
    if (typeof error?.message === 'string' && error.message.startsWith('VALIDATION:')) {
      return res.status(400).json({ success: false, message: error.message.slice('VALIDATION:'.length) });
    }
    req.log?.error({ err: error }, 'FPO add member error');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.patch('/members/:farmerId', async (req, res) => {
  try {
    const { farmerId } = req.params;
    if (!isValidUUID(farmerId)) {
      return res.status(400).json({ success: false, message: 'Invalid farmerId format' });
    }
    const { status, canManageListings, canReceivePayouts } = req.body ?? {};
    const membership = await fpoService.updateMember(req.user!.id, farmerId, {
      status,
      canManageListings,
      canReceivePayouts,
    });
    return res.json({ success: true, message: 'FPO membership updated', data: { membership } });
  } catch (error: any) {
    if (error.message === 'MEMBERSHIP_NOT_FOUND') {
      return res.status(404).json({ success: false, message: 'FPO membership not found' });
    }
    if (typeof error?.message === 'string' && error.message.startsWith('VALIDATION:')) {
      return res.status(400).json({ success: false, message: error.message.slice('VALIDATION:'.length) });
    }
    req.log?.error({ err: error }, 'FPO update member error');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.delete('/members/:farmerId', async (req, res) => {
  try {
    const { farmerId } = req.params;
    if (!isValidUUID(farmerId)) {
      return res.status(400).json({ success: false, message: 'Invalid farmerId format' });
    }
    await fpoService.removeMember(req.user!.id, farmerId, req);
    return res.json({ success: true, message: 'Member removed from FPO' });
  } catch (error: any) {
    if (error.message === 'MEMBERSHIP_NOT_FOUND') {
      return res.status(404).json({ success: false, message: 'FPO membership not found' });
    }
    req.log?.error({ err: error }, 'FPO remove member error');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.get('/orders', async (req, res) => {
  try {
    const orders = await fpoService.listAggregatedOrders(req.user!.id);
    return res.json({ success: true, data: { orders } });
  } catch (error) {
    req.log?.error({ err: error }, 'FPO orders error');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.get('/earnings', async (req, res) => {
  try {
    const earnings = await fpoService.getEarningsSummary(req.user!.id);
    return res.json({ success: true, data: { earnings } });
  } catch (error) {
    req.log?.error({ err: error }, 'FPO earnings error');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export default router;
