import { AuditAction, Prisma, Role } from '@prisma/client';
import { ENV } from '../../config/env';
import { prisma } from '../../infra/prisma';
import { auditService } from '../audit/audit.service';
import { calculateFeeBreakdown } from '../payments/feeCalculator';

export type InvoiceType = 'BUYER_RECEIPT' | 'COMMISSION_TAX_INVOICE' | 'CREDIT_NOTE';

function getIndianFinancialYearLabel(date = new Date()): string {
  const month = date.getMonth() + 1; // 1..12
  const year = date.getFullYear();
  const startYear = month >= 4 ? year : year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endYearShort}`;
}

export async function generateNextInvoiceNumberInTx(tx: Prisma.TransactionClient): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ seq: bigint | number }>>`
    SELECT nextval('gst_invoice_seq') AS seq
  `;
  const seq = Number(rows[0]?.seq ?? 1);
  const fy = getIndianFinancialYearLabel();
  return `FC-${fy}-${String(seq).padStart(6, '0')}`;
}

function escapeHtml(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class InvoiceService {
  async issueBuyerReceiptInTx(tx: Prisma.TransactionClient, paymentId: string) {
    const existing = await tx.gstInvoice.findUnique({
      where: { paymentId_invoiceType: { paymentId, invoiceType: 'BUYER_RECEIPT' } },
    });
    if (existing) return { created: false, invoice: existing };

    const payment = await tx.payment.findUnique({
      where: { id: paymentId },
      include: {
        buyer: { select: { id: true, name: true, location: true } },
        order: {
          include: {
            produce: { select: { crop: true, unit: true, qualityGrade: true } },
          },
        },
      },
    });
    if (!payment) throw new Error('PAYMENT_NOT_FOUND');

    const invoiceNumber = await generateNextInvoiceNumberInTx(tx);
    const grossPaise = payment.grossAmountPaise ?? payment.amount;

    // Fresh agricultural produce supplies carry 0% GST under exempt HSN 0709
    const invoice = await tx.gstInvoice.create({
      data: {
        invoiceNumber,
        orderId: payment.orderId,
        paymentId: payment.id,
        invoiceType: 'BUYER_RECEIPT',
        issuerName: ENV.PLATFORM_LEGAL_NAME,
        issuerGstin: ENV.PLATFORM_GSTIN,
        recipientUserId: payment.buyerId,
        recipientName: payment.buyer.name,
        recipientGstin: null,
        taxableAmountPaise: grossPaise,
        cgstRateBps: 0,
        sgstRateBps: 0,
        igstRateBps: 0,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        totalTaxPaise: 0,
        grandTotalPaise: grossPaise,
        hsnSacCode: '0709',
        lineItems: [
          {
            description: `${payment.order.produce.crop} (${payment.order.produce.qualityGrade})`,
            quantity: payment.order.agreedQuantity,
            unit: payment.order.produce.unit,
            unitPricePaise: Math.round(payment.order.agreedPrice * 100),
            taxableAmountPaise: grossPaise,
            gstRatePercent: 0,
            totalPaise: grossPaise,
          },
        ],
      },
    });

    return { created: true, invoice };
  }

  async issueCommissionTaxInvoiceInTx(
    tx: Prisma.TransactionClient,
    paymentId: string,
    effectiveGrossPaise?: number
  ) {
    const existing = await tx.gstInvoice.findUnique({
      where: { paymentId_invoiceType: { paymentId, invoiceType: 'COMMISSION_TAX_INVOICE' } },
    });
    if (existing) return { created: false, invoice: existing };

    const payment = await tx.payment.findUnique({
      where: { id: paymentId },
      include: {
        order: {
          include: {
            supplier: {
              select: {
                id: true,
                name: true,
                location: true,
                farmerProfile: { select: { state: true, gstin: true } },
              },
            },
            produce: { select: { crop: true } },
          },
        },
      },
    });
    if (!payment) throw new Error('PAYMENT_NOT_FOUND');

    const supplierState = payment.order.supplier.farmerProfile?.state || payment.order.supplier.location || ENV.PLATFORM_STATE;
    const isInterState =
      Boolean(supplierState) &&
      !supplierState.toLowerCase().includes(ENV.PLATFORM_STATE.toLowerCase());

    const baseGross = effectiveGrossPaise ?? payment.grossAmountPaise ?? payment.amount;
    const fees = calculateFeeBreakdown({
      grossAmountPaise: baseGross,
      isInterState,
    });

    const invoiceNumber = await generateNextInvoiceNumberInTx(tx);
    const invoice = await tx.gstInvoice.create({
      data: {
        invoiceNumber,
        orderId: payment.orderId,
        paymentId: payment.id,
        invoiceType: 'COMMISSION_TAX_INVOICE',
        issuerName: ENV.PLATFORM_LEGAL_NAME,
        issuerGstin: ENV.PLATFORM_GSTIN,
        recipientUserId: payment.order.supplierId,
        recipientName: payment.order.supplier.name,
        recipientGstin: payment.order.supplier.farmerProfile?.gstin || null,
        taxableAmountPaise: fees.platformFeePaise,
        cgstRateBps: fees.cgstRateBps,
        sgstRateBps: fees.sgstRateBps,
        igstRateBps: fees.igstRateBps,
        cgstPaise: fees.cgstPaise,
        sgstPaise: fees.sgstPaise,
        igstPaise: fees.igstPaise,
        totalTaxPaise: fees.gstOnFeePaise,
        grandTotalPaise: fees.platformFeePaise + fees.gstOnFeePaise,
        hsnSacCode: '998599',
        lineItems: [
          {
            description: `Platform Marketplace Facilitation Commission (${(fees.commissionBps / 100).toFixed(2)}%) for Order #${payment.orderId.slice(0, 8)} (${payment.order.produce.crop})`,
            sacCode: '998599',
            grossOrderPaise: baseGross,
            taxableAmountPaise: fees.platformFeePaise,
            cgstPaise: fees.cgstPaise,
            sgstPaise: fees.sgstPaise,
            igstPaise: fees.igstPaise,
            totalTaxPaise: fees.gstOnFeePaise,
            totalPaise: fees.platformFeePaise + fees.gstOnFeePaise,
          },
        ],
      },
    });

    return { created: true, invoice };
  }

  async issueCreditNoteInTx(
    tx: Prisma.TransactionClient,
    params: {
      paymentId: string;
      orderId: string;
      recipientUserId: string;
      recipientName: string;
      refundAmountPaise: number;
      cancellationFeePaise: number;
      reason: string;
    }
  ) {
    const existing = await tx.gstInvoice.findUnique({
      where: { paymentId_invoiceType: { paymentId: params.paymentId, invoiceType: 'CREDIT_NOTE' } },
    });
    if (existing) return { created: false, invoice: existing };

    const invoiceNumber = await generateNextInvoiceNumberInTx(tx);
    const invoice = await tx.gstInvoice.create({
      data: {
        invoiceNumber,
        orderId: params.orderId,
        paymentId: params.paymentId,
        invoiceType: 'CREDIT_NOTE',
        issuerName: ENV.PLATFORM_LEGAL_NAME,
        issuerGstin: ENV.PLATFORM_GSTIN,
        recipientUserId: params.recipientUserId,
        recipientName: params.recipientName,
        recipientGstin: null,
        taxableAmountPaise: params.refundAmountPaise,
        cgstRateBps: 0,
        sgstRateBps: 0,
        igstRateBps: 0,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        totalTaxPaise: 0,
        grandTotalPaise: params.refundAmountPaise,
        hsnSacCode: '0709',
        lineItems: [
          {
            description: `Refund Credit Note (${params.reason})`,
            refundAmountPaise: params.refundAmountPaise,
            cancellationFeeRetainedPaise: params.cancellationFeePaise,
          },
        ],
      },
    });

    return { created: true, invoice };
  }

  async recordInvoiceAudit(invoiceId: string, actorId: string | undefined, actorRole: Role, invoiceNumber: string) {
    await auditService.record({
      actorId,
      actorRole,
      action: AuditAction.INVOICE_GENERATED,
      entityType: 'GstInvoice',
      entityId: invoiceId,
      metadata: { invoiceNumber },
    });
  }

  async listMyInvoices(userId: string, role: Role) {
    const whereClause: Prisma.GstInvoiceWhereInput =
      role === Role.ADMIN
        ? {}
        : {
            OR: [
              { recipientUserId: userId },
              { order: { buyerId: userId } },
              { order: { supplierId: userId } },
            ],
          };

    return await prisma.gstInvoice.findMany({
      where: whereClause,
      include: {
        order: { select: { id: true, status: true, fulfillmentMode: true, produce: { select: { crop: true } } } },
      },
      orderBy: { issuedAt: 'desc' },
    });
  }

  async getInvoiceAuthorized(invoiceId: string, userId: string, role: Role) {
    const invoice = await prisma.gstInvoice.findUnique({
      where: { id: invoiceId },
      include: {
        order: {
          select: {
            id: true,
            buyerId: true,
            supplierId: true,
            status: true,
            fulfillmentMode: true,
            produce: { select: { crop: true, managedByFpoId: true } },
          },
        },
      },
    });
    if (!invoice) throw new Error('INVOICE_NOT_FOUND');

    const authorized =
      role === Role.ADMIN ||
      invoice.recipientUserId === userId ||
      invoice.order.buyerId === userId ||
      invoice.order.supplierId === userId ||
      (role === Role.FPO && invoice.order.produce?.managedByFpoId === userId);

    if (!authorized) throw new Error('FORBIDDEN');
    return invoice;
  }

  renderInvoiceHtml(
    invoice: Awaited<ReturnType<InvoiceService['getInvoiceAuthorized']>>,
    mode: 'SIMULATED' | 'TEST_MODE' | 'LIVE'
  ): string {
    const watermark =
      mode === 'LIVE'
        ? ''
        : `<div style="padding:8px 12px;background:#fff7e6;border:1px solid #ffd591;color:#873800;font-weight:bold;margin-bottom:14px;">
             ${mode === 'SIMULATED' ? 'SIMULATION INVOICE — NO REAL FUNDS SETTLED' : 'RAZORPAY TEST MODE INVOICE — SANDBOX TRANSACTION'}
           </div>`;

    const fmt = (paise: number) => `₹${(paise / 100).toFixed(2)}`;
    const items = Array.isArray(invoice.lineItems) ? (invoice.lineItems as Array<Record<string, unknown>>) : [];

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Invoice ${escapeHtml(invoice.invoiceNumber)}</title>
  <style>
    body { font-family: Arial, sans-serif; color: #1b2a1f; max-width: 780px; margin: 24px auto; padding: 16px; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; }
    th, td { border: 1px solid #d7e2da; padding: 8px 10px; text-align: left; font-size: 13px; }
    th { background: #f3f7f4; }
    .right { text-align: right; }
  </style>
</head>
<body>
  ${watermark}
  <h2>${escapeHtml(invoice.issuerName)}</h2>
  <p><b>GSTIN:</b> ${escapeHtml(invoice.issuerGstin)} | <b>Invoice #:</b> ${escapeHtml(invoice.invoiceNumber)} | <b>Type:</b> ${escapeHtml(invoice.invoiceType)}</p>
  <p><b>Issued At:</b> ${new Date(invoice.issuedAt).toISOString()} | <b>SAC/HSN:</b> ${escapeHtml(invoice.hsnSacCode)}</p>
  <hr />
  <p><b>Billed To:</b> ${escapeHtml(invoice.recipientName)}${invoice.recipientGstin ? ` (GSTIN: ${escapeHtml(invoice.recipientGstin)})` : ''}</p>
  <p><b>Order Reference:</b> ${escapeHtml(invoice.orderId)} (${escapeHtml(invoice.order.produce.crop)})</p>
  <table>
    <thead>
      <tr><th>Description</th><th class="right">Amount (INR)</th></tr>
    </thead>
    <tbody>
      ${items.map(it => `<tr><td>${escapeHtml(String(it.description || invoice.invoiceType))}</td><td class="right">${fmt(Number(it.taxableAmountPaise ?? it.refundAmountPaise ?? invoice.taxableAmountPaise))}</td></tr>`).join('')}
      <tr><td>Taxable Value</td><td class="right">${fmt(invoice.taxableAmountPaise)}</td></tr>
      <tr><td>CGST (${(invoice.cgstRateBps / 100).toFixed(2)}%)</td><td class="right">${fmt(invoice.cgstPaise)}</td></tr>
      <tr><td>SGST (${(invoice.sgstRateBps / 100).toFixed(2)}%)</td><td class="right">${fmt(invoice.sgstPaise)}</td></tr>
      <tr><td>IGST (${(invoice.igstRateBps / 100).toFixed(2)}%)</td><td class="right">${fmt(invoice.igstPaise)}</td></tr>
      <tr><th>Grand Total</th><th class="right">${fmt(invoice.grandTotalPaise)}</th></tr>
    </tbody>
  </table>
</body>
</html>`;
  }
}

export const invoiceService = new InvoiceService();
