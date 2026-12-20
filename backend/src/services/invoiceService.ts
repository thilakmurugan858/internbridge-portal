import { IInvoice } from '../models/Invoice';

export class InvoiceService {
  /**
   * Formats a UTC Date into readable IST string.
   */
  static formatIST(date: Date): string {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date) + ' IST';
  }

  /**
   * Generates a downloadable PDF Buffer for a verified subscription invoice.
   */
  static generateInvoicePDFBuffer(invoice: IInvoice): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const PDFDocument = require('pdfkit');
      const doc = new PDFDocument({ size: 'A4', margin: 50 });
      const chunks: Buffer[] = [];

      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err: Error) => reject(err));

      // Header
      doc
        .fontSize(22)
        .fillColor('#1e293b')
        .text('InternBridge', 50, 50, { continued: true })
        .fontSize(12)
        .fillColor('#64748b')
        .text('  |  Subscription Invoice', { align: 'left' });

      doc.moveDown(0.5);
      doc
        .fontSize(10)
        .fillColor('#475569')
        .text(`Invoice Number: ${invoice.invoiceNumber}`)
        .text(`Payment Date:   ${this.formatIST(invoice.paymentDate)}`)
        .text(`Status:         ${invoice.status}`);

      doc.moveTo(50, 130).lineTo(545, 130).strokeColor('#e2e8f0').stroke();

      // Billing Details
      doc.moveDown(1.5);
      doc.fontSize(12).fillColor('#0f172a').text('Billed To:');
      doc
        .fontSize(10)
        .fillColor('#334155')
        .text(`Name:  ${invoice.billingName}`)
        .text(`Email: ${invoice.billingEmail}`);

      doc.moveDown(1);
      doc.fontSize(12).fillColor('#0f172a').text('Transaction Details:');
      doc
        .fontSize(10)
        .fillColor('#334155')
        .text(`Transaction ID:    ${invoice.transactionId}`)
        .text(`Razorpay Order ID: ${invoice.razorpayOrderId}`);

      doc.moveDown(1.5);

      // Line Item Table Header
      const tableTop = doc.y;
      doc.rect(50, tableTop, 495, 24).fill('#f1f5f9');
      doc
        .fillColor('#0f172a')
        .fontSize(10)
        .text('Description', 60, tableTop + 7)
        .text('Validity Period (IST)', 240, tableTop + 7)
        .text('Amount', 460, tableTop + 7, { width: 75, align: 'right' });

      // Line Item Row
      const rowTop = tableTop + 32;
      doc
        .fillColor('#334155')
        .text(`InternBridge ${invoice.plan} Plan (1 Month)`, 60, rowTop)
        .text(
          `${this.formatIST(invoice.subscriptionStart).split(',')[0]} - ${this.formatIST(invoice.subscriptionEnd).split(',')[0]}`,
          240,
          rowTop
        )
        .text(`INR ${invoice.amountInr.toFixed(2)}`, 460, rowTop, { width: 75, align: 'right' });

      doc.moveTo(50, rowTop + 26).lineTo(545, rowTop + 26).strokeColor('#e2e8f0').stroke();

      // Totals
      const totalsTop = rowTop + 38;
      doc
        .fontSize(10)
        .fillColor('#475569')
        .text('Plan Price:', 360, totalsTop)
        .text(`INR ${invoice.amountInr.toFixed(2)}`, 460, totalsTop, { width: 75, align: 'right' });

      doc
        .text('Tax (Not Applicable / 0%):', 360, totalsTop + 16)
        .text(`INR ${invoice.taxAmountInr.toFixed(2)}`, 460, totalsTop + 16, { width: 75, align: 'right' });

      doc
        .fontSize(12)
        .fillColor('#0f172a')
        .text('Total Paid:', 360, totalsTop + 38)
        .text(`INR ${invoice.amountInr.toFixed(2)}`, 460, totalsTop + 38, { width: 75, align: 'right' });

      // Footer
      doc
        .fontSize(9)
        .fillColor('#94a3b8')
        .text(
          'This is a computer-generated invoice from InternBridge. No physical signature is required.',
          50,
          750,
          { align: 'center', width: 495 }
        );

      doc.end();
    });
  }
}
