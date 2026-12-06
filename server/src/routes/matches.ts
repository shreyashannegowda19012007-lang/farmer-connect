import { Router } from 'express';
import { prisma } from '../prismaClient';
import { authenticate, authorize } from '../middleware/auth';
import { normalizeCrop, normalizeGrade } from '../utils/validation';

const router = Router();

const PROTOTYPE_METADATA = {
  matchingType: 'SIMULATED_DETERMINISTIC_PROTOTYPE',
  prototypeNotice: 'Deterministic prototype matching (case-insensitive crop & normalized grade). Not a live ML model.',
};

// GET /api/matches
// Deterministic matching (case-insensitive crop & normalized grade):
// - BUYER: matches the buyer's open requirements with available produce
// - FARMER/FPO: matches available produce listings with open buyer requirements
// - ADMIN: matches all open requirements with available produce
router.get('/', authenticate, authorize(['BUYER', 'FARMER', 'FPO', 'ADMIN']), async (req, res) => {
  try {
    const userRole = req.user!.role;
    const userId = req.user!.id;

    if (userRole === 'FARMER' || userRole === 'FPO') {
      const supplierProduce = await prisma.produce.findMany({
        where: {
          supplierId: userId,
          status: 'AVAILABLE',
          quantity: { gt: 0 }
        },
        orderBy: { createdAt: 'desc' }
      });

      if (supplierProduce.length === 0) {
        return res.json({
          success: true,
          data: { matches: [], ...PROTOTYPE_METADATA },
          message: 'Simulated deterministic matching (Prototype): No available produce to match.'
        });
      }

      // Fetch all open requirements with positive quantity so crop casing never drops matches
      const openRequirements = await prisma.requirement.findMany({
        where: {
          status: 'OPEN',
          quantity: { gt: 0 }
        },
        include: {
          buyer: { select: { id: true, name: true, location: true } }
        }
      });

      const matches = supplierProduce.map(produce => {
        const potentialReqs = openRequirements.filter(r =>
          normalizeCrop(r.crop) === normalizeCrop(produce.crop) &&
          normalizeGrade(r.qualityGrade) === normalizeGrade(produce.qualityGrade)
        );

        return {
          produceId: produce.id,
          crop: produce.crop,
          qualityGrade: produce.qualityGrade,
          availableQuantity: produce.quantity,
          price: produce.expectedPrice,
          matchedRequirements: potentialReqs.map(r => ({
            requirementId: r.id,
            buyerName: r.buyer.name,
            deliveryLocation: r.deliveryLocation,
            requestedQuantity: r.quantity
          }))
        };
      });

      return res.json({
        success: true,
        data: { matches, ...PROTOTYPE_METADATA },
        message: 'Simulated deterministic matching (Prototype)'
      });
    }

    // BUYER or ADMIN behavior
    const requirementWhere: { status: string; quantity: { gt: number }; buyerId?: string } = {
      status: 'OPEN',
      quantity: { gt: 0 }
    };
    if (userRole !== 'ADMIN') {
      requirementWhere.buyerId = userId;
    }

    const openRequirements = await prisma.requirement.findMany({
      where: requirementWhere,
      orderBy: { createdAt: 'desc' },
      include: {
        buyer: { select: { id: true, name: true, location: true } }
      }
    });

    if (openRequirements.length === 0) {
      return res.json({
        success: true,
        data: { matches: [], ...PROTOTYPE_METADATA },
        message: 'Simulated deterministic matching (Prototype): No open requirements to match.'
      });
    }

    // Fetch all available produce so crop casing never drops matches
    const matchingProduce = await prisma.produce.findMany({
      where: {
        status: 'AVAILABLE',
        quantity: { gt: 0 }
      },
      include: {
        supplier: { select: { id: true, name: true, location: true } }
      }
    });

    const matches = openRequirements.map(r => {
      const potentialProduce = matchingProduce.filter(p =>
        normalizeCrop(p.crop) === normalizeCrop(r.crop) &&
        normalizeGrade(p.qualityGrade) === normalizeGrade(r.qualityGrade)
      );

      return {
        requirementId: r.id,
        crop: r.crop,
        qualityGrade: r.qualityGrade,
        buyerName: r.buyer.name,
        requestedQuantity: r.quantity,
        matchedProduce: potentialProduce.map(p => ({
          produceId: p.id,
          supplierName: p.supplier.name,
          location: p.location,
          availableQuantity: p.quantity,
          price: p.expectedPrice
        }))
      };
    });

    res.json({
      success: true,
      data: { matches, ...PROTOTYPE_METADATA },
      message: 'Simulated deterministic matching (Prototype)'
    });
  } catch (error) {
    console.error('Get matches error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export default router;
